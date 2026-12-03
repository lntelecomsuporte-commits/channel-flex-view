/** Public page collector. No login, proxy or challenge bypass. */
import { load } from "cheerio";

export const REVISTA_BASE_URL = "https://noar.revistaeletronica.com.br";
export const revistaCode = (value) => String(value ?? "").trim().toUpperCase();

export function parseRevistaChannels(html) {
  const $ = load(html);
  const channels = new Map();
  $("a[href]").each((_i, element) => {
    const a = $(element);
    let url;
    try { url = new URL(a.attr("href"), REVISTA_BASE_URL); } catch { return; }
    if (url.origin !== REVISTA_BASE_URL) return;
    const match = /^\/canal\/([a-z0-9_-]+)\/?$/i.exec(url.pathname);
    if (!match) return;
    const id = revistaCode(match[1]);
    const label = a.clone();
    label.find('[aria-hidden="true"]').remove();
    const name = label.text().replace(/\s+/g, " ").trim() || a.find("img").attr("alt") || id;
    if (!channels.has(id) || channels.get(id).name === id) channels.set(id, { id, name });
  });
  return [...channels.values()].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}

export function parseRevistaPrograms(html) {
  const $ = load(html);
  const programs = new Map();
  function visit(node) {
    if (Array.isArray(node)) { node.forEach(visit); return; }
    if (!node || typeof node !== "object") return;
    const types = [node["@type"]].flat();
    if (types.some((type) => /(?:^|\/)BroadcastEvent$/.test(String(type)))) {
      const title = String(node.name || node.workPerformed?.name || "").trim();
      const start = Date.parse(node.startDate);
      const end = Date.parse(node.endDate);
      if (title && Number.isFinite(start) && Number.isFinite(end) && end > start) {
        programs.set(new Date(start).toISOString(), {
          title, start_date: new Date(start).toISOString(), end_date: new Date(end).toISOString(),
          desc: typeof node.description === "string" ? node.description : null,
          rating: node.contentRating ? String(node.contentRating) : null,
        });
      }
    }
    Object.values(node).forEach(visit);
  }
  $('script[type="application/ld+json"]').each((_i, el) => {
    try { visit(JSON.parse($(el).html() || "")); } catch { /* Ignore unrelated malformed metadata. */ }
  });
  return [...programs.values()].sort((a, b) => a.start_date.localeCompare(b.start_date));
}

export async function fetchRevistaPage(path, fetcher = fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetcher(`${REVISTA_BASE_URL}${path}`, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; LNTV-EPG-Sync/1.0)", Accept: "text/html" },
      signal: controller.signal,
    });
    if (response.status === 403) throw new Error("Revista Eletrônica recusou a consulta automática (HTTP 403); solicite autorização à fonte.");
    if (!response.ok) throw new Error(`Revista Eletrônica HTTP ${response.status}`);
    return await response.text();
  } finally { clearTimeout(timer); }
}

/** Only registered IDs are collected; the full catalog remains available for search. */
export async function collectRevistaFeed({ cached = {}, selectedIds = [], force = false, fetchPage = fetchRevistaPage, log = console.log, now = Date.now() }) {
  let channels = Array.isArray(cached.channels) ? cached.channels : [];
  let blocked = false;
  try {
    const list = parseRevistaChannels(await fetchPage("/canais"));
    if (!list.length) throw new Error("Catálogo da Revista Eletrônica sem canais reconhecidos");
    channels = list;
  } catch (error) {
    log(error.message);
    if (/HTTP (403|429)\b/.test(error.message)) blocked = true;
  }
  const byChannel = { ...cached.byChannel };
  const updated = { ...cached.updated };
  const ids = [...new Set(selectedIds.map(revistaCode))].filter((id) => /^[A-Z0-9_-]+$/.test(id));
  log(`Revista: ${ids.length} canais cadastrados para sincronizar`);
  const deadline = Date.now() + 180_000;
  let cursor = 0;
  async function worker() {
    while (!blocked && cursor < ids.length && Date.now() < deadline) {
      const id = ids[cursor++];
      const hasFuture = byChannel[id]?.some((p) => Date.parse(p.end_date) > now);
      if (!force && hasFuture && now - Date.parse(updated[id]) < 150 * 60_000) continue;
      try {
        const programs = parseRevistaPrograms(await fetchPage(`/canal/${encodeURIComponent(id)}`));
        if (!programs.length) throw new Error(`Revista ${id}: sem BroadcastEvent válido`);
        byChannel[id] = programs;
        updated[id] = new Date(now).toISOString();
        log(`✓ revista ${id}: ${programs.length} programas`);
      } catch (error) { log(error.message); if (/HTTP (403|429)\b/.test(error.message)) blocked = true; }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  // Serial requests ensure a refusal stops the collection before another channel is requested.
  await worker();
  if (cursor < ids.length) log(`Revista: ${blocked ? "consulta interrompida pela fonte" : "limite de tempo atingido"}; ${ids.length - cursor} canais pendentes para o próximo sincronismo`);
  return { generated: new Date(now).toISOString(), channels, byChannel, updated };
}