# Kervan: Kurulum ve demo rehberi (Windows)

Rust kontratı derlemek için **WSL (Ubuntu)** öneriyorum; Windows'a doğrudan Rust kurmak Visual Studio Build Tools ister. Solana/Anchor için WSL kurduysan aynısını kullanabilirsin. Web uygulaması hem WSL'de hem Windows'ta çalışır.

## 0. Gerekenler

- Node.js 20+ (`node -v`)
- Rust (`rustup`, `cargo`)
- Chrome + **Freighter** eklentisi, ayarlardan ağ: **Testnet**
- Trustless Work testnet API anahtarı

## 1. Kontrat: test ve derleme

```bash
cd kervan/contracts/passport
rustup target add wasm32v1-none
cargo test                                      # 6 test geçmeli
cargo build --target wasm32v1-none --release
# çıktı: target/wasm32v1-none/release/kervan_passport.wasm
```

## 2. Trustless Work API anahtarı

1. https://dapp.trustlesswork.com adresine Freighter ile bağlan.
2. Profilini doldur (kullanım amacı zorunlu).
3. Settings > API Keys > **Testnet** > anahtar iste. **Anahtar bir kez gösterilir, hemen kopyala.**

## 3. Web uygulaması

```bash
cd kervan/web
npm install
cp .env.example .env.local
# .env.local içinde TRUSTLESS_WORK_API_KEY= satırını doldur
npm run setup:testnet -- ../contracts/passport/target/wasm32v1-none/release/kervan_passport.wasm
```

Bu betik:
- platform hesabını açar ve Friendbot ile fonlar,
- platform hesabına USDC trustline ekler,
- Pasaport kontratını yükleyip başlatır,
- `PLATFORM_SECRET_KEY` ve `PASSPORT_CONTRACT_ID` değerlerini `.env.local`'e yazar.

İsteğe bağlı: `ANTHROPIC_API_KEY` eklersen Belge Ajanı belgeleri Claude ile okur. Eklemezsen kural tabanlı okuma çalışır; demo belgeleri bununla sorunsuz okunur.

```bash
npm run dev
# http://localhost:3000
```

Ana sayfadaki rozetlerden "Trustless Work escrow" ve "Pasaport kontratı" yeşil olmalı.

## 4. Freighter cüzdanını hazırla

1. Freighter > ayarlar > ağ: **Testnet**.
2. Hesabı fonla: Freighter'daki "Fund with Friendbot" butonu ya da `https://friendbot.stellar.org/?addr=G...`.
3. USDC trustline ekle: Freighter > Manage assets > Add asset > `USDC` / `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`.
4. Test USDC al: https://faucet.circle.com > Stellar Testnet > adresini gir.

Varsayılan ölçek (1/1000) ile demo siparişi escrow'a **6,45 USDC** olarak kilitlenir.

## 5. Demo akışı (video için)

1. **Freighter'ı bağla** → **Yeni sipariş başlat** → **Demo proformayı kullan**.
2. "Tek cüzdanla demo" açık kalsın → **Satıcının Pasaportunu oku** (yeni hesapta 0 puan, %10 peşin).
3. **Siparişi oluştur** → **Escrow'u oluştur** (Freighter imza) → **6,45 USDC kilitle**.
4. Üretim: **Demo üretim raporu** → onay önerilir → **Kanıtla işaretle** → **Onayla** → **Ödemeyi serbest bırak** → **Tedarikçiye yerel parayla öde**.
5. Sevkiyat: önce **Hatalı konşimentoyla**. Ajan 2.800/3.000 farkını yakalar ve işaretleme kilitlenir. *(Videonun en önemli anı.)*
6. **Doğru belge seti** → onay önerilir → işaretle → onayla → serbest bırak → öde.
7. **Ticareti Pasaport'a yaz**. Puan 0'dan 520'ye çıkar, seviye "Gümüş" olur. Sonraki siparişte peşin oran %20'ye yükselir: yeni bir sipariş açıp bunu göster.

## Sık karşılaşılan hatalar

| Hata | Çözüm |
|---|---|
| "Bu adımı G… imzalamalı" | Freighter'da doğru hesaba geç (iki cüzdanlı modda alıcı ve satıcı farklıdır). |
| Fonlama başarısız | Cüzdanda USDC trustline ve yeterli test USDC var mı? |
| Trustless Work 401/403 | API anahtarı **testnet** anahtarı mı? `.env.local`'i değiştirince `npm run dev`'i yeniden başlat. |
| Tutar çok küçük hatası | `.env.local`'de `DEMO_SCALE=0.01` yap (bu durumda 64,5 USDC gerekir). |
| Pasaport "Simülasyon hatası" | `PASSPORT_CONTRACT_ID` doğru mu? Kurulum betiğini tekrar çalıştır. |

## Teslimde neler gerçek, neler simülasyon

- **Gerçek (testnet):** Trustless Work escrow işlemleri, Pasaport kontratı, Belge Ajanı.
- **Simülasyon:** Gaian ödeme çıkışı (Gaian'ın Stellar testnet'i yok) ve Fystack kural kontrolü. Arayüzde açıkça etiketli.
