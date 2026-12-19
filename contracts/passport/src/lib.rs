#![no_std]
//! Trade Passport (Clearport): KOBİ'ler için taşınabilir, zincir üstü ticari itibar.
//!
//! Her escrow'lu ticaret tamamlandığında yetkili bir kaydedici (Clearport platformu)
//! ticareti buraya yazar. Kayıt alıcı ve satıcının profillerini günceller.
//! Tutarın kendisi saklanmaz, yalnızca tutar aralığı (bucket) saklanır.
//! Herhangi bir platform, alıcı veya kredi veren bu sicili okuyabilir.

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, Address, BytesN, Env,
    String,
};

/// Kalıcı kayıtların ömrünü uzatma eşikleri (ledger sayısı, ~5 sn/ledger).
const DAY_IN_LEDGERS: u32 = 17_280;
const BUMP_AMOUNT: u32 = 120 * DAY_IN_LEDGERS;
const BUMP_THRESHOLD: u32 = BUMP_AMOUNT - 20 * DAY_IN_LEDGERS;

/// USDC 7 ondalık basamak kullanır: 1 USDC = 10_000_000 birim.
const UNIT: i128 = 10_000_000;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    NotRecorder = 3,
    DuplicateTrade = 4,
    SameParty = 5,
    InvalidAmount = 6,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Admin,
    Recorder(Address),
    Trade(String),
    Profile(Address),
}

/// Tek bir tamamlanmış ticaretin özeti.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TradeRecord {
    /// Trustless Work escrow kontrat kimliği (aynı ticaret iki kez yazılamaz).
    pub escrow_id: String,
    pub buyer: Address,
    pub seller: Address,
    /// 1: <1k$, 2: 1k-10k$, 3: 10k-100k$, 4: >=100k$. Tam tutar gizli kalır.
    pub amount_bucket: u32,
    pub on_time: bool,
    pub disputed: bool,
    /// Belge Ajanı'nın doğruladığı belge setinin SHA-256 özeti.
    pub docs_hash: BytesN<32>,
    pub timestamp: u64,
}

/// Bir firmanın birikmiş sicili.
#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct Profile {
    pub trades: u32,
    pub as_seller: u32,
    pub as_buyer: u32,
    pub on_time: u32,
    pub disputes: u32,
    /// Tutar aralıklarının toplamı: hacmin kaba bir göstergesi.
    pub volume_points: u32,
    pub first_trade_at: u64,
    pub last_trade_at: u64,
}

#[contractevent(topics = ["trade_recorded"], data_format = "single-value")]
pub struct TradeRecorded {
    #[topic]
    pub escrow_id: String,
    pub amount_bucket: u32,
}

#[contract]
pub struct TradePassport;

#[contractimpl]
impl TradePassport {
    /// Kontratı bir yönetici adresiyle başlatır.
    pub fn initialize(env: Env, admin: Address) -> Result<(), Error> {
        if env.storage().instance().has(&DataKey::Admin) {
            return Err(Error::AlreadyInitialized);
        }
        admin.require_auth();
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().extend_ttl(BUMP_THRESHOLD, BUMP_AMOUNT);
        Ok(())
    }

    /// Yönetici, ticaret yazabilecek bir kaydedici (ör. Clearport platform adresi) ekler.
    pub fn set_recorder(env: Env, recorder: Address, allowed: bool) -> Result<(), Error> {
        let admin = Self::admin(&env)?;
        admin.require_auth();
        let key = DataKey::Recorder(recorder);
        if allowed {
            env.storage().persistent().set(&key, &true);
            env.storage()
                .persistent()
                .extend_ttl(&key, BUMP_THRESHOLD, BUMP_AMOUNT);
        } else {
            env.storage().persistent().remove(&key);
        }
        Ok(())
    }

    pub fn is_recorder(env: Env, recorder: Address) -> bool {
        env.storage()
            .persistent()
            .get::<_, bool>(&DataKey::Recorder(recorder))
            .unwrap_or(false)
    }

    /// Tamamlanan bir escrow ticaretini sicile yazar.
    /// `amount` USDC birimindedir (7 ondalık); yalnızca aralığı saklanır.
    pub fn record_trade(
        env: Env,
        recorder: Address,
        escrow_id: String,
        buyer: Address,
        seller: Address,
        amount: i128,
        on_time: bool,
        disputed: bool,
        docs_hash: BytesN<32>,
    ) -> Result<u32, Error> {
        recorder.require_auth();
        if !Self::is_recorder(env.clone(), recorder) {
            return Err(Error::NotRecorder);
        }
        if buyer == seller {
            return Err(Error::SameParty);
        }
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let trade_key = DataKey::Trade(escrow_id.clone());
        if env.storage().persistent().has(&trade_key) {
            return Err(Error::DuplicateTrade);
        }

        let now = env.ledger().timestamp();
        let bucket = Self::bucket_for(amount);
        let record = TradeRecord {
            escrow_id: escrow_id.clone(),
            buyer: buyer.clone(),
            seller: seller.clone(),
            amount_bucket: bucket,
            on_time,
            disputed,
            docs_hash,
            timestamp: now,
        };
        env.storage().persistent().set(&trade_key, &record);
        env.storage()
            .persistent()
            .extend_ttl(&trade_key, BUMP_THRESHOLD, BUMP_AMOUNT);

        Self::update_profile(&env, &seller, true, bucket, on_time, disputed, now);
        Self::update_profile(&env, &buyer, false, bucket, on_time, disputed, now);

        TradeRecorded {
            escrow_id,
            amount_bucket: bucket,
        }
        .publish(&env);

        Ok(Self::score(env, seller))
    }

    pub fn get_trade(env: Env, escrow_id: String) -> Option<TradeRecord> {
        env.storage().persistent().get(&DataKey::Trade(escrow_id))
    }

    pub fn get_profile(env: Env, who: Address) -> Profile {
        env.storage()
            .persistent()
            .get(&DataKey::Profile(who))
            .unwrap_or_default()
    }

    /// 0-1000 arası itibar puanı.
    ///  - Tamamlanan ticaret sayısı: en fazla 400 puan (ticaret başı 20)
    ///  - Zamanında teslim oranı: en fazla 300 puan
    ///  - İtirazsız oran: en fazla 200 puan
    ///  - Sicil yaşı: en fazla 100 puan (365 günde dolar)
    pub fn score(env: Env, who: Address) -> u32 {
        let p = Self::get_profile(env.clone(), who);
        if p.trades == 0 {
            return 0;
        }
        let t = p.trades as u64;
        let count = core::cmp::min(t, 20) * 20;
        let on_time = (p.on_time as u64) * 300 / t;
        let clean = (t - core::cmp::min(p.disputes as u64, t)) * 200 / t;
        let now = env.ledger().timestamp();
        let age_days = now.saturating_sub(p.first_trade_at) / 86_400;
        let tenure = core::cmp::min(age_days, 365) * 100 / 365;
        (count + on_time + clean + tenure) as u32
    }

    /// 0: Yeni, 1: Bronz, 2: Gümüş, 3: Altın
    pub fn tier(env: Env, who: Address) -> u32 {
        let p = Self::get_profile(env.clone(), who.clone());
        if p.trades == 0 {
            return 0;
        }
        match Self::score(env, who) {
            0..=399 => 1,
            400..=699 => 2,
            _ => 3,
        }
    }

    /// Satıcının itibarına göre önerilen peşin serbest bırakma oranı (baz puan).
    /// Yeni satıcı: %0, Bronz: %10, Gümüş: %20, Altın: %30.
    pub fn suggested_upfront_bps(env: Env, seller: Address) -> u32 {
        match Self::tier(env, seller) {
            0 => 0,
            1 => 1_000,
            2 => 2_000,
            _ => 3_000,
        }
    }

    // ---- yardımcılar ----

    fn admin(env: &Env) -> Result<Address, Error> {
        env.storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotInitialized)
    }

    fn bucket_for(amount: i128) -> u32 {
        if amount < 1_000 * UNIT {
            1
        } else if amount < 10_000 * UNIT {
            2
        } else if amount < 100_000 * UNIT {
            3
        } else {
            4
        }
    }

    fn update_profile(
        env: &Env,
        who: &Address,
        as_seller: bool,
        bucket: u32,
        on_time: bool,
        disputed: bool,
        now: u64,
    ) {
        let key = DataKey::Profile(who.clone());
        let mut p: Profile = env.storage().persistent().get(&key).unwrap_or_default();
        if p.trades == 0 {
            p.first_trade_at = now;
        }
        p.trades += 1;
        if as_seller {
            p.as_seller += 1;
        } else {
            p.as_buyer += 1;
        }
        if on_time {
            p.on_time += 1;
        }
        if disputed {
            p.disputes += 1;
        }
        p.volume_points += bucket;
        p.last_trade_at = now;
        env.storage().persistent().set(&key, &p);
        env.storage()
            .persistent()
            .extend_ttl(&key, BUMP_THRESHOLD, BUMP_AMOUNT);
    }
}

mod test;
