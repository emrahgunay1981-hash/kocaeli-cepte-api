// ==========================================
// KOCAELİ CEPTE
// GOOGLE NEWS + GERÇEK HABER GÖRSELLERİ
// ==========================================

// ==========================================
// YARDIMCI FONKSİYONLAR
// ==========================================

function extract(regex, str) {
  const m = str.match(regex);
  return m ? m[1].trim() : null;
}

function cleanText(str) {
  if (!str) return null;
  return str
    .replace(/<!\[CDATA\[/g, "")
    .replace(/\]\]>/g, "")
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#039;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .trim();
}

function normalizeImage(url) {
  if (!url) return null;
  url = url.trim();
  if (url.startsWith("//")) url = "https:" + url;
  if (!url.startsWith("http://") && !url.startsWith("https://")) return null;
  if (url.includes("news.google.com") || url.includes("googleusercontent.com")) return null;
  return url;
}

function timeAgo(pubDate) {
  const then = new Date(pubDate).getTime();
  if (isNaN(then)) return "";
  const diffMin = Math.floor((Date.now() - then) / 60000);
  if (diffMin < 1) return "az önce";
  if (diffMin < 60) return `${diffMin} dakika önce`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} saat önce`;
  const diffDay = Math.floor(diffHour / 24);
  return `${diffDay} gün önce`;
}

// ==========================================
// GOOGLE NEWS RSS
// ==========================================

const RSS_URL = "https://news.google.com/rss/search?q=Kocaeli&hl=tr&gl=TR&ceid=TR%3Atr";

// Ek kaynaklar: yerel haber sitelerini doğrudan ara (genel "Kocaeli" aramasında çıkmayabiliyorlar)
const EXTRA_FEEDS = [
  "https://news.google.com/rss/search?q=site:kocaeligundem.com&hl=tr&gl=TR&ceid=TR%3Atr"
];

const UA = "Mozilla/5.0 (Linux; Android 10) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36";

// Basit bellek-içi önbellek: aynı fonksiyon "ısınmış" haldeyken
// tekrar tekrar aynı ağır işi yapmasın diye birkaç dakika sonucu tutar.
let cachedResult = null;
let cachedAt = 0;
const CACHE_TTL_MS = 15 * 60 * 1000; // 15 dakika
const IMAGE_RESOLVE_LIMIT = 10; // ana sayfada görünen ilk 10 haber için görsel çözülür

// ==========================================
// META GÖRSELİ BUL
// ==========================================

function findMetaImage(html) {
  let match;

  match = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
  if (match) { const image = normalizeImage(match[1]); if (image) return image; }

  match = html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
  if (match) { const image = normalizeImage(match[1]); if (image) return image; }

  match = html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i);
  if (match) { const image = normalizeImage(match[1]); if (image) return image; }

  match = html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']twitter:image["']/i);
  if (match) { const image = normalizeImage(match[1]); if (image) return image; }

  match = html.match(/<meta[^>]+itemprop=["']image["'][^>]+content=["']([^"']+)["']/i);
  if (match) { const image = normalizeImage(match[1]); if (image) return image; }

  match = html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+itemprop=["']image["']/i);
  if (match) { const image = normalizeImage(match[1]); if (image) return image; }

  match = html.match(/"image"\s*:\s*"([^"]+)"/i);
  if (match) { const image = normalizeImage(match[1]); if (image) return image; }

  match = html.match(/<link[^>]+rel=["']image_src["'][^>]+href=["']([^"']+)["']/i);
  if (match) { const image = normalizeImage(match[1]); if (image) return image; }

  return null;
}

// ==========================================
// GOOGLE NEWS LİNKİNİ GERÇEK ADRESE ÇÖZ
// ==========================================
// Google News RSS linkleri artık doğrudan yönlendirme yapmıyor.
// Google'ın dahili "batchexecute" servisine sorup gerçek adresi almak gerekiyor.

async function getSignatureParams(googleNewsUrl) {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);

    const response = await fetch(googleNewsUrl, {
      redirect: "follow",
      headers: { "User-Agent": UA, "Accept": "text/html" },
      signal: controller.signal,
      cache: "no-store"
    });

    clearTimeout(timeout);
    if (!response.ok) return null;

    const html = await response.text();

    const idMatch = html.match(/data-n-a-id="([^"]+)"/);
    const sgMatch = html.match(/data-n-a-sg="([^"]+)"/);
    const tsMatch = html.match(/data-n-a-ts="([^"]+)"/);

    if (!idMatch || !sgMatch || !tsMatch) return null;

    return { articleId: idMatch[1], signature: sgMatch[1], timestamp: tsMatch[1] };
  } catch (error) {
    return null;
  }
}

async function decodeGoogleNewsUrls(paramsList) {
  // paramsList: [{articleId, signature, timestamp}, ...] - sırayla
  const reqs = paramsList.map(p => [
    "Fbv4je",
    JSON.stringify([
      "garturlreq",
      [["X", "X", ["X", "X"], null, null, 1, 1, "US:en", null, 1, null, null, null, null, null, 0, 1], "X", "X", 1, [1, 1, 1], 1, 1, null, 0, 0, null, 0],
      p.articleId,
      Number(p.timestamp),
      p.signature
    ])
  ]);

  const body = "f.req=" + encodeURIComponent(JSON.stringify([reqs]));

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);

    const response = await fetch("https://news.google.com/_/DotsSplashUi/data/batchexecute", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded;charset=UTF-8",
        "User-Agent": UA
      },
      body,
      signal: controller.signal,
      cache: "no-store"
    });

    clearTimeout(timeout);
    if (!response.ok) return [];

    const text = await response.text();
    const parts = text.split("\n\n");
    if (parts.length < 2) return [];

    const parsed = JSON.parse(parts[1]);
    const urls = [];

    for (const row of parsed) {
      if (!Array.isArray(row) || row[0] !== "wrb.fr" || typeof row[2] !== "string") continue;
      try {
        const inner = JSON.parse(row[2]);
        urls.push(inner[1] || null);
      } catch (e) {
        urls.push(null);
      }
    }

    return urls;
  } catch (error) {
    return [];
  }
}

// ==========================================
// GERÇEK HABER SAYFASINDAN GÖRSEL AL
// ==========================================

// Haber başlığı ile sayfanın başlığı örtüşüyor mu? (yanlış görseli engeller)
function titleWords(text) {
  return String(text || "")
    .toLocaleLowerCase("tr-TR")
    .replace(/[^a-z0-9çğıöşü\s]/gi, " ")
    .split(/\s+/)
    .filter(w => w.length >= 4);
}

function pageMatchesTitle(html, title) {
  const m =
    html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i) ||
    html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!m) return true; // başlık bulunamazsa engelleme
  const pageWords = new Set(titleWords(m[1]));
  const itemWords = titleWords(title);
  if (!itemWords.length || !pageWords.size) return true;
  const common = itemWords.filter(w => pageWords.has(w)).length;
  return common >= Math.min(2, itemWords.length);
}

async function getImageFromUrl(url, title) {
  if (!url) return null;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);

    const response = await fetch(url, {
      redirect: "follow",
      headers: { "User-Agent": UA, "Accept": "text/html,application/xhtml+xml" },
      signal: controller.signal,
      cache: "no-store"
    });

    clearTimeout(timeout);
    if (!response.ok) return null;

    const html = await response.text();
    if (title && !pageMatchesTitle(html, title)) return null;
    return findMetaImage(html);
  } catch (error) {
    return null;
  }
}

// ==========================================
// AYNI HABERİ TEKİLLEŞTİR (BENZER BAŞLIK KONTROLÜ)
// ==========================================
// Farklı ajanslar aynı haberi farklı başlıkla yayınlıyor.
// Başlıktaki kaynak adı atılır, kelimeler köküne (ilk 5 harf) indirilir,
// çok genel kelimeler (şüpheli, tutuklandı, ilçe adları, ajans adları)
// sayılmaz. Geriye kalan kökler yeterince örtüşüyorsa haber tekrar sayılır.

const STOP_STEMS = new Set([
  "kocae", "izmit", "gebze", "derin", "körfe", "gölcü", "darıc", "çayır",
  "karte", "karam", "kandı", "başis", "dilov", "kören",
  "şüphe", "tutuk", "ilişk", "yakal", "gözal", "alınd", "yaşın",
  "haber", "ajans", "ihlas", "demir", "sonra", "açıkl"
]);

function stripSource(title) {
  let t = String(title || "");
  for (let i = 0; i < 3; i++) {
    const next = t.replace(/\s[-–—|]\s[^-–—|]*$/, "");
    if (next === t) break;
    t = next;
  }
  return t;
}

function titleStems(title) {
  const stems = new Set();
  for (const w of titleWords(stripSource(title))) {
    const s = w.slice(0, 5);
    if (!STOP_STEMS.has(s)) stems.add(s);
  }
  return stems;
}

// ==========================================
// HABERLERİ AL
// ==========================================

// ==========================================
// GOOGLE NEWS
// ==========================================

async function getGoogleNews(feedUrl = RSS_URL) {
  try {
    const response = await fetch(feedUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 KocaeliCepte/1.0",
        "Accept": "application/rss+xml, application/xml, text/xml"
      },
      cache: "no-store"
    });

    if (!response.ok) throw new Error(`Google News HTTP ${response.status}`);

    const xml = await response.text();
    const itemBlocks = xml.match(/<item[\s\S]*?<\/item>/gi) || [];
    const items = [];

    for (const block of itemBlocks.slice(0, 20)) {
      const title = cleanText(extract(/<title>([\s\S]*?)<\/title>/i, block));
      const link = cleanText(extract(/<link>([\s\S]*?)<\/link>/i, block));
      const pubDate = cleanText(extract(/<pubDate>([\s\S]*?)<\/pubDate>/i, block));
      const source = cleanText(extract(/<source[^>]*>([\s\S]*?)<\/source>/i, block));

      if (!title || !link) continue;

      let finalTitle = title;
      let finalSource = source || "Google News";

      if (!source && title.includes(" - ")) {
        const parts = title.split(" - ");
        if (parts.length >= 2) {
          finalSource = parts[parts.length - 1].trim();
          finalTitle = parts.slice(0, -1).join(" - ").trim();
        }
      }

      items.push({
        title: finalTitle,
        link,
        category: "Kocaeli",
        image: null,
        time: pubDate ? timeAgo(pubDate) : "",
        pubDate,
        source: finalSource
      });
    }

    return items;
  } catch (error) {
    console.log("Google News alınamadı:", error.message);
    return [];
  }
}

async function resolveGoogleImages(itemsForImages) {
  const paramsList = [];
  for (let i = 0; i < itemsForImages.length; i += 5) {
    const batch = itemsForImages.slice(i, i + 5);
    const results = await Promise.all(batch.map(item => getSignatureParams(item.link)));
    results.forEach((params, idx) => { paramsList[i + idx] = params; });
  }

  const validIndexes = [];
  const validParams = [];
  paramsList.forEach((params, idx) => {
    if (params) {
      validIndexes.push(idx);
      validParams.push(params);
    }
  });

  // Her haber için adresi AYRI ayrı çöz: toplu çözümde bir satır atlanırsa
  // sıralama kayar ve görseller yanlış habere gider.
  if (validParams.length > 0) {
    const decoded = await Promise.all(
      validParams.map(p => decodeGoogleNewsUrls([p]).then(r => (r && r[0]) || null).catch(() => null))
    );
    decoded.forEach((realUrl, i) => {
      const itemIndex = validIndexes[i];
      if (itemIndex !== undefined && realUrl) {
        itemsForImages[itemIndex].realUrl = realUrl;
      }
    });
  }

  for (let i = 0; i < itemsForImages.length; i += 5) {
    const batch = itemsForImages.slice(i, i + 5);
    await Promise.all(
      batch.map(async item => {
        if (item.realUrl) {
          item.image = await getImageFromUrl(item.realUrl, item.title);
        }
      })
    );
  }
}

const BLOCKED_SOURCES = ["haberler.com", "haberler"];
function isBlockedItem(item) {
  const s = String(item.source || "").toLocaleLowerCase("tr-TR").trim();
  const t = String(item.title || "").toLocaleLowerCase("tr-TR");
  return BLOCKED_SOURCES.some(b => s === b || s.includes("haberler.com") || t.endsWith("- " + b));
}

async function getNews() {

  const feedResults = await Promise.all([
    getGoogleNews(RSS_URL),
    ...EXTRA_FEEDS.map(u => getGoogleNews(u))
  ]);
  const rawItems = feedResults.flat();

  // ======================================
  // TARİHE GÖRE SIRALA, SONRA TEKRAR HABERLERİ ELE
  // En yeni haber kalır, aynı haberin diğer ajanslardaki
  // kopyaları atılır. (Görsel çözme adımı en üstte görünecek
  // haberleri hedeflesin diye bu işlem görselden ÖNCE yapılır.)
  // ======================================

  const sortedItems = rawItems
    .filter(item => !isBlockedItem(item))
    .sort((a, b) => new Date(b.pubDate || 0) - new Date(a.pubDate || 0));

  const googleItems = [];
  const keptStems = [];
  const seenTitles = new Set();

  for (const item of sortedItems) {
    const exactKey = item.title.toLowerCase().replace(/[^a-z0-9çğıöşü\s]/gi, "").replace(/\s+/g, " ").trim();
    if (seenTitles.has(exactKey)) continue;

    const stems = titleStems(item.title);
    let duplicate = false;
    for (const other of keptStems) {
      const common = [...stems].filter(s => other.has(s)).length;
      const smaller = Math.min(stems.size, other.size);
      if (common >= 2 && smaller > 0 && common / smaller >= 0.6) {
        duplicate = true;
        break;
      }
    }

    if (!duplicate) {
      seenTitles.add(exactKey);
      googleItems.push(item);
      keptStems.push(stems);
    }
  }

  // ======================================
  // GOOGLE NEWS LİNKLERİNİ GERÇEK ADRESE ÇÖZ
  // Bu işlem tek başına yavaş kaynaklarda çok uzayabildiği
  // için sabit bir üst süre sınırı içinde çalıştırılır;
  // süre dolarsa görselsiz de olsa haberler döner, fonksiyon
  // hiçbir zaman zaman aşımıyla çökmez.
  // ======================================

  const itemsForImages = googleItems.slice(0, IMAGE_RESOLVE_LIMIT);

  await Promise.race([
    resolveGoogleImages(itemsForImages),
    new Promise(resolve => setTimeout(resolve, 8000))
  ]);

  return googleItems;
}

// ==========================================
// API
// ==========================================

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");

  if (cachedResult && (Date.now() - cachedAt) < CACHE_TTL_MS) {
    res.status(200).json(cachedResult);
    return;
  }

  try {
    const items = await getNews();

    // items zaten tekilleştirilmiş ve tarihe göre sıralanmış
    // halde gelir (getNews içinde, görsel çözmeden önce yapıldı)
    const balanced = items.slice(0, 20);

    const sourceCount = {};
    balanced.forEach(item => {
      const source = item.source || "Bilinmiyor";
      sourceCount[source] = (sourceCount[source] || 0) + 1;
    });

    const imageCount = balanced.filter(item => !!item.image).length;

    const payload = {
      ok: true,
      updated: new Date().toISOString(),
      count: balanced.length,
      imageCount,
      sources: Object.keys(sourceCount),
      sourceCount,
      items: balanced
    };

    // Boş sonucu önbelleğe alma: Google News bir kez cevap vermezse
    // 15 dakika boyunca boş haber göstermesin.
    if (balanced.length > 0) {
      cachedResult = payload;
      cachedAt = Date.now();
    }

    res.status(200).json(payload);
  } catch (error) {
    console.log("NEWS API ERROR:", error.message);
    res.status(500).json({
      ok: false,
      error: "Kocaeli haberleri alınamadı",
      count: 0,
      imageCount: 0,
      items: []
    });
  }
}
