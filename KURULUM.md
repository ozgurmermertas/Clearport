# Clearport: Kurulum ve demo rehberi (Windows)

Bu rehber projenin Windows'ta (cmd) sıfırdan çalıştırılmasını anlatır. Proje klasörünün yolunda Türkçe karakter veya OneDrive olmamalı; bu yüzden `C:\kervan` kullanıyoruz.

## 0. Gerekenler

- Node.js 20+ (`node -v`)
- Rust: `rustup` (Windows için `x86_64-pc-windows-gnu`)
- Stellar CLI v30+: `winget install --id Stellar.StellarCLI`
- Chrome + bir Stellar cüzdanı (xBull önerilir). Sadece "Kendi cüzdanımla" modu için gerekir; hızlı demoda cüzdan gerekmez.
- Trustless Work API anahtarı (dev ortamı)

## 1. Kontrat: test ve derleme

```bat
cd C:\kervan\contracts\passport
set PATH=%USERPROFILE%\.cargo\bin;%PATH%
rustup target add wasm32v1-none
cargo test
stellar contract build
```

`cargo test` 6 test geçmeli. Çıktı: `target\wasm32v1-none\release\clearport_passport.wasm`

## 2. Trustless Work API anahtarı

1. https://dapp.trustlesswork.com adresine cüzdanla bağlan.
2. Profilini doldur (kullanım amacı zorunlu, kimlik numarası gerekmez).
3. Settings > API Keys > anahtar iste. **Anahtar bir kez gösterilir.** Sohbete değil, doğrudan `.env.local` dosyasına yapıştır.

## 3. Web uygulaması

```bat
cd C:\kervan\web
npm install
copy .env.example .env.local
```

`.env.local` içinde `TRUSTLESS_WORK_API_KEY=` satırını doldur, sonra:

```bat
npm run setup:testnet -- ../contracts/passport/target/wasm32v1-none/release/clearport_passport.wasm
npm run dev
```

Kurulum betiği platform hesabını açıp fonlar, USDC trustline ekler, Ticaret Pasaportu kontratını yükleyip başlatır ve `PLATFORM_SECRET_KEY` ile `PASSPORT_CONTRACT_ID` değerlerini `.env.local`'e yazar. **`.env.local` asla GitHub'a gönderilmez** (`.gitignore` içinde).

Kontratı zaten kurduysan bu adımı tekrar çalıştırmana gerek yok; `.env.local`'deki değerler yeterli.

Tarayıcıda http://localhost:3000 aç. Ana sayfadaki rozetlerden "Trustless Work escrow" ve "Ticaret Pasaportu (Soroban)" yeşil olmalı.

İsteğe bağlı: `ANTHROPIC_API_KEY` eklersen Belge Ajanı serbest biçimli belgeleri Claude ile okur. Eklemezsen kural tabanlı okuma çalışır; demo belgeleri bununla sorunsuz okunur.

## 4. Hızlı demo (önerilen, cüzdan gerektirmez)

1. **Ana sayfa → Demo hesaplarını hazırla.** Alıcı ve satıcı için iki test hesabı fonlanır, USDC trustline açılır ve alıcıya test USDC alınır (20-40 sn).
2. **Hızlı demoyu başlat → Demo proformayı kullan → Siparişi oluştur.** Satıcının Pasaportu "Yeni" olduğu için üretimde %10 serbest bırakılır.
3. **Görünüm: Alıcı.** Escrow'u oluştur → 6,45 USDC kilitle. İstersen **Satıcıyı davet et** ile linki alıp gizli pencerede aç (satıcı görünümü).
4. **Görünüm: Satıcı.** Üretim: **Demo üretim raporu** → **Kanıtla işaretle**. **Görünüm: Alıcı** → Onayla → Ödemeyi serbest bırak.
5. **Satıcı:** Sevkiyat için önce **Hatalı konşimentoyla**. Ajan 2.800/3.000 farkını yakalar ve işaretleme kilitlenir *(videonun en önemli anı)*. Sonra **Doğru belge seti** → işaretle. **Alıcı:** onayla → serbest bırak.
6. **Satıcı:** **Tedarikçiye yerel parayla öde** (Fystack → Gaian simülasyonu).
7. **Ticareti Pasaport'a yaz.** Puan 0'dan 520'ye çıkar, seviye "Gümüş" olur. Yeni bir sipariş açınca üretimde artık %20 serbest bırakıldığını göster.
8. **Pasaport** sekmesi → **Demo satıcı**: sicil herkes tarafından okunabilir.

Sağ üstteki **TR | EN** düğmesi tüm arayüzü İngilizceye çevirir (video için İngilizce önerilir).

## 5. Kendi cüzdanınla (isteğe bağlı)

1. xBull'u kur, ağı Testnet yap. Ayarlar > Lock settings'ten kilitlenme süresini uzat (her imzada şifre sormasın).
2. Sitede **Cüzdanı bağla**. Cüzdan panelinde sırayla: Friendbot ile XLM al → **USDC trustline ekle** → **XLM → 20 USDC çevir** (testnet borsası; Circle faucet'inde artık Stellar yok).
3. **Kendi cüzdanımla başla.** "Tek cüzdan" açıkken alıcı ve satıcı rolleri senin adresin olur; her adımı cüzdanda imzalarsın.

## Sık karşılaşılan hatalar

| Hata | Çözüm |
|---|---|
| Sayfa açılmıyor / "Module not found" | Terminalde Ctrl+C, `npm install`, sonra `npm run dev`. |
| "… must sign this step" | Cüzdanda doğru hesaba geç (alıcı ve satıcı farklı adreslerse). |
| Fonlama başarısız | USDC trustline ve yeterli test USDC var mı? Demo modunda **Demo hesaplarını hazırla**'ya tekrar bas. |
| Trustless Work 401/403 | API anahtarını kontrol et; `.env.local`'i değiştirince `npm run dev`'i yeniden başlat. |
| Pasaport hatası | `PASSPORT_CONTRACT_ID` doğru mu? |

## Neler gerçek, neler simülasyon

- **Gerçek (testnet):** Trustless Work escrow işlemleri, Ticaret Pasaportu kontratı, Belge Ajanı, USDC trustline ve DEX takası.
- **Simülasyon:** Gaian ödeme çıkışı ve Fystack kural kontrolü. Arayüzde açıkça etiketli.
