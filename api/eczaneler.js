// api/eczaneler.js

// Kaynaklar aynı anda okunur; listesi dolu olan ilk kaynak (sıraya göre) kullanılır.
// parser: "haberturk" -> Habertürk düzeni, "demiroren" -> Vatan / Fanatik / Posta düzeni
const SOURCES = [
  { name: "Habertürk", url: "https://www.haberturk.com/nobetci-eczaneler/kocaeli", parser: "haberturk" },
  { name: "Gazete Vatan", url: "https://www.gazetevatan.com/nobetci-eczaneler/kocaeli/", parser: "demiroren" },
  { name: "Fanatik", url: "https://www.fanatik.com.tr/nobetci-eczaneler/kocaeli/", parser: "demiroren" },
  { name: "Posta", url: "https://www.posta.com.tr/nobetci-eczaneler/kocaeli/", parser: "demiroren" }
];

const DISTRICTS = [
  "Başiskele", "Çayırova", "Darıca", "Derince", "Dilovası",
  "Gebze", "Gölcük", "İzmit", "Kandıra", "Karamürsel", "Kartepe", "Körfez"
];

const PHONE_SOURCE = "0?\\s*\\(?(?:262|5\\d{2})\\)?[\\s.-]*\\d{3}[\\s.-]*\\d{2}[\\s.-]*\\d{2}";

// Sonuçlar 10 dakika bellekte tutulur
const CACHE_TTL_MS = 10 * 60 * 1000;
let cache = { data: null, at: 0 };

function cleanText(text) {
  if (!text) return "";
  return String(text)
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function normalize(text) {
  return String(text || "").toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i").replace(/ğ/g, "g").replace(/ü/g, "u")
    .replace(/ş/g, "s").replace(/ö/g, "o").replace(/ç/g, "c")
    .trim();
}

function getPhone(text) {
  const match = String(text).match(new RegExp(PHONE_SOURCE));
  return match ? match[0].replace(/\s+/g, " ").trim() : "";
}

function getMapLink(address) {
  return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(address + ", Kocaeli");
}

function dedupe(list) {
  const seen = new Set();
  return list.filter(pharmacy => {
    const key = normalize(pharmacy.name) + "|" + normalize(pharmacy.district);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// ==========================================
// VATAN / FANATİK / POSTA DÜZENİ
// ==========================================

// Yakalanan ham metinden sadece eczane adını ayıklar.
// Önceki eczanenin telefonu, "Pazar sabahına kadar." gibi cümleler ve
// küçük harfle başlayan artıklar temizlenir.
function extractName(raw) {
  let s = String(raw);

  // 1) Son telefon numarasından sonrasını al
  const phoneRe = new RegExp(PHONE_SOURCE, "g");
  let lastEnd = -1;
  let pm;
  while ((pm = phoneRe.exec(s)) !== null) lastEnd = pm.index + pm[0].length;
  if (lastEnd >= 0) s = s.slice(lastEnd);

  // 2) Son cümle sonundan (". ") sonrasını al
  const sentenceEnd = Math.max(s.lastIndexOf(". "), s.lastIndexOf("! "), s.lastIndexOf("? "));
  if (sentenceEnd >= 0) s = s.slice(sentenceEnd + 2);

  // 3) Büyük harf veya rakamla başlayana kadar baştaki artıkları sil
  s = s.replace(/^[^A-ZÇĞİÖŞÜ0-9]+/, "");

  return s.trim();
}

// Her ilçenin ilk eczanesinde ilçe başlığı ("Çayırova") ada karışabiliyor.
// Örn. "Çayırova Zeynep Eczanesi" -> "Zeynep Eczanesi"
function stripDistrictHeading(name, district) {
  const n = normalize(name);
  const d = normalize(district);
  if (n.startsWith(d + " ")) {
    const rest = name.slice(district.length + 1).trim();
    if (rest && normalize(rest) !== "eczanesi") return rest;
  }
  return name;
}

function parseDemiroren(html, sourceName) {
  const text = cleanText(html);
  const districtPattern = DISTRICTS.join("|");
  // Her eczane "... Eczanesi Kocaeli / <İlçe>" kalıbıyla başlıyor, ardından "Adres:" ve "Telefon:" geliyor.
  const anchorRegex = new RegExp("([^:]{2,60}?Eczanesi)\\s*Kocaeli\\s*/\\s*(" + districtPattern + ")", "g");

  const anchors = [];
  let m;
  let lastDistrict = "";
  while ((m = anchorRegex.exec(text)) !== null) {
    let name = extractName(m[1]);
    if (!name) continue;

    if (normalize(lastDistrict) !== normalize(m[2])) {
      name = stripDistrictHeading(name, m[2]);
    }
    lastDistrict = m[2];

    // Adın metindeki gerçek başlangıcı: önceki eczanenin telefonu önceki blokta kalsın
    const realStart = m.index + (m[1].length - name.length);
    anchors.push({
      name,
      district: m[2],
      start: realStart,
      contentStart: anchorRegex.lastIndex
    });
  }

  const pharmacies = [];
  for (let i = 0; i < anchors.length; i++) {
    const current = anchors[i];
    const next = anchors[i + 1];
    const block = text.slice(current.contentStart, next ? next.start : undefined);

    const adresMatch = block.match(/Adres:\s*([\s\S]*?)\s*Telefon:/i);
    const address = adresMatch ? cleanText(adresMatch[1]) : "";

    const telefonPart = block.split(/Telefon:/i)[1] || block;
    const phone = getPhone(telefonPart);

    if (!address && !phone) continue;

    pharmacies.push({
      name: current.name,
      district: current.district,
      address: address || current.district + ", Kocaeli",
      phone,
      map: getMapLink(address || current.district),
      source: sourceName
    });
  }

  return dedupe(pharmacies);
}

// ==========================================
// HABERTÜRK DÜZENİ
// ==========================================
// Her eczane şöyle yazılıyor:
// "Kocaeli/İzmit  Özlem Eczanesi  Adres: ...  Telefon: 0(262)322-55-04"

function parseHaberturk(html, sourceName) {
  const text = cleanText(html);
  const districtPattern = DISTRICTS.join("|");
  const re = new RegExp(
    "Kocaeli\\s*/\\s*(" + districtPattern + ")\\s+([^:]{2,80}?)\\s*Adres:\\s*([\\s\\S]*?)\\s*Telefon:\\s*(" + PHONE_SOURCE + ")",
    "g"
  );

  const pharmacies = [];
  let m;
  while ((m = re.exec(text)) !== null) {
    const district = m[1];
    const name = m[2].trim();
    if (!name) continue;

    const address = cleanText(m[3]).replace(/[»«]+/g, "").trim();
    const phone = m[4].replace(/\s+/g, " ").trim();

    pharmacies.push({
      name,
      district,
      address: address || district + ", Kocaeli",
      phone,
      map: getMapLink(address || district),
      source: sourceName
    });
  }

  return dedupe(pharmacies);
}

// ==========================================
// KAYNAKLARI OKU
// ==========================================

async function fetchSource(source) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);

  try {
    const response = await fetch(source.url, {
      method: "GET",
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
        "Accept-Language": "tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7",
        "Referer": "https://www.google.com/",
        "Cache-Control": "no-cache"
      },
      redirect: "follow",
      cache: "no-store",
      signal: controller.signal
    });

    if (!response.ok) throw new Error("HTTP " + response.status);

    const html = await response.text();
    if (!html || html.length < 1000) throw new Error("sayfa boş geldi");

    return source.parser === "haberturk"
      ? parseHaberturk(html, source.name)
      : parseDemiroren(html, source.name);
  } finally {
    clearTimeout(timeout);
  }
}

async function loadPharmacies() {
  if (cache.data && Date.now() - cache.at < CACHE_TTL_MS) return cache.data;

  const results = await Promise.allSettled(SOURCES.map(fetchSource));
  const notes = [];

  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    if (r.status === "fulfilled" && r.value.length > 0) {
      const data = { pharmacies: r.value, notes };
      cache = { data, at: Date.now() };
      return data;
    }
    notes.push(
      SOURCES[i].name + ": " +
      (r.status === "rejected" ? r.reason.message : "liste boş")
    );
  }

  // Hiçbir kaynakta liste yok: boş döner (önbelleğe alınmaz)
  return { pharmacies: [], notes };
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  try {
    const requestedDistrict = typeof req.query?.district === "string" ? req.query.district.trim() : "";

    const loaded = await loadPharmacies();
    let pharmacies = loaded.pharmacies;

    if (requestedDistrict) {
      pharmacies = pharmacies.filter(p => normalize(p.district) === normalize(requestedDistrict));
    }

    res.status(200).json({ success: true, data: pharmacies, notes: loaded.notes });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, error: error.message });
  }
}