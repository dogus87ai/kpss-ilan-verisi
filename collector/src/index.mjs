// Günde birkaç kez çalışır (GitHub Actions), ../data/feed.json dosyasını günceller.
// Nazik davranır: tanıtıcı User-Agent, istekler arası bekleme, sadece son birkaç günün sayfaları.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { extractText, getDocumentProxy } from 'unpdf';

import * as osym from './osym.mjs';
import * as rg from './resmigazete.mjs';
import { guessDeadline, sleep, stripTags, toDay } from './util.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(here, '../../data/feed.json');
const UA = process.env.COLLECTOR_UA || 'Mozilla/5.0 (compatible; KPSSIlanTakip/1.0)';
const RG_DAYS = Number(process.env.RG_DAYS || 3);
const KEEP_DAYS = 60;
const DELAY_MS = 1200;

async function get(url, { binary = false, encoding = 'utf-8' } = {}) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: '*/*' } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  const buf = await res.arrayBuffer();
  if (binary) return new Uint8Array(buf);
  return new TextDecoder(encoding).decode(buf);
}

async function readExisting() {
  try {
    const json = JSON.parse(await readFile(OUT, 'utf8'));
    return Array.isArray(json.items) ? json.items : [];
  } catch {
    return [];
  }
}

async function collectOsym(known) {
  const html = await get(osym.OSYM_LIST);
  if (!html) return [];
  const entries = osym.parseOsymList(html).filter((e) => osym.isRelevantOsym(e.title));
  const items = [];
  for (const e of entries.slice(0, 80)) {
    const item = osym.toFeedItem(e);
    const prev = known.get(item.id);
    if (prev) {
      items.push(prev);
      continue;
    }
    // Başvuru duyurularında son tarihi duyuru sayfasından okumayı dene
    if (item.tags.includes('Başvuru') || item.tags.includes('Tercih')) {
      try {
        await sleep(DELAY_MS);
        const page = await get(item.url);
        if (page) item.deadline = guessDeadline(stripTags(page).slice(0, 20000), item.publishedAt);
      } catch (err) {
        console.warn('ÖSYM detay okunamadı', item.url, err.message);
      }
    }
    items.push(item);
  }
  return items;
}

async function pdfText(bytes) {
  const pdf = await getDocumentProxy(bytes);
  const { text } = await extractText(pdf, { mergePages: true });
  return text.replace(/\s+/g, ' ');
}

async function collectRg(known) {
  const items = [];
  const now = new Date();
  for (let i = 0; i < RG_DAYS; i++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i + 1)); // yarının sayısı gece yarısı çıkar
    const day = toDay(d);
    const url = rg.rgIndexUrl(day);
    let html;
    try {
      html = await get(url, { encoding: 'windows-1254' });
    } catch (err) {
      console.warn('Resmî Gazete okunamadı', url, err.message);
      continue;
    }
    if (!html) continue; // o gün ilan bölümü yok
    const entries = rg.parseRgIndex(html, url);
    console.log(`Resmî Gazete ${day}: ${entries.length} ilan`);
    for (const e of entries) {
      const id = `rg:${e.file.replace(/\.pdf$/i, '')}`;
      const prev = known.get(id);
      // Puan şartı alanı eklenmeden önce kaydedilmiş KPSS ilanlarını bir kez yeniden oku
      const needsScores = prev && prev.tags?.includes('KPSS') && !('scores' in prev);
      if (known.has(id) && !needsScores) {
        if (prev) items.push(prev);
        continue;
      }
      try {
        await sleep(DELAY_MS);
        const bytes = await get(e.pdfUrl, { binary: true });
        if (!bytes) continue;
        const item = rg.toFeedItem(e, await pdfText(bytes), day);
        if (item) items.push(item);
      } catch (err) {
        console.warn('PDF okunamadı', e.pdfUrl, err.message);
      }
    }
  }
  return items;
}

async function main() {
  const existing = await readExisting();
  const known = new Map(existing.map((i) => [i.id, i]));
  const results = await Promise.allSettled([collectOsym(known), collectRg(known)]);
  const fresh = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : (console.error(r.reason), [])));

  const merged = new Map(existing.map((i) => [i.id, i]));
  for (const it of fresh) merged.set(it.id, it);

  const cutoff = toDay(new Date(Date.now() - KEEP_DAYS * 86400000));
  const today = toDay(new Date());
  const items = [...merged.values()]
    .filter((i) => i.publishedAt >= cutoff || (i.deadline && i.deadline >= today))
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));

  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify({ updatedAt: new Date().toISOString(), items }, null, 1) + '\n');
  const added = fresh.filter((i) => !known.has(i.id)).length;
  console.log(`Toplam ${items.length} kayıt, ${added} yeni.`);
  if (results.some((r) => r.status === 'rejected') && items.length === 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
