import React, { useRef, useState } from "react";

const FEATURES = [
  {
    icon: "⚡",
    title: "Günlük & Nöbet Siparişi",
    desc: "Biten, azalan ve eksiye düşen stokları saniyeler içinde yakalayın; reçete ve nöbet talebini kaçırmayın.",
    tag: "Otomatik Filtre",
  },
  {
    icon: "📈",
    title: "Zam Öncesi Simülatör",
    desc: "Bütçenizi seçtiğiniz ayların satış hızına göre en kârlı ürünlere dağıtın; alternatif getiriyle kıyaslayın.",
    tag: "Bütçe Dağıtımı",
  },
  {
    icon: "❄️",
    title: "Sezon Öncesi Fırsatlar",
    desc: "Yıllık hafızadan kış, ilkbahar, yaz ve sonbahar piklerini yakalayın; güncel stoğu otomatik düşün.",
    tag: "12 Aylık Profil",
  },
  {
    icon: "💰",
    title: "Hareketsiz Stok (Ölü Sermaye)",
    desc: "Rafta bekleyip para bağlayan ürünleri tespit edin; sezonluk ürünleri yanlışlıkla iade etmeyin.",
    tag: "Sermaye Koruma",
  },
  {
    icon: "🤝",
    title: "Kardeş Eczaneler",
    desc: "Gruptaki eczanelerle stokları eşleştirin; elinizde veya kardeş eczanede olan ürünü boşuna almayın.",
    tag: "Ortak Stok",
  },
  {
    icon: "🗂️",
    title: "Yıllık Satış Hafızası",
    desc: "Yıllık Excel veya PDF raporunuzu bir kez yükleyin; tüm simülasyonlar sizin gerçek hızınızla çalışsın.",
    tag: "Akıllı Hafıza",
  },
];

const STEPS = [
  {
    num: "01",
    title: "Ücretsiz Hesap Açın",
    desc: "14 gün ücretsiz deneme ile saniyeler içinde eczanenizi oluşturun. Kredi kartı gerekmez.",
  },
  {
    num: "02",
    title: "Raporunuzu Yükleyin",
    desc: "Bilge Grup Eczanem'den aldığınız Excel veya PDF raporunu sürükleyip bırakın.",
  },
  {
    num: "03",
    title: "Kararlarınızı Hemen Alın",
    desc: "Günlük sipariş, zam planı, sezon fırsatları ve ölü sermaye önerileriniz anında hazır.",
  },
];

const FAQS = [
  {
    q: "Hangi eczane programlarıyla uyumludur?",
    a: "Bilge Grup Eczanem raporlarıyla birebir test edilmiştir; Excel (.xls, .xlsx) ve PDF tablo çıktısı veren tüm eczane otomasyonlarıyla çalışır.",
  },
  {
    q: "Hasta veya reçete verilerim sisteme aktarılıyor mu?",
    a: "Hayır. Sistem yalnızca barkod, ürün adı, stok ve satış toplamlarını işler. Hasta adı, TCKN veya reçete içeriği alınmaz.",
  },
  {
    q: "Telefondan kullanabilir miyim?",
    a: "Evet. Eczane Asistan mobil uyumludur ve PWA desteği sayesinde telefonunuzun ana ekranına ekleyip uygulama gibi kullanabilirsiniz.",
  },
  {
    q: "14 günlük deneme süresi bitince ne olur?",
    a: "Hesabınız otomatik ücretlendirilmez. Devam etmek isterseniz yönetici onayıyla aboneliğinizi aktif edebilirsiniz.",
  },
];

const BAR_HEIGHTS = [38, 52, 46, 68, 74, 61, 88, 95, 79, 84, 66, 92];
const BAR_LABELS = ["O", "Ş", "M", "N", "M", "H", "T", "A", "E", "E", "K", "A"];

export default function LandingPage({ onOpenAuth }) {
  const stageRef = useRef(null);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, mx: 50, my: 50, px: 0, py: 0, active: false });
  const [openFaq, setOpenFaq] = useState(0);
  const [slideIdx, setSlideIdx] = useState(0);
  const touchStartX = useRef(null);
  const SLIDE_COUNT = 4;
  const SLIDE_TITLES = [
    "Zam & Satış Hızı",
    "Günlük Sipariş",
    "Kardeş Eczaneler",
    "Ödeme Takvimi",
  ];

  const goPrevSlide = () => setSlideIdx((i) => (i - 1 + SLIDE_COUNT) % SLIDE_COUNT);
  const goNextSlide = () => setSlideIdx((i) => (i + 1) % SLIDE_COUNT);

  const handleTouchStart = (e) => {
    if (e.touches && e.touches.length === 1) {
      touchStartX.current = e.touches[0].clientX;
    }
  };
  const handleTouchEnd = (e) => {
    if (touchStartX.current === null || !e.changedTouches || !e.changedTouches.length) return;
    const dx = e.changedTouches[0].clientX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(dx) > 40) {
      if (dx < 0) goNextSlide();
      else goPrevSlide();
    }
  };

  const handleStageMove = (e) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    const ry = (x - 0.5) * 16;
    const rx = (0.5 - y) * 14;
    setTilt({
      rx: Number(rx.toFixed(2)),
      ry: Number(ry.toFixed(2)),
      mx: Math.round(x * 100),
      my: Math.round(y * 100),
      px: Number(((x - 0.5) * 28).toFixed(1)),
      py: Number(((y - 0.5) * 22).toFixed(1)),
      active: true,
    });
  };

  const handleStageLeave = () => {
    setTilt({ rx: 0, ry: 0, mx: 50, my: 50, px: 0, py: 0, active: false });
  };

  return (
    <div className="landing-page">
      {/* Hero */}
      <section className="landing-hero">
        <div className="landing-hero-text">
          <span className="landing-pill">
            <span className="landing-pill-dot" />
            14 Gün Ücretsiz Deneme • Kart Gerekmez
          </span>
          <h2 className="landing-title">
            Eczanenizin stoğunu, zam öncesi alımını ve ölü sermayesini{" "}
            <span className="landing-gradient-text">tek ekrandan</span> yönetin.
          </h2>
          <p className="landing-subtitle">
            Bilge Grup Eczanem raporlarıyla (Excel/PDF) uyumlu akıllı karar desteği.
            Stok eksiğini, kârlı zam alımını ve rafta bekleyen sermayeyi saniyeler içinde görün.
          </p>

          <div className="landing-cta-row">
            <button
              type="button"
              className="btn btn-primary landing-cta-primary"
              onClick={() => onOpenAuth("register")}
            >
              14 Gün Ücretsiz Başla
            </button>
            <a href="#nasil-calisir" className="btn btn-outline landing-cta-secondary">
              Nasıl Çalışır?
            </a>
          </div>

          <div className="landing-micro-trust">
            <span>✓ Kurulum gerekmez</span>
            <span>✓ Hasta verisi alınmaz</span>
            <span>✓ Mobil & PWA uyumlu</span>
          </div>
        </div>

        {/* Interactive 3D Cursor-Reactive Stage */}
        <div
          ref={stageRef}
          className="hero-stage"
          onMouseMove={handleStageMove}
          onMouseLeave={handleStageLeave}
          aria-label="Etkileşimli Eczane Asistan önizleme paneli"
        >
          <div
            className="hero-orb hero-orb-1"
            style={{ transform: `translate3d(${tilt.px * -0.9}px, ${tilt.py * -0.9}px, 0)` }}
          />
          <div
            className="hero-orb hero-orb-2"
            style={{ transform: `translate3d(${tilt.px * 0.8}px, ${tilt.py * 0.8}px, 0)` }}
          />

          <div
            className={`hero-card-3d ${tilt.active ? "is-tilting" : ""}`}
            style={{
              transform: `perspective(1200px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
              "--mx": `${tilt.mx}%`,
              "--my": `${tilt.my}%`,
            }}
          >
            <div className="hero-card-glow" />

            <div className="mock-topbar">
              <div className="mock-dots">
                <span />
                <span />
                <span />
              </div>
              <span className="mock-title">{SLIDE_TITLES[slideIdx]} • Önizleme</span>
              <span className="mock-live-badge">● Aktif</span>
            </div>

            <div className="hero-carousel-shell">
              <button
                type="button"
                className="hero-carousel-side-btn prev"
                onClick={goPrevSlide}
                aria-label="Önceki görsel"
              >
                ‹
              </button>

              <div
                className="hero-carousel-viewport"
                onTouchStart={handleTouchStart}
                onTouchEnd={handleTouchEnd}
              >
                <div
                  className="hero-carousel-track"
                  style={{ transform: `translateX(-${slideIdx * 100}%)` }}
                >
                {/* Slide 1: Zam & Satış Hızı */}
                <div className="hero-carousel-slide">
                  <div className="mock-kpi-grid">
                    <div className="mock-kpi navy">
                      <span className="mock-kpi-label">Kullanılan Bütçe</span>
                      <strong className="mock-kpi-value">₺499.920</strong>
                    </div>
                    <div className="mock-kpi green">
                      <span className="mock-kpi-label">Tahmini Zam Kârı</span>
                      <strong className="mock-kpi-value">+₺124.980</strong>
                    </div>
                    <div className="mock-kpi amber">
                      <span className="mock-kpi-label">Önerilen Kutu</span>
                      <strong className="mock-kpi-value">3.050</strong>
                    </div>
                  </div>

                  <div className="mock-chart-box">
                    <div className="mock-chart-header">
                      <span>12 Aylık Satış Hızı</span>
                      <span className="mock-chip-green">Pik: Kış Sezonu</span>
                    </div>
                    <div className="mock-bars">
                      {BAR_HEIGHTS.map((h, i) => (
                        <div key={i} className="mock-bar-col">
                          <div
                            className={`mock-bar ${i === 11 || i === 0 || i === 1 ? "peak" : ""}`}
                            style={{ height: `${h}%` }}
                          />
                          <span className="mock-bar-lbl">{BAR_LABELS[i]}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="mock-rows">
                    <div className="mock-row">
                      <span className="mock-row-name">PAROL 500 MG 30 TB</span>
                      <span className="mock-row-badge ok">Stok: 225 ✓</span>
                    </div>
                    <div className="mock-row">
                      <span className="mock-row-name">ARVELES 25 MG 20 TB</span>
                      <span className="mock-row-badge warn">Öneri: +11</span>
                    </div>
                    <div className="mock-row">
                      <span className="mock-row-name">IBUCOLD-C 30 TB</span>
                      <span className="mock-row-badge ok">Kardeş Stok Eşleşti</span>
                    </div>
                  </div>
                </div>

                {/* Slide 2: Günlük Sipariş & Yok Listesi */}
                <div className="hero-carousel-slide">
                  <div className="mock-kpi-grid">
                    <div className="mock-kpi red">
                      <span className="mock-kpi-label">Biten Ürün</span>
                      <strong className="mock-kpi-value">14</strong>
                    </div>
                    <div className="mock-kpi amber">
                      <span className="mock-kpi-label">Kritik Stok</span>
                      <strong className="mock-kpi-value">27</strong>
                    </div>
                    <div className="mock-kpi navy">
                      <span className="mock-kpi-label">Yok Listesi</span>
                      <strong className="mock-kpi-value">6</strong>
                    </div>
                  </div>

                  <div className="mock-chart-box">
                    <div className="mock-chart-header">
                      <span>Günlük &amp; Nöbet Özeti</span>
                      <span className="mock-chip-red">Hızlı Aksiyon</span>
                    </div>
                    <div className="mock-progress-list">
                      <div className="mock-progress-item">
                        <div className="mock-progress-top">
                          <span>Stok Yeterliliği</span>
                          <strong>%82</strong>
                        </div>
                        <div className="mock-progress-track">
                          <div className="mock-progress-fill green" style={{ width: "82%" }} />
                        </div>
                      </div>
                      <div className="mock-progress-item">
                        <div className="mock-progress-top">
                          <span>Acil Sipariş Oranı</span>
                          <strong>%18</strong>
                        </div>
                        <div className="mock-progress-track">
                          <div className="mock-progress-fill amber" style={{ width: "18%" }} />
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="mock-rows">
                    <div className="mock-row">
                      <span className="mock-row-name">AUGMENTIN-BID 1000 MG</span>
                      <span className="mock-row-badge danger">Stok: 0 • Ekle</span>
                    </div>
                    <div className="mock-row">
                      <span className="mock-row-name">DOLOREX 50 MG 20 DRJ</span>
                      <span className="mock-row-badge warn">Stok: 2 • Kritik</span>
                    </div>
                    <div className="mock-row">
                      <span className="mock-row-name">VENTOLIN INHALER 100 MCG</span>
                      <span className="mock-row-badge ok">Yok Listesinde</span>
                    </div>
                  </div>
                </div>

                {/* Slide 3: Kardeş Eczaneler & Grup Notları */}
                <div className="hero-carousel-slide">
                  <div className="mock-kpi-grid">
                    <div className="mock-kpi navy">
                      <span className="mock-kpi-label">Gruptaki Eczane</span>
                      <strong className="mock-kpi-value">4</strong>
                    </div>
                    <div className="mock-kpi green">
                      <span className="mock-kpi-label">Eşleşen Stok</span>
                      <strong className="mock-kpi-value">19</strong>
                    </div>
                    <div className="mock-kpi amber">
                      <span className="mock-kpi-label">Okunmamış Not</span>
                      <strong className="mock-kpi-value">2</strong>
                    </div>
                  </div>

                  <div className="mock-chart-box">
                    <div className="mock-chart-header">
                      <span>Grup Notları</span>
                      <span className="mock-chip-green">Anlık Bildirim</span>
                    </div>
                    <div className="mock-chat-preview">
                      <div className="mock-chat-msg">
                        <span className="mock-chat-sender">Merkez Ecz.</span>
                        <span>Nurofen Cold 20 tb fazla var, isteyen?</span>
                      </div>
                      <div className="mock-chat-msg self">
                        <span className="mock-chat-sender">Siz</span>
                        <span>5 kutu ayırabilir misiniz?</span>
                      </div>
                    </div>
                  </div>

                  <div className="mock-rows">
                    <div className="mock-row">
                      <span className="mock-row-name">NUROFEN COLD 20 TB</span>
                      <span className="mock-row-badge ok">Kardeş: +18</span>
                    </div>
                    <div className="mock-row">
                      <span className="mock-row-name">TYLOLHOT 12 SAŞE</span>
                      <span className="mock-row-badge ok">Kardeş: +12</span>
                    </div>
                    <div className="mock-row">
                      <span className="mock-row-name">KATARIN FORTE 20 TB</span>
                      <span className="mock-row-badge warn">Grupta Yok</span>
                    </div>
                  </div>
                </div>

                {/* Slide 4: Ödeme Takvimi */}
                <div className="hero-carousel-slide">
                  <div className="mock-kpi-grid">
                    <div className="mock-kpi red">
                      <span className="mock-kpi-label">Gecikenler</span>
                      <strong className="mock-kpi-value">₺18.400</strong>
                    </div>
                    <div className="mock-kpi amber">
                      <span className="mock-kpi-label">Bu Hafta</span>
                      <strong className="mock-kpi-value">₺64.250</strong>
                    </div>
                    <div className="mock-kpi green">
                      <span className="mock-kpi-label">Ödenenler</span>
                      <strong className="mock-kpi-value">₺92.000</strong>
                    </div>
                  </div>

                  <div className="mock-chart-box">
                    <div className="mock-chart-header">
                      <span>Depo Vade Takvimi</span>
                      <span className="mock-chip-green">Aralık</span>
                    </div>
                    <div className="mock-mini-cal">
                      {["21", "22", "23", "24", "25", "26", "27"].map((d, i) => (
                        <div key={d} className={`mock-mini-day ${i === 2 ? "today" : ""}`}>
                          <span>{d}</span>
                          <div className="mock-mini-dots">
                            {i === 0 && <i className="r" />}
                            {i === 2 && <i className="g" />}
                            {i === 4 && <i className="a" />}
                            {i === 6 && <i className="a" />}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="mock-rows">
                    <div className="mock-row">
                      <span className="mock-row-name">Selçuk Ecza • 21 Ara</span>
                      <span className="mock-row-badge danger">₺18.400</span>
                    </div>
                    <div className="mock-row">
                      <span className="mock-row-name">Hedef Ecza • 25 Ara</span>
                      <span className="mock-row-badge warn">₺39.250</span>
                    </div>
                    <div className="mock-row">
                      <span className="mock-row-name">İskoop • 23 Ara</span>
                      <span className="mock-row-badge ok">Ödendi ✓</span>
                    </div>
                  </div>
                </div>
                </div>
              </div>

              <button
                type="button"
                className="hero-carousel-side-btn next"
                onClick={goNextSlide}
                aria-label="Sonraki görsel"
              >
                ›
              </button>
            </div>

            <div className="hero-carousel-dots hero-carousel-dots-only" role="tablist" aria-label="Önizleme görselleri">
              {SLIDE_TITLES.map((title, idx) => (
                <button
                  key={title}
                  type="button"
                  role="tab"
                  aria-selected={slideIdx === idx}
                  aria-label={title}
                  className={`hero-carousel-dot ${slideIdx === idx ? "active" : ""}`}
                  onClick={() => setSlideIdx(idx)}
                />
              ))}
            </div>
          </div>

          {/* Floating Parallax Chips */}
          <div
            className="hero-float-chip chip-top-left"
            style={{ transform: `translate3d(${tilt.px * 1.15}px, ${tilt.py * 1.15}px, 0)` }}
          >
            <span className="float-dot green" />
            263/263 stok eşleşti
          </div>
          <div
            className="hero-float-chip chip-bottom-right"
            style={{ transform: `translate3d(${tilt.px * -1.1}px, ${tilt.py * -1.1}px, 0)` }}
          >
            <span className="float-dot amber" />
            Ölü sermaye tespit edildi
          </div>
        </div>
      </section>

      {/* Features */}
      <section id="ozellikler" className="landing-section">
        <div className="landing-section-head">
          <h3>Tek Platformda Tüm Karar Araçları</h3>
          <p>Tahmine değil, eczanenizin kendi satış hızına ve güncel stoğuna göre karar verin.</p>
        </div>
        <div className="landing-feature-grid">
          {FEATURES.map((f) => (
            <article key={f.title} className="landing-feature-card">
              <div className="landing-feature-top">
                <span className="landing-feature-icon" aria-hidden="true">
                  {f.icon}
                </span>
                <span className="landing-feature-tag">{f.tag}</span>
              </div>
              <h4>{f.title}</h4>
              <p>{f.desc}</p>
            </article>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section id="nasil-calisir" className="landing-section">
        <div className="landing-section-head">
          <h3>3 Adımda Nasıl Çalışır?</h3>
          <p>Karmaşık kurulum veya teknik bilgi gerekmez; dakikalar içinde kullanmaya başlayın.</p>
        </div>
        <div className="landing-steps-grid">
          {STEPS.map((st) => (
            <div key={st.num} className="landing-step-card">
              <span className="landing-step-num">{st.num}</span>
              <h4>{st.title}</h4>
              <p>{st.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Security / KVKK */}
      <section id="guvenlik" className="landing-section">
        <div className="landing-trust-banner">
          <div className="landing-trust-item">
            <span className="trust-icon" aria-hidden="true">🔒</span>
            <div>
              <strong>Hasta & reçete verisi alınmaz</strong>
              <p>Ad, TCKN ve reçete içeriği asla işlenmez; yalnızca ürün ve stok toplamları analiz edilir.</p>
            </div>
          </div>
          <div className="landing-trust-item">
            <span className="trust-icon" aria-hidden="true">🛡️</span>
            <div>
              <strong>Tam eczane izolasyonu</strong>
              <p>Her eczane yalnızca kendi verisini görür; şifreler PBKDF2-SHA256 ile tuzlanarak saklanır.</p>
            </div>
          </div>
          <div className="landing-trust-item">
            <span className="trust-icon" aria-hidden="true">📱</span>
            <div>
              <strong>Bilgisayarda ve telefonda</strong>
              <p>Mobil uyumlu arayüzü ana ekranınıza ekleyip gün boyu uygulama gibi kullanabilirsiniz.</p>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="sss" className="landing-section">
        <div className="landing-section-head">
          <h3>Sıkça Sorulan Sorular</h3>
        </div>
        <div className="landing-faq-list">
          {FAQS.map((item, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div key={item.q} className={`landing-faq-item ${isOpen ? "open" : ""}`}>
                <button
                  type="button"
                  className="landing-faq-q"
                  onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                  aria-expanded={isOpen}
                >
                  <span>{item.q}</span>
                  <span className="landing-faq-plus">{isOpen ? "−" : "+"}</span>
                </button>
                {isOpen && <p className="landing-faq-a">{item.a}</p>}
              </div>
            );
          })}
        </div>
      </section>

      {/* Final CTA */}
      <section className="landing-final-cta">
        <h3>Eczanenizin verilerini kâra dönüştürmeye bugün başlayın</h3>
        <p>14 gün boyunca tüm özellikleri ücretsiz deneyin.</p>
        <div className="landing-cta-row" style={{ justifyContent: "center" }}>
          <button
            type="button"
            className="btn landing-final-btn"
            onClick={() => onOpenAuth("register")}
          >
            Ücretsiz Hesap Oluştur
          </button>
          <button
            type="button"
            className="btn landing-final-btn-outline"
            onClick={() => onOpenAuth("login")}
          >
            Giriş Yap
          </button>
        </div>
      </section>
    </div>
  );
}
