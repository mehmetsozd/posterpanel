# Poster Paneli (etsyposterpanel)

Yeni Etsy poster mağazası için ürün hazırlama ve yayın paneli. Tek kod, iki makine:

| Mod | Makine | Ne yapar | Asla yapmaz |
|---|---|---|---|
| `studio` | Mac | Tasarım yükleme / remix, Photoshop (upscale, export, mockup, video), AI içerik, iz denetimi, Drive'a gönderim | Etsy ile konuşmaz. Etsy alan adlarına giden her bağlantı süreç seviyesinde engellenir; engel açılışta kendini test eder, test geçmezse sunucu açılmaz. |
| `publisher` | Windows | Drive'dan ürünleri çeker, dosyaları yeniden denetler, Etsy'de listing oluşturur | Photoshop kodunu hiç yüklemez. |

İki makine arasındaki tek bağ Google Drive'dır (ürün başına bir klasör + `manifest.json`). Kod değişiklikleri Mac'te yapılır, GitHub'a gönderilir; Windows oradan çeker.

Kardeş projeler: mimari `~/Desktop/etsynewpanel` ile aynıdır; ürün akışı `~/Desktop/poster-otomasyon`'daki "Full Automation"ın sunucu taraflı halidir. poster-otomasyon'un mockup PSD kütüphanesi, video PSD'leri ve arşivi buradan **salt okunur** kullanılır.

## Özellikler

**Stüdyo (Mac)**
- **Otomasyon** — tasarımları bırak (tekli / 2'li / 3'lü set), her ürün için mockup'ları (ve set/kare ürünlerde video stilini) seç, "başlat": `upscale → export → mockup → video → AI içerik → iz denetimi → Drive` kendiliğinden ilerler. Sihirbazda "öncekiyle aynı", "rastgele 8", "kalan ürünlere de uygula" kısayolları var. Seçim bitene kadar Photoshop'a dokunulmaz.
- **Remix** — poster-otomasyon arşivindeki ürünleri (best seller filtresiyle) kaynak alıp ChatGPT görsel modeliyle yeni, farklı bir versiyonunu üretir. Sonuçlar orijinalle yan yana incelenir; onaylananlar bu mağazanın ürünü olur ve tek bir otomasyon partisine girer. Model, kalite, boyut, farklılık seviyesi ve prompt panelden ayarlanır.
- **Ürünler** — Üretimde / Drive'da / Best seller / Arşiv. Best seller görünümünde dijital teslim mesajı Drive linkiyle tek tıkla kopyalanır.
- **Mockup Kütüphanesi** — poster-otomasyon'daki PSD'lerden bu mağazada kullanılacakları seçme, favorileme.
- **Sistem** — teşhis, Drive bağlantısı, AI içerik kuralları, sürüm bilgisi.

**Yayın (Windows)**
- **Ürünler** — Drive'daki katalog, SKU ile arama, tek tek ya da toplu Etsy'ye gönderim.
- **Etsy Config** — bağlantı (çıkış IP kontrolü, uygulama anahtarları, OAuth), listing varsayılanları (kargo, iade, hazırlık, kategori, bölümler, malzeme, stok), varyasyon fiyat tabloları (tekli / 2'li / 3'lü / kare), sabit görseller, açıklama sabit bloğu, **yayın şekli** (taslak ya da doğrudan yayın) ve **otomatik yayın**.
- **Sistem** — teşhis, Drive bağlantısı, **GitHub'dan güncelleme**.

## Kurulum — Mac (stüdyo)

Node 22.13+ (24+ önerilir), Adobe Photoshop ve `~/Desktop/poster-otomasyon` gerekir.

```bash
cp .env.example .env     # APP_MODE=studio; anahtarları doldur (aşağıya bak)
npm install
npm run dev              # API :4330 + arayüz :5190
```

Geliştirme dışında: `start-mac.command` dosyasına çift tıkla (derler, `http://localhost:4330` adresini açar).

`.env` içinde doldurulacaklar:
- `OPENAI_API_KEY` — AI içerik ve Remix için.
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` — Drive için (diğer panellerdekiyle aynı OAuth istemcisi olabilir). Google Cloud'da istemcinin yönlendirme adreslerine `http://localhost:4330/api/drive/oauth/callback` eklenmeli.
- Photoshop action adları varsayılan olarak poster-otomasyon'dakilerle aynıdır.

Sonra panelde **Sistem › Bağlantılar**: Drive hesabını bağla ve bu mağaza için **yeni, ayrı** bir kök klasör seç.

## Kurulum — Windows (yayın)

1. [Node.js LTS](https://nodejs.org) ve [Git for Windows](https://git-scm.com/download/win) kur.
2. Projeyi indir: `git clone <GitHub adresi> etsyposterpanel` (özel depo ise Git ilk seferde GitHub girişi ister).
3. Klasördeki **`start-windows.bat`** dosyasına çift tıkla. İlk seferde `.env` oluşturulur (`APP_MODE=publisher`), paketler kurulur, arayüz derlenir ve `http://localhost:4330` açılır. Siyah pencere açık kaldıkça panel çalışır.
4. `.env` dosyasına `GOOGLE_CLIENT_ID` ve `GOOGLE_CLIENT_SECRET` yaz (Mac'tekinin aynısı), paneli yeniden aç.
5. **Sistem › Bağlantılar**: Drive'ı bağla, kök klasör olarak Mac'te seçtiğin klasörün **aynısını** seç.
6. **Etsy Config › Bağlantı**: çıkış IP'sini kontrol et, Etsy uygulama anahtarlarını gir, mağazayı bağla. Etsy uygulamasının "Callback URLs" alanına `http://localhost:4330/api/etsy/oauth/callback` eklenmeli.
7. **Etsy Config**'in diğer sekmeleri: varsayılanlar, fiyatlar, sabit görseller, açıklama bloğu, yayın şekli.

## Güncelleme (GitHub)

- **Mac'te:** değişikliği yap, `git commit` + `git push`.
- **Windows'ta:** panel her açılışta GitHub'ı kontrol eder ve yeni sürümü kendisi alır (gerekirse paketleri kurar, arayüzü yeniden derler). Panel açıkken yeni sürüm gelirse sol menüde "güncelleme var" görünür; **Sistem › Güncelleme › Güncelle ve yeniden başlat** yeterlidir.
- Bağlantılar ve ayarlar `data/` klasöründe ve `.env`'de durur; ikisi de git'e girmez, güncellemeden etkilenmez.
- Güncelleme takılırsa (Windows'ta izlenen bir dosya elle değişmişse) **Zorla eşitle** o makineyi GitHub'daki sürümle birebir aynı yapar.

Tüm mantık `scripts/launch.mjs` içindedir: `.env` yoksa oluşturur → (sadece yayın modunda) `git fetch` + fast-forward → `package-lock.json` değiştiyse `npm ci` → kod değiştiyse `vite build` → sunucuyu başlatır; sunucu 75 koduyla çıkarsa (panelden güncelleme istendi) baştan başlar.

## Yapı

```
scripts/launch.mjs        başlatıcı (iki makine)
server/
  index.js                önce Etsy kalkanı, sonra app.js
  app.js                  express; moda göre modules/studio ya da modules/publisher
  core/                   etsyShield, jobQueue (kalıcı, şerit başına eşzamanlılık), events (SSE), traceScrub
  db/                     node:sqlite + bir kez çalışan migration'lar (common/ + <mod>/)
  modules/system/         teşhis, işler, sürüm/güncelleme
  modules/shared/         Google Drive
  modules/studio/         ürünler, aşamalar, partiler (batches.js), Photoshop, AI içerik, Drive gönderimi
    remix/                arşiv kaynakları (salt okunur), görsel üretimi, remix iş akışı
  modules/publisher/      Drive kataloğu, Etsy istemcisi/OAuth, fiyatlar, yayın işi, otomatik yayın
src/                      React 19 arayüz; tasarım belirteçleri styles/tokens.css, ortak parçalar styles/kit.css
data/                     <mod>.sqlite + çalışma alanı (git'e girmez)
```

Uzun işler her zaman bir **iştir**: istek sıraya alır ve hemen döner, ilerleme `/api/events` üzerinden arayüze akar. Şeritler: `photoshop` (aynı anda 1), `ai` (2), `io` (2), `etsy` (1).

Notlar:
- Ürün kodu rastgele 6 karakterdir (`K7Q2M9`) ve Etsy'deki SKU ile aynıdır.
- Photoshop çıktıları üretildiği anda üst veriden arındırılır; iz denetimi geçmeyen ürün Drive'a gönderilemez; yayın makinesi indirdiği dosyaları yeniden denetler.
- Stüdyo, yayın sonucunu Etsy'den değil Drive'daki `publish.json` dosyasından okur.
- Sunucu tarafında etsynewpanel'den gelen "çoklu set" (bir listing'de birden çok 3'lü set) desteği duruyor ama arayüzde açık değil; bu mağaza tekli, 2'li ve 3'lü ürünle çalışır.
