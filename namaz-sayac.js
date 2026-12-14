// ==========================================
// KOCAELİ CEPTE
// ANA SAYFA - SIRADAKİ NAMAZ VAKTİ SAYACI
// ==========================================
// Vakitler tarayıcıdan çekilir (sunucu dosyası gerekmez).
// Kart, ana sayfada Acil Durum kartının üstüne eklenir.

(function () {
  "use strict";

  if (window.__namazSayacYuklendi) return;
  window.__namazSayacYuklendi = true;

  var CITY = "Izmit";
  var COUNTRY = "Turkey";
  var METHOD = 13; // Diyanet İşleri Başkanlığı hesabı
  var TZ = 3; // Türkiye saati (UTC+3)
  var CACHE_PREFIX = "namaz_v1_";

  var PRAYERS = [
    { key: "Fajr", name: "İmsak" },
    { key: "Sunrise", name: "Güneş" },
    { key: "Dhuhr", name: "Öğle" },
    { key: "Asr", name: "İkindi" },
    { key: "Maghrib", name: "Akşam" },
    { key: "Isha", name: "Yatsı" }
  ];

  // ---------- Stil ----------
  var style = document.createElement("style");
  style.textContent = `
    #namaz-card{margin:0 0 10px;padding:12px 14px;border-radius:16px;color:#fff;
      background:linear-gradient(135deg,#056d83 0%,#078e9d 55%,#0aa6a4 100%);
      box-shadow:0 6px 20px rgba(0,105,125,.18);cursor:pointer;
      -webkit-tap-highlight-color:transparent;user-select:none;overflow:hidden}
    #namaz-card .nz-top{display:flex;justify-content:space-between;align-items:center;
      font-size:10px;letter-spacing:1.6px;font-weight:700;color:rgba(255,255,255,.82)}
    #namaz-card .nz-city i{display:inline-block;font-style:normal;margin-left:2px}
    #namaz-card.open .nz-city i{transform:rotate(180deg)}
    #namaz-card .nz-name{margin-top:6px;font-size:19px;font-weight:900;letter-spacing:-.3px}
    #namaz-card .nz-name span{font-weight:700;color:#c9ffff;margin-left:6px}
    #namaz-card .nz-boxes{display:flex;align-items:center;gap:6px;margin-top:10px}
    #namaz-card .nz-box{flex:1;text-align:center;padding:8px 4px;border-radius:12px;
      background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.22)}
    #namaz-card .nz-box b{display:block;font-size:24px;font-weight:900;line-height:1;
      font-variant-numeric:tabular-nums}
    #namaz-card .nz-box small{display:block;margin-top:4px;font-size:8.5px;
      letter-spacing:1.2px;color:rgba(255,255,255,.8);font-weight:700}
    #namaz-card .nz-sep{font-size:20px;font-weight:900;opacity:.7}
    #namaz-card .nz-list{display:none;margin-top:10px;grid-template-columns:repeat(3,1fr);gap:6px}
    #namaz-card.open .nz-list{display:grid}
    #namaz-card .nz-item{text-align:center;padding:6px 2px;border-radius:10px;
      background:rgba(255,255,255,.10);font-size:11px}
    #namaz-card .nz-item b{display:block;font-size:13px;margin-top:2px}
    #namaz-card .nz-item.next{background:rgba(255,255,255,.28);font-weight:900}
  `;
  document.head.appendChild(style);

  // ---------- Kart ----------
  var card = document.createElement("div");
  card.id = "namaz-card";
  card.style.display = "none";
  card.innerHTML = `
    <div class="nz-top"><span>SIRADAKİ VAKİT</span><span class="nz-city">İZMİT <i>▾</i></span></div>
    <div class="nz-name">🕌 <span class="nz-pname" style="margin-left:0;color:#fff"></span><span class="nz-ptime"></span></div>
    <div class="nz-boxes">
      <div class="nz-box"><b class="nz-h">00</b><small>SAAT</small></div>
      <div class="nz-sep">:</div>
      <div class="nz-box"><b class="nz-m">00</b><small>DAKİKA</small></div>
      <div class="nz-sep">:</div>
      <div class="nz-box"><b class="nz-s">00</b><small>SANİYE</small></div>
    </div>
    <div class="nz-list"></div>
  `;
  card.addEventListener("click", function () {
    card.classList.toggle("open");
  });

  function q(sel) {
    return card.querySelector(sel);
  }

  // ---------- Yardımcılar ----------
  function pad(n) {
    return String(n).padStart(2, "0");
  }

  // Türkiye saatine kaydırılmış tarih (UTC getter'ları ile okunur)
  function trDate(offsetDays) {
    return new Date(Date.now() + TZ * 3600000 + offsetDays * 86400000);
  }

  function dateKey(d) {
    return pad(d.getUTCDate()) + "-" + pad(d.getUTCMonth() + 1) + "-" + d.getUTCFullYear();
  }

  function cleanTime(value) {
    var m = String(value || "").match(/(\d{1,2}):(\d{2})/);
    return m ? pad(m[1]) + ":" + m[2] : null;
  }

  function toTs(d, time) {
    var m = String(time || "").match(/(\d{1,2}):(\d{2})/);
    if (!m) return null;
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), Number(m[1]) - TZ, Number(m[2]));
  }

  function cleanCache(keepKeys) {
    try {
      for (var i = localStorage.length - 1; i >= 0; i--) {
        var k = localStorage.key(i);
        if (k && k.indexOf(CACHE_PREFIX) === 0 && keepKeys.indexOf(k) === -1) {
          localStorage.removeItem(k);
        }
      }
    } catch (e) {}
  }

  // ---------- Veri ----------
  function getTimings(d) {
    var key = dateKey(d);
    var cacheKey = CACHE_PREFIX + key;

    try {
      var saved = localStorage.getItem(cacheKey);
      if (saved) return Promise.resolve(JSON.parse(saved));
    } catch (e) {}

    var url =
      "https://api.aladhan.com/v1/timingsByCity/" + key +
      "?city=" + CITY + "&country=" + COUNTRY + "&method=" + METHOD;

    return fetch(url)
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then(function (json) {
        var t = json && json.data && json.data.timings;
        if (!t) throw new Error("Vakit bilgisi yok");
        var slim = {};
        PRAYERS.forEach(function (p) {
          slim[p.key] = t[p.key];
        });
        try {
          localStorage.setItem(cacheKey, JSON.stringify(slim));
        } catch (e) {}
        return slim;
      });
  }

  function buildList(d, timings) {
    var list = [];
    PRAYERS.forEach(function (p) {
      var time = cleanTime(timings[p.key]);
      var at = toTs(d, time);
      if (time && at) list.push({ name: p.name, time: time, at: at });
    });
    return list;
  }

  function loadState() {
    var today = trDate(0);
    var tomorrow = trDate(1);
    cleanCache([CACHE_PREFIX + dateKey(today), CACHE_PREFIX + dateKey(tomorrow)]);

    return getTimings(today).then(function (tt) {
      var times = buildList(today, tt);
      if (!times.length) throw new Error("Vakit listesi boş");

      var nowMs = Date.now();
      for (var i = 0; i < times.length; i++) {
        if (times[i].at > nowMs) {
          return { times: times, next: times[i] };
        }
      }

      // Yatsı geçti: sıradaki vakit yarının imsakı
      return getTimings(tomorrow).then(function (tm) {
        var list = buildList(tomorrow, tm);
        if (!list.length) throw new Error("Yarının vakitleri yok");
        var next = list[0];
        next.tomorrow = true;
        return { times: times, next: next };
      });
    });
  }

  // ---------- Ekran ----------
  var state = null;
  var busy = false;
  var lastRefresh = 0;

  function render() {
    var n = state.next;
    q(".nz-pname").textContent = n.name;
    q(".nz-ptime").textContent = n.time + (n.tomorrow ? " · yarın" : "");

    var html = "";
    state.times.forEach(function (p) {
      var isNext = !n.tomorrow && p.at === n.at;
      html += '<div class="nz-item' + (isNext ? " next" : "") + '">' + p.name + "<b>" + p.time + "</b></div>";
    });
    q(".nz-list").innerHTML = html;
  }

  function setBoxes(h, m, s) {
    q(".nz-h").textContent = pad(h);
    q(".nz-m").textContent = pad(m);
    q(".nz-s").textContent = pad(s);
  }

  function tick() {
    if (!state) return;
    var diff = state.next.at - Date.now();

    if (diff <= 0) {
      setBoxes(0, 0, 0);
      if (Date.now() - lastRefresh > 5000) {
        lastRefresh = Date.now();
        refresh();
      }
      return;
    }

    setBoxes(
      Math.floor(diff / 3600000),
      Math.floor((diff % 3600000) / 60000),
      Math.floor((diff % 60000) / 1000)
    );
  }

  function refresh() {
    if (busy) return;
    busy = true;

    loadState()
      .then(function (s) {
        state = s;
        card.style.display = "";
        render();
        tick();
      })
      .catch(function (err) {
        console.log("Namaz vakti alınamadı:", err && err.message);
        if (!state) {
          card.style.display = "none";
          setTimeout(refresh, 60000);
        }
      })
      .then(function () {
        busy = false;
      });
  }

  // ---------- Sayfaya yerleştir ----------
  function mount() {
    var anchor = document.querySelector(".emergency-card");
    if (anchor && anchor.parentNode) {
      anchor.parentNode.insertBefore(card, anchor);
      return true;
    }
    anchor = document.querySelector(".mini-finance");
    if (anchor && anchor.parentNode) {
      anchor.parentNode.insertBefore(card, anchor.nextSibling);
      return true;
    }
    return false;
  }

  var tries = 0;
  (function tryMount() {
    if (mount()) {
      refresh();
      setInterval(tick, 1000);
      document.addEventListener("visibilitychange", function () {
        if (document.visibilityState === "visible") refresh();
      });
      return;
    }
    if (++tries < 20) setTimeout(tryMount, 500);
  })();
})();
