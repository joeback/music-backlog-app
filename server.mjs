import { createServer } from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.join(__dirname, "public");
const dataDir = path.join(__dirname, "data");
const dataFile = path.join(dataDir, "music-inbox.json");

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "127.0.0.1";
const PLATFORM_RULES = [
  { name: "YouTube", patterns: ["youtube.com", "youtu.be"] },
  { name: "Bandcamp", patterns: ["bandcamp.com"] },
  { name: "Spotify", patterns: ["spotify.com"] },
  { name: "SoundCloud", patterns: ["soundcloud.com"] },
  { name: "Apple Music", patterns: ["music.apple.com"] },
  { name: "Beatport", patterns: ["beatport.com"] },
  { name: "Traxsource", patterns: ["traxsource.com"] },
  { name: "Discogs", patterns: ["discogs.com"] },
  { name: "Boomkat", patterns: ["boomkat.com"] },
  { name: "Juno", patterns: ["juno.co.uk", "junodownload.com"] }
];

const GENRE_RULES = [
  { genre: "House", patterns: [/house/i, /deep[-\s]?house/i, /minimal house/i, /acid house/i] },
  { genre: "Techno", patterns: [/techno/i, /detroit techno/i, /hard techno/i, /dub techno/i] },
  { genre: "Ambient", patterns: [/ambient/i, /drone/i, /soundscape/i] },
  { genre: "Jazz", patterns: [/jazz/i, /bebop/i, /fusion/i, /swing/i] },
  { genre: "Funk", patterns: [/funk/i, /boogie/i, /g[-\s]?funk/i] },
  { genre: "Disco", patterns: [/disco/i, /nu[-\s]?disco/i, /italo/i] },
  { genre: "Soul", patterns: [/soul/i, /neo[-\s]?soul/i] },
  { genre: "Hip-Hop", patterns: [/hip[-\s]?hop/i, /\brap\b/i, /\btrap\b/i, /\bboom bap\b/i] },
  { genre: "R&B", patterns: [/r&b/i, /rhythm and blues/i] },
  { genre: "Pop", patterns: [/\bpop\b/i, /synthpop/i, /indie pop/i] },
  { genre: "Rock", patterns: [/\brock\b/i, /post[-\s]?punk/i, /shoegaze/i] },
  { genre: "Indie", patterns: [/\bindie\b/i, /dream pop/i, /lo[-\s]?fi/i] },
  { genre: "Folk", patterns: [/\bfolk\b/i, /americana/i, /singer[-\s]?songwriter/i] },
  { genre: "Classical", patterns: [/classical/i, /orchestral/i, /chamber music/i] },
  { genre: "Reggae", patterns: [/reggae/i, /dub reggae/i, /dancehall/i] },
  { genre: "Latin", patterns: [/\blatin\b/i, /salsa/i, /cumbia/i, /reggaeton/i] },
  { genre: "Afro", patterns: [/afro/i, /afrobeats/i, /afrobeat/i, /amapiano/i] },
  { genre: "Garage", patterns: [/\bgarage\b/i, /\bukg\b/i, /2[-\s]?step/i] },
  { genre: "Drum & Bass", patterns: [/drum\s*(and|&)\s*bass/i, /\bdnb\b/i, /\bjungle\b/i] },
  { genre: "Electronica", patterns: [/electronica/i, /\belectro\b/i, /breakbeat/i] },
  { genre: "Downtempo", patterns: [/downtempo/i, /trip[-\s]?hop/i, /balearic/i] },
  { genre: "Experimental", patterns: [/experimental/i, /avant[-\s]?garde/i, /leftfield/i] }
];

const DJABLE_GENRES = new Set([
  "House",
  "Techno",
  "Garage",
  "Drum & Bass",
  "Electronica",
  "Downtempo"
]);

await ensureStore();

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);

    if (url.pathname.startsWith("/api/")) {
      await handleApi(req, res, url);
      return;
    }

    await serveStatic(req, res, url.pathname);
  } catch (error) {
    sendJson(res, 500, { error: error.message || "Unexpected server error" });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Music inbox running at http://${HOST}:${PORT}`);
});

async function handleApi(req, res, url) {
  if (req.method === "GET" && url.pathname === "/api/items") {
    const store = await readStore();
    sendJson(res, 200, store.items.sort(sortByNewest));
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/items") {
    const body = await readJsonBody(req);
    const item = await buildItemFromUrl(body.url);
    const store = await readStore();
    store.items.unshift(item);
    await writeStore(store);
    sendJson(res, 201, item);
    return;
  }

  const match = url.pathname.match(/^\/api\/items\/([^/]+)(?:\/(rescan))?$/);
  if (!match) {
    sendJson(res, 404, { error: "Route not found" });
    return;
  }

  const [, itemId, action] = match;
  const store = await readStore();
  const index = store.items.findIndex((item) => item.id === itemId);

  if (index === -1) {
    sendJson(res, 404, { error: "Item not found" });
    return;
  }

  if (req.method === "DELETE" && !action) {
    const [removed] = store.items.splice(index, 1);
    await writeStore(store);
    sendJson(res, 200, removed);
    return;
  }

  if (req.method === "PATCH" && !action) {
    const patch = await readJsonBody(req);
    const current = store.items[index];
    const next = sanitizePatchedItem(current, patch);
    store.items[index] = next;
    await writeStore(store);
    sendJson(res, 200, next);
    return;
  }

  if (req.method === "POST" && action === "rescan") {
    const rescanned = await rescanItem(store.items[index]);
    store.items[index] = rescanned;
    await writeStore(store);
    sendJson(res, 200, rescanned);
    return;
  }

  sendJson(res, 405, { error: "Method not allowed" });
}

async function serveStatic(req, res, pathname) {
  const requested = pathname === "/" ? "/index.html" : pathname;
  const safePath = path.normalize(requested).replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(publicDir, safePath);

  try {
    const content = await readFile(filePath);
    const ext = path.extname(filePath);
    const type = {
      ".html": "text/html; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".js": "application/javascript; charset=utf-8",
      ".json": "application/json; charset=utf-8"
    }[ext] || "application/octet-stream";

    res.writeHead(200, { "Content-Type": type });
    res.end(content);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
  }
}

async function buildItemFromUrl(rawUrl) {
  const sourceUrl = validateUrl(rawUrl);
  const scan = await scanMusicLink(sourceUrl);

  return {
    id: crypto.randomUUID(),
    url: sourceUrl,
    status: "unheard",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    sourceHost: new URL(sourceUrl).hostname.replace(/^www\./, ""),
    platform: detectPlatform(sourceUrl),
    title: scan.title || "",
    artist: scan.artist || "",
    label: scan.label || "",
    releaseDate: scan.releaseDate || "",
    genres: scan.genres,
    djable: scan.djable,
    notes: "",
    scanSummary: scan.summary,
    lastScanAt: new Date().toISOString(),
    rawSignals: scan.rawSignals
  };
}

async function rescanItem(item) {
  const scan = await scanMusicLink(item.url);
  return {
    ...item,
    platform: detectPlatform(item.url),
    title: scan.title || item.title,
    artist: scan.artist || item.artist,
    label: scan.label || item.label,
    releaseDate: scan.releaseDate || item.releaseDate,
    genres: scan.genres.length ? scan.genres : item.genres,
    djable: scan.djable,
    scanSummary: scan.summary,
    lastScanAt: new Date().toISOString(),
    rawSignals: scan.rawSignals,
    updatedAt: new Date().toISOString()
  };
}

async function scanMusicLink(sourceUrl) {
  const response = await fetch(sourceUrl, {
    headers: {
      "user-agent": "Mozilla/5.0 (compatible; MusicInbox/1.0; +http://localhost)"
    }
  });

  if (!response.ok) {
    throw new Error(`Could not fetch URL (${response.status})`);
  }

  const html = await response.text();
  const metadata = extractMetadata(html, sourceUrl);
  const signals = collectGenreSignals(metadata, sourceUrl);
  const genres = inferGenres(signals);
  const djable = genres.some((genre) => DJABLE_GENRES.has(genre));

  return {
    ...metadata,
    genres,
    djable,
    summary: buildSummary(metadata, genres, djable),
    rawSignals: signals.slice(0, 12)
  };
}

function extractMetadata(html, sourceUrl) {
  const titleTag = decodeHtmlEntities(matchTagContent(html, "title"));
  const meta = {
    title: decodeHtmlEntities(
      findMetaContent(html, ["og:title", "twitter:title"]) || titleTag || ""
    ),
    description: decodeHtmlEntities(
      findMetaContent(html, ["description", "og:description", "twitter:description"]) || ""
    ),
    keywords: decodeHtmlEntities(findMetaContent(html, ["keywords"]) || ""),
    siteName: decodeHtmlEntities(findMetaContent(html, ["og:site_name"]) || ""),
    artist: "",
    label: "",
    releaseDate: "",
    genres: []
  };

  const jsonLdBlocks = extractJsonLd(html);
  const jsonLdData = jsonLdBlocks.flatMap(flattenJsonLd);

  for (const entry of jsonLdData) {
    if (!meta.artist) {
      meta.artist =
        valueFromPath(entry, ["byArtist", "name"]) ||
        valueFromPath(entry, ["creator", "name"]) ||
        valueFromPath(entry, ["author", "name"]) ||
        meta.artist;
    }

    if (!meta.label) {
      meta.label =
        valueFromPath(entry, ["recordLabel", "name"]) ||
        valueFromPath(entry, ["publisher", "name"]) ||
        valueFromPath(entry, ["producer", "name"]) ||
        meta.label;
    }

    if (!meta.releaseDate) {
      meta.releaseDate =
        normalizeDate(
          entry.datePublished ||
            entry.releaseDate ||
            entry.dateCreated ||
            valueFromPath(entry, ["albumRelease", "datePublished"]) ||
            ""
        ) || meta.releaseDate;
    }

    const entryGenre = arrayify(entry.genre).map(String);
    if (entryGenre.length) {
      meta.genres.push(...entryGenre);
    }

    if (!meta.title && typeof entry.name === "string") {
      meta.title = entry.name;
    }
  }

  meta.artist =
    meta.artist ||
    decodeHtmlEntities(findMetaContent(html, ["music:musician", "author"]) || "");
  meta.releaseDate =
    meta.releaseDate ||
    normalizeDate(
      decodeHtmlEntities(
        findMetaContent(html, ["music:release_date", "article:published_time", "date"]) || ""
      )
    );

  if (!meta.label) {
    meta.label = findLikelyLabel(meta.description, html);
  }

  const split = splitTitle(meta.title);
  if (!meta.artist && split.artist) {
    meta.artist = split.artist;
  }
  if (split.title) {
    meta.title = split.title;
  }

  meta.title = cleanupTitle(meta.title, sourceUrl);
  meta.artist = cleanupValue(meta.artist);
  meta.label = cleanupValue(meta.label);
  meta.description = cleanupValue(meta.description);
  meta.keywords = cleanupValue(meta.keywords);

  return meta;
}

function splitTitle(title) {
  const cleaned = cleanupValue(title);
  if (!cleaned) {
    return { title: "", artist: "" };
  }

  const separators = [" - ", " – ", " — ", " | "];
  for (const separator of separators) {
    const parts = cleaned.split(separator).map((part) => cleanupValue(part));
    if (parts.length >= 2 && parts[0] && parts[1]) {
      const [left, right] = parts;
      if (left.split(" ").length <= 5) {
        return { artist: left, title: right };
      }
    }
  }

  return { title: cleaned, artist: "" };
}

function collectGenreSignals(metadata, sourceUrl) {
  const signals = [
    metadata.title,
    metadata.description,
    metadata.keywords,
    metadata.artist,
    metadata.label,
    metadata.siteName,
    ...metadata.genres,
    sourceUrl,
    new URL(sourceUrl).pathname
  ];

  return signals.filter(Boolean).map((value) => String(value));
}

function inferGenres(signals) {
  const hits = new Map();

  for (const signal of signals) {
    for (const rule of GENRE_RULES) {
      const matched = rule.patterns.some((pattern) => pattern.test(signal));
      if (!matched) {
        continue;
      }

      hits.set(rule.genre, (hits.get(rule.genre) || 0) + 1);
    }
  }

  return [...hits.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([genre]) => genre);
}

function sanitizePatchedItem(current, patch) {
  const nextGenres = Array.isArray(patch.genres)
    ? patch.genres.map(cleanupValue).filter(Boolean).slice(0, 5)
    : current.genres;

  const nextDjable =
    typeof patch.djable === "boolean"
      ? patch.djable
      : nextGenres.some((genre) => DJABLE_GENRES.has(genre));

  return {
    ...current,
    title: patch.title !== undefined ? cleanupValue(patch.title) : current.title,
    artist: patch.artist !== undefined ? cleanupValue(patch.artist) : current.artist,
    label: patch.label !== undefined ? cleanupValue(patch.label) : current.label,
    releaseDate:
      patch.releaseDate !== undefined
        ? normalizeDate(cleanupValue(patch.releaseDate)) || cleanupValue(patch.releaseDate)
        : current.releaseDate,
    notes: patch.notes !== undefined ? cleanupValue(patch.notes) : current.notes,
    status: patch.status === "heard" ? "heard" : patch.status === "unheard" ? "unheard" : current.status,
    genres: nextGenres,
    djable: nextDjable,
    updatedAt: new Date().toISOString()
  };
}

async function ensureStore() {
  await mkdir(dataDir, { recursive: true });

  try {
    await readFile(dataFile, "utf8");
  } catch {
    await writeFile(dataFile, JSON.stringify({ items: [] }, null, 2));
  }
}

async function readStore() {
  const raw = await readFile(dataFile, "utf8");
  const store = JSON.parse(raw);
  let changed = false;

  store.items = (store.items || []).map((item) => {
    const normalized = normalizeStoredItem(item);
    if (normalized !== item) {
      changed = true;
    }
    return normalized;
  });

  if (changed) {
    await writeStore(store);
  }

  return store;
}

async function writeStore(store) {
  await writeFile(dataFile, JSON.stringify(store, null, 2));
}

function validateUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) {
    throw new Error("A URL is required");
  }

  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("Invalid URL");
  }

  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("Only http and https URLs are supported");
  }

  return parsed.toString();
}

function normalizeStoredItem(item) {
  const sourceHost = item.sourceHost || new URL(item.url).hostname.replace(/^www\./, "");
  const platform = item.platform || detectPlatform(item.url);

  if (item.sourceHost === sourceHost && item.platform === platform) {
    return item;
  }

  return {
    ...item,
    sourceHost,
    platform
  };
}

function buildSummary(metadata, genres, djable) {
  const bits = [];
  if (genres.length) {
    bits.push(`Genre hints: ${genres.join(", ")}`);
  } else {
    bits.push("Genre hints not found");
  }

  if (djable) {
    bits.push("Marked DJable");
  }

  if (metadata.label) {
    bits.push(`Label: ${metadata.label}`);
  }

  if (metadata.releaseDate) {
    bits.push(`Released: ${metadata.releaseDate}`);
  }

  return bits.join(" • ");
}

function detectPlatform(sourceUrl) {
  const hostname = new URL(sourceUrl).hostname.replace(/^www\./, "").toLowerCase();
  const matched = PLATFORM_RULES.find((rule) =>
    rule.patterns.some((pattern) => hostname === pattern || hostname.endsWith(`.${pattern}`))
  );

  if (matched) {
    return matched.name;
  }

  if (hostname === "127.0.0.1" || hostname === "localhost") {
    return "Local";
  }

  return hostname;
}

function findMetaContent(html, keys) {
  for (const key of keys) {
    const regexes = [
      new RegExp(
        `<meta[^>]+(?:name|property)=["']${escapeRegExp(key)}["'][^>]+content=["']([^"']+)["'][^>]*>`,
        "i"
      ),
      new RegExp(
        `<meta[^>]+content=["']([^"']+)["'][^>]+(?:name|property)=["']${escapeRegExp(key)}["'][^>]*>`,
        "i"
      )
    ];

    for (const regex of regexes) {
      const match = html.match(regex);
      if (match?.[1]) {
        return match[1];
      }
    }
  }

  return "";
}

function matchTagContent(html, tagName) {
  const match = html.match(new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)</${tagName}>`, "i"));
  return match?.[1] || "";
}

function extractJsonLd(html) {
  const matches = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  return matches.map((match) => match[1]).filter(Boolean);
}

function flattenJsonLd(raw) {
  try {
    const parsed = JSON.parse(raw.trim());
    return flattenJsonLdNode(parsed);
  } catch {
    return [];
  }
}

function flattenJsonLdNode(node) {
  if (Array.isArray(node)) {
    return node.flatMap(flattenJsonLdNode);
  }

  if (!node || typeof node !== "object") {
    return [];
  }

  if (Array.isArray(node["@graph"])) {
    return [...node["@graph"].flatMap(flattenJsonLdNode), node];
  }

  return [node];
}

function valueFromPath(input, pathParts) {
  let current = input;
  for (const part of pathParts) {
    if (!current || typeof current !== "object") {
      return "";
    }
    current = current[part];
  }

  if (typeof current === "string") {
    return current;
  }

  return "";
}

function arrayify(value) {
  if (Array.isArray(value)) {
    return value;
  }
  if (value === undefined || value === null || value === "") {
    return [];
  }
  return [value];
}

function findLikelyLabel(description, html) {
  const sources = [description, html.slice(0, 20000)];
  const patterns = [
    /(?:label|record label)\s*[:|-]\s*([A-Z][\w\s&.'-]{2,60})/i,
    /released\s+on\s+([A-Z][\w\s&.'-]{2,60})/i
  ];

  for (const source of sources) {
    for (const pattern of patterns) {
      const match = source.match(pattern);
      if (match?.[1]) {
        return cleanupValue(match[1]);
      }
    }
  }

  return "";
}

function cleanupTitle(title, sourceUrl) {
  return cleanupValue(title)
    .replace(/\s+\|\s+(Spotify|SoundCloud|YouTube|Bandcamp|Apple Music)$/i, "")
    .replace(/\s+-\s+(Spotify|SoundCloud|YouTube|Bandcamp|Apple Music)$/i, "")
    .replace(new RegExp(`\\s+\\|\\s+${escapeRegExp(new URL(sourceUrl).hostname)}`, "i"), "")
    .trim();
}

function cleanupValue(value) {
  return decodeHtmlEntities(String(value || ""))
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeDate(value) {
  const cleaned = cleanupValue(value);
  if (!cleaned) {
    return "";
  }

  const match = cleaned.match(/\d{4}-\d{2}-\d{2}|\d{4}-\d{2}|\d{4}/);
  return match?.[0] || cleaned;
}

function decodeHtmlEntities(value) {
  return String(value || "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function sortByNewest(a, b) {
  return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error("Invalid JSON payload"));
      }
    });
    req.on("error", reject);
  });
}
