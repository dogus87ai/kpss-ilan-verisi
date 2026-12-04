# KPSS İlan Takip — ilan listesi

Bu depo, KPSS İlan Takip uygulamasının okuduğu ilan listesini (`data/feed.json`) tutar.

- Liste günde iki kez (Türkiye saatiyle 07:00 ve 19:00) GitHub Actions ile otomatik güncellenir.
- Kaynaklar: ÖSYM duyuruları (osym.gov.tr) ve Resmî Gazete Çeşitli İlânlar bölümü (resmigazete.gov.tr). Her kayıtta resmî duyurunun bağlantısı vardır.
- Bu liste resmî değildir; hiçbir kamu kurumuyla bağlantısı yoktur. Başlık, öğrenim düzeyi ve son başvuru tarihi metinden otomatik çıkarılır ve hatalı olabilir.

`collector/` klasörü listeyi üreten programdır (`npm test`, `npm run collect`).
