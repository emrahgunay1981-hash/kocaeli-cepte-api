// ==========================================
// KOCAELİ CEPTE
// NAMAZ VAKİTLERİ (İZMİT) + EN YAKIN VAKİT
// ==========================================

const CITY = "Izmit";
const COUNTRY = "Turkey";
const METHOD = 13; // Diyanet İşleri Başkanlığı hesabı
const TZ_OFFSET_HOURS = 3; // Türkiye saati (UTC+3)

const PRAYERS = [
  { key: "Fajr", name: "İmsak" },
  { key: "Sunrise", name: "Güneş" },
  { key: "Dhuhr", name: "Öğle" },
  { key: "Asr", name: "İkindi" },
  { key: "Maghrib", name: "Akşam" },
  { key: "Isha", name: "Yatsı" }
];

function pad(n) {
  return String(n).padStart(2, "0");
}

// Türkiye saatine kaydırılmış tarih (UTC getter'ları ile okunur)
function turkeyDate(offsetDays = 0) {
  return new Date(Date.now() + TZ_OFFSET_HOURS * 3600 * 1000 + offsetDays * 24 * 3600 * 1000);
}

function dateKey(d) {
  return `${pad(d.getUTCDate())}-${pad(d.getUTCMonth() + 1)}-${d.getUTCFullYear()}`;
}

function cleanTime(value) {
  const m = String(value || "").match(/(\d{1,2}):(\d{2})/);
  return m ? `${pad(m[1])}:${m[2]}` : null;
}

// "HH:MM" (Türkiye saati) -> gerçek zaman damgası (ms)
function toTimestamp(d, time) {
  const m = String(time || "").match(/(\d{1,2}):(\d{2})/);
  if (!m) return null;
  return Date.UTC(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate(),
    Number(m[1]) - TZ_OFFSET_HOURS,
    Number(m[2])
  );
}

async function fetchDay(dateStr) {
  const url =
    `https://api.aladhan.com/v1/timingsByCity/${dateStr}` +
    `?city=${CITY}&country=${COUNTRY}&method=${METHOD}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);

  try {
    const response = await fetch(url, { signal: controller.signal, cache: "no-store" });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const json = await response.json();
    const timings = json && json.data && json.data.timings;
    if (!timings) throw new Error("Vakit bilgisi yok");
    return timings;
  } finally {
    clearTimeout(timeout);
  }
}

// Gün başına bir kez çekilir, sonra bellekte tutulur
const dayCache = {};

async function getDay(d) {
  const key = dateKey(d);
  if (dayCache[key]) return dayCache[key];

  const timings = await fetchDay(key);
  dayCache[key] = timings;

  const keys = Object.keys(dayCache);
  if (keys.length > 4) delete dayCache[keys[0]];

  return timings;
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "no-store");

  try {
    const nowMs = Date.now();
    const today = turkeyDate(0);
    const tomorrow = turkeyDate(1);

    const [todayTimings, tomorrowTimings] = await Promise.all([
      getDay(today),
      getDay(tomorrow)
    ]);

    const times = PRAYERS.map(p => {
      const time = cleanTime(todayTimings[p.key]);
      return { name: p.name, time, at: toTimestamp(today, time) };
    }).filter(p => p.time && p.at);

    let next = times.find(p => p.at > nowMs) || null;

    // Yatsı geçtiyse sıradaki vakit yarının imsakı
    if (!next) {
      const time = cleanTime(tomorrowTimings.Fajr);
      next = { name: "İmsak", time, at: toTimestamp(tomorrow, time) };
    }

    // Şu anki vakit (en son geçen vakit)
    const passed = times.filter(p => p.at <= nowMs);
    const current = passed.length ? passed[passed.length - 1] : { name: "Yatsı", time: null, at: null };

    res.status(200).json({
      ok: true,
      city: "İzmit",
      now: nowMs,
      secondsLeft: Math.max(0, Math.floor((next.at - nowMs) / 1000)),
      current,
      next,
      times
    });
  } catch (error) {
    console.log("NAMAZ API ERROR:", error.message);
    res.status(500).json({ ok: false, error: "Namaz vakitleri alınamadı" });
  }
}
