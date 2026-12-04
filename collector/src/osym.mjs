// ÖSYM duyuru listesi: https://www.osym.gov.tr/Duyurular/Index
// Yapı (3 Aralık 2026'da doğrulandı): <a class="duyuru-list-item" href="/slug" data-search-text="Başlık 03.12.2026 ..." title="Başlık">
import { decodeEntities, detectLevels, findDates, trLower } from './util.mjs';

export const OSYM_BASE = 'https://www.osym.gov.tr';
export const OSYM_LIST = `${OSYM_BASE}/Duyurular/Index`;

export function parseOsymList(html) {
  const out = [];
  const seen = new Set();
  for (const m of html.matchAll(/<a\s+class="duyuru-list-item"[^>]*>/g)) {
    const tag = m[0];
    const href = (tag.match(/href="([^"]+)"/) || [])[1]?.trim();
    const title = decodeEntities((tag.match(/title="([^"]*)"/) || [])[1] || '').replace(/\s+/g, ' ').trim();
    const search = decodeEntities((tag.match(/data-search-text="([^"]*)"/) || [])[1] || '');
    const date = findDates(search)[0]?.day;
    if (!href || !title || !date) continue;
    const key = `${title}|${date}`;
    if (seen.has(key)) continue; // ÖSYM bazı duyuruları iki kez listeliyor
    seen.add(key);
    out.push({ href, title, date, url: href.startsWith('http') ? href : OSYM_BASE + href });
  }
  return out;
}

// Kamu personeli ile ilgili sınavlar. YKS, ALES, YDS, TUS gibi sınavlar dışarıda.
const RELEVANT = /\b(e?kpss|dhbt|ags|meb-ags|kaymakamlık|adli yargı|idari yargı|sayıştay|icra|kamu personel)/i;

export function isRelevantOsym(title) {
  return RELEVANT.test(trLower(title)) || /KPSS|EKPSS|DHBT|AGS/.test(title);
}

export function tagsForOsym(title) {
  const l = trLower(title);
  const tags = [];
  if (/kpss/.test(l)) tags.push(/ekpss/.test(l) ? 'EKPSS' : 'KPSS');
  if (/başvuru|kılavuz/.test(l)) tags.push('Başvuru');
  if (/tercih|yerleştirme/.test(l)) tags.push('Tercih');
  if (/sonuç|sıralama/.test(l)) tags.push('Sonuç');
  if (/giriş belge/.test(l)) tags.push('Giriş belgesi');
  if (/soru kitapçı|cevap anahtar|cevap kâğıt|cevap kağıt/.test(l)) tags.push('Cevaplar');
  return tags;
}

export function levelsForOsym(title) {
  const l = trLower(title);
  if (/ortaöğretim/.test(l)) return ['ortaogretim'];
  if (/ön ?lisans/.test(l)) return ['onlisans'];
  if (/ags|dhbt|kaymakamlık|lisans|yargı|sayıştay|icra|öabt|eğitim bilimleri|a grubu/.test(l)) return ['lisans'];
  return detectLevels(title).levels;
}

export function toFeedItem(entry) {
  const slug = entry.href.replace(/^\//, '');
  return {
    id: `osym:${slug}`,
    source: 'osym',
    kind: 'sinav',
    title: entry.title,
    org: 'ÖSYM',
    url: entry.url,
    publishedAt: entry.date,
    levels: levelsForOsym(entry.title),
    tags: tagsForOsym(entry.title),
  };
}
