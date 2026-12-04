// Ortak yardımcılar: HTML varlık çözme, Türkçe küçük harf, tarih bulma.

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function decodeEntities(s) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&([a-z]+);/gi, (m, n) => NAMED[n.toLowerCase()] ?? m)
    .replace(/ /g, ' ');
}

export function stripTags(html) {
  return decodeEntities(html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

export const trLower = (s) => s.toLocaleLowerCase('tr-TR');

export function toDay(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
}

const MONTHS = ['ocak', 'şubat', 'mart', 'nisan', 'mayıs', 'haziran', 'temmuz', 'ağustos', 'eylül', 'ekim', 'kasım', 'aralık'];

/** Metindeki tarihleri konumlarıyla bulur: 18.12.2026, 18/12/2026, 18 Aralık 2026 */
export function findDates(text) {
  const out = [];
  const re = /\b(\d{1,2})[./](\d{1,2})[./](20\d{2})\b/g;
  let m;
  while ((m = re.exec(text))) {
    const [d, mo, y] = [+m[1], +m[2], +m[3]];
    if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12) out.push({ index: m.index, day: toDay(new Date(Date.UTC(y, mo - 1, d))) });
  }
  const re2 = new RegExp(`\\b(\\d{1,2})\\s+(${MONTHS.join('|')})\\s+(20\\d{2})`, 'gi');
  while ((m = re2.exec(text))) {
    const mo = MONTHS.indexOf(trLower(m[2]));
    if (mo >= 0) out.push({ index: m.index, day: toDay(new Date(Date.UTC(+m[3], mo, +m[1]))) });
  }
  return out.sort((a, b) => a.index - b.index);
}

/**
 * "Başvuru" kelimesinin yakınındaki en geç tarihi son başvuru tarihi sayar.
 * Yayın tarihinden önceki veya 120 günden uzak tarihler atlanır. Bulamazsa undefined.
 */
export function guessDeadline(text, publishedAt) {
  const lower = trLower(text);
  const dates = findDates(text);
  if (!dates.length) return undefined;
  const min = publishedAt;
  const maxD = new Date(publishedAt + 'T00:00:00Z');
  maxD.setUTCDate(maxD.getUTCDate() + 120);
  const max = toDay(maxD);
  let best;
  const anchors = [];
  const re = /son başvuru|başvuru(lar)?\s|başvuru süresi|başvuru tarih/g;
  let m;
  while ((m = re.exec(lower))) anchors.push(m.index);
  for (const a of anchors) {
    for (const d of dates) {
      if (Math.abs(d.index - a) > 260) continue;
      if (d.day < min || d.day > max) continue;
      if (!best || d.day > best) best = d.day;
    }
  }
  return best;
}

const PTYPE = { P3: 'lisans', P93: 'onlisans', P94: 'ortaogretim' };

/** Metinden öğrenim düzeylerini ve KPSS puan türlerini çıkarır. */
export function detectLevels(text) {
  const levels = new Set();
  const lower = trLower(text);
  if (/ortaöğretim|lise mezun|lise veya dengi/.test(lower)) levels.add('ortaogretim');
  if (/ön\s?lisans/.test(lower)) levels.add('onlisans');
  if (/(^|[^ö\w])\s*lisans/.test(lower.replace(/ön\s?lisans/g, ' '))) levels.add('lisans');
  const ptypes = new Set();
  for (const m of text.matchAll(/\bKPSS\s*[-(]?\s*(P\d{1,3})\b|\b(P3|P93|P94)\s+puan/g)) {
    const p = m[1] || m[2];
    ptypes.add(p);
    if (PTYPE[p]) levels.add(PTYPE[p]);
  }
  return { levels: [...levels], ptypes: [...ptypes] };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * İlan metninden KPSS puan şartlarını çıkarır: [{ type: 'P3', min: 70 }, { type: 'P93' }].
 * Puan türünün hemen ardından (ya da hemen önünden) gelen "en az 70", "70 ve üzeri",
 * "70 (yetmiş) ve üzeri", "70 puan ve üzeri" gibi ifadeler alt sınır sayılır.
 * Alt sınır bulunamayan türler min olmadan döner. Aynı tür birden çok kez geçerse en düşük alt sınır alınır
 * (ilanda farklı kadrolar için farklı sınırlar olabilir; en düşük sınır "başvurabilir mi" sorusu için doğru olandır).
 */
export function extractScoreRules(text) {
  const found = new Map(); // type -> min | null
  const re = /\bKPSS\s*[-–(]?\s*(?:\(?[AB]\)?\s*grubu\s*)?(P\d{1,3})\b|\b(P\d{1,3})\s*(?:puan|\))/g;
  const num = '(\\d{2}(?:[.,]\\d{1,5})?)';
  const after = [
    new RegExp(`^[^.;]{0,90}?en az\\s*${num}`, 'i'),
    new RegExp(`^[^.;]{0,90}?${num}\\s*(?:\\([^)]{1,40}\\)\\s*)?(?:puan\\s*)?(?:ve|veya)\\s*(?:üzeri|üstü|daha fazla)`, 'i'),
    new RegExp(`^[^.;]{0,60}?(?:asgari|taban puanı?|alt sınırı?)\\s*:?\\s*${num}`, 'i'),
  ];
  const before = new RegExp(`(?:en az|asgari)\\s*${num}\\s*(?:\\([^)]{1,40}\\)\\s*)?puan[^.;]{0,25}$`, 'i');
  let m;
  while ((m = re.exec(text))) {
    const type = (m[1] || m[2]).toUpperCase();
    let min = null;
    const tail = text.slice(m.index + m[0].length, m.index + m[0].length + 160);
    for (const r of after) {
      const x = tail.match(r);
      if (x) {
        min = parseFloat(x[1].replace(',', '.'));
        break;
      }
    }
    if (min === null) {
      const x = text.slice(Math.max(0, m.index - 80), m.index).match(before);
      if (x) min = parseFloat(x[1].replace(',', '.'));
    }
    if (min !== null && (min < 40 || min > 100)) min = null;
    const prev = found.get(type);
    if (prev === undefined) found.set(type, min);
    else if (min !== null && (prev === null || min < prev)) found.set(type, min);
  }
  return [...found].map(([type, min]) => (min === null ? { type } : { type, min }));
}
