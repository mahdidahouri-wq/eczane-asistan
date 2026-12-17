# Eczane Sipariş Asistanı

Bilge Grup **Eczanem Otomasyon** programından alınan günlük stok Excel (`.xlsx` / `.xls`) dosyalarını okuyarak stoğu tam olarak **0** olan ürünleri otomatik tespit eden, alfabetik sipariş listesi oluşturan ve Excel olarak dışa aktaran mobil uyumlu (PWA) web uygulamasıdır.

## Özellikler (MVP)

- **Esnek Excel Okuma:** `.xlsx` ve `.xls` dosyalarındaki başlık satırını ve değişebilen sütun adlarını (`Barkod`, `Barkod No`, `Karekod`, `Ürün Adı`, `İlaç Adı`, `Mevcut Stok`, `Stok Miktarı`, `Kalan` vb.) otomatik tespit eder.
- **Sıfır Stok & Negatif Stok Ayrımı:**
  - Stok miktarı tam olarak `0` olan ürünleri sipariş listesine alır.
  - Stok miktarı `0`'dan büyük ürünleri sipariş listesi dışında tutar.
  - Negatif stoklu (`< 0`) ürünleri sessizce normal stok saymaz; ayrı bir uyarı ve liste halinde gösterir.
- **Mükerrer Önleme ve Sıralama:** Aynı barkoda sahip ürünleri tekilleştirir ve listeyi Türkçe alfabetik sıraya göre düzenler.
- **Excel Çıktısı:** `Barkod | Ürün Adı | Mevcut Stok` sütunlarıyla biçimlendirilmiş `.xlsx` sipariş listesi indirilebilir.
- **PWA & Mobil Uyum:** Android, iPhone, tablet ve Windows bilgisayarlarda çalışır; telefonun ana ekranına uygulama olarak eklenebilir.
- **Gizlilik:** Hasta veya reçete bilgisi toplanmaz, orijinal Excel dosyası değiştirilmez.

---

## Kurulum ve Yerel Ortamda Çalıştırma

### Gereksinimler
- **Python 3.10+**
- **Node.js 18+** ve **npm**

### 1. Backend'i Başlatma (FastAPI)

```bash
cd backend
python -m venv venv
# Windows:
venv\Scripts\activate
# macOS / Linux:
source venv/bin/activate

pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

Backend `http://localhost:8000` adresinde çalışacaktır. API dokümantasyonu için `http://localhost:8000/docs` adresini açabilirsiniz.

### 2. Frontend'i Başlatma (React + Vite)

Yeni bir terminal penceresinde:

```bash
cd frontend
npm install
npm run dev
```

Tarayıcınızdan `http://localhost:5173` adresine gidin.

### Testleri Çalıştırma

```bash
cd backend
python -m unittest discover -s tests -v
```

---

## Kullanım Adımları

1. Bilge Eczanem Otomasyon programından günlük stok listenizi **Excel (.xlsx veya .xls)** formatında dışa aktarın.
2. Uygulama ana ekranındaki yükleme alanına dosyayı sürükleyip bırakın veya **Excel Dosyası Seç** butonuna tıklayın.
3. Ana ekranda **Toplam Ürün**, **Stokta Bulunan**, **Stoku Sıfır Olan** (ve varsa **Negatif Stok**) sayılarını görüntüleyin.
4. **Sipariş Listesini Görüntüle** butonuna basarak `Barkod | Ürün Adı | Mevcut Stok` tablosunu inceleyin ve arama yapın.
5. **Excel Olarak İndir** butonuyla sipariş listenizi `.xlsx` dosyası olarak bilgisayarınıza veya telefonunuza indirin.

### Telefona (Ana Ekrana) Ekleme (PWA)
- **Android (Chrome):** Sağ üst menüden *"Ana ekrana ekle"* veya *"Uygulamayı yükle"* seçeneğine dokunun.
- **iPhone (Safari):** Alt kısımdaki **Paylaş** simgesine dokunup *"Ana Ekrana Ekle"* seçeneğini seçin.

---

## İnternete Dağıtım (Deployment)

1. **Docker ile Tek Komutta Çalıştırma:**
   ```bash
   docker compose up --build -d
   ```
2. **Bulut Platformları:**
   - **Backend:** Render, Railway veya Fly.io üzerinde `backend/Dockerfile` ile yayınlayın. `CORS_ORIGINS` ortam değişkenine frontend alan adınızı ekleyin.
   - **Frontend:** Vercel veya Netlify üzerinde `frontend` klasörünü bağlayın (`npm run build`, çıktı klasörü `dist`). `VITE_API_URL` ortam değişkenini backend API adresinize (`https://api.alanadiniz.com/api`) ayarlayın.

---

## Gelecek Sürümler İçin Hazır Altyapı

`backend/app/db/base.py` ve `backend/app/db/models.py` dosyaları; ileride eklenecek **PostgreSQL veritabanı**, **çoklu eczane (multi-tenant) hesapları**, **kullanıcı girişi**, **abonelik sistemi** ve **7/30/90 günlük satış analizi** modülleri için soyutlanmış temel sınıfları içerir.
