// Resmî Gazete "Çeşitli İlânlar" bölümü.
// Adres (3 Aralık 2026'da doğrulandı): /ilanlar/eskiilanlar/YYYY/MM/YYYYMMDD-4.htm, windows-1254
// Sayfada her kurum için bir PDF bağlantısı var: <a href="20261204-4-12.pdf">Adalet Bakanlığından:</a>
// Personel ilanı olup olmadığı ancak PDF metninden anlaşılıyor.
import { detectLevels, extractScoreRules, guessDeadline, stripTags, trLower } from './util.mjs';

export const RG_BASE = 'https://www.resmigazete.gov.tr';

export function rgIndexUrl(day /* YYYY-MM-DD */) {
  const [y, m, d] = day.split('-');
  return `${RG_BASE}/ilanlar/eskiilanlar/${y}/${m}/${y}${m}${d}-4.htm`;
}

export function parseRgIndex(html, indexUrl) {
  const base = indexUrl.slice(0, indexUrl.lastIndexOf('/') + 1);
  const out = [];
  for (const m of html.matchAll(/<a[^>]+href="([^"]+\.pdf)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const file = m[1].trim();
    const org = stripTags(m[2]);
    if (!org) continue;
    out.push({ file: file.split('/').pop(), pdfUrl: file.startsWith('http') ? file : base + file, org: cleanOrg(org) });
  }
  return out;
}

/** "Adalet Bakanlığından" -> "Adalet Bakanlığı", "Anadolu Üniversitesi Rektörlüğünden" -> "Anadolu Üniversitesi Rektörlüğü" */
export function cleanOrg(s) {
  const t = s.replace(/:\s*$/, '').trim();
  if (/n(dan|den)$/i.test(t)) return t.slice(0, -4);
  if (/(dan|den|tan|ten)$/i.test(t)) return t.slice(0, -3);
  return t;
}

const PERSONNEL = /personel alı|personeli alı|alım ilanı|alımı ilanı|istihdam edilmek üzere|sözleşmeli (?:personel|bilişim|sanatçı)|sürekli işçi|geçici işçi|uzman yardımcısı|müfettiş yardımcısı|denetçi yardımcısı|memur alı|giriş sınavı ilanı|kpss/;
const EXCLUDE = /ihale ilanı|ihale edilecektir|satış ilanı|satılacaktır|kiraya verilecektir|kiralama ihalesi/;
// Akademik kadrolar (öğretim üyesi/görevlisi) KPSS değil ALES ile alınıyor; ilk sürümde dışarıda.
const ACADEMIC = /öğretim üyesi|öğretim elemanı|öğretim görevlisi alım|araştırma görevlisi alım|profesör|doçent/;

export function classifyRgText(text) {
  const l = trLower(text);
  if (EXCLUDE.test(l) && !PERSONNEL.test(l)) return null;
  if (!PERSONNEL.test(l)) return null;
  if (ACADEMIC.test(l) && !/kpss/.test(l)) return null;
  const tags = [];
  if (/kpss/.test(l)) tags.push('KPSS');
  if (/sözleşmeli/.test(l)) tags.push('Sözleşmeli');
  if (/sürekli işçi|geçici işçi/.test(l)) tags.push('İşçi');
  if (/uzman yardımcısı/.test(l)) tags.push('Uzman Yardımcısı');
  if (/müfettiş yardımcısı|denetçi yardımcısı/.test(l)) tags.push('Müfettiş / Denetçi');
  if (/bilişim/.test(l)) tags.push('Bilişim');
  return { tags, title: guessTitle(text) };
}

/** PDF'in ilk satırlarından büyük harfli ilan başlığını bulur. */
export function guessTitle(text) {
  const head = text.slice(0, 1500);
  const m = head.match(/([A-ZÇĞİÖŞÜ0-9 ,()/.'-]{12,140}(?:İLANI|İLANIDIR|DUYURUSU|ALINACAKTIR))/);
  if (m) return sentenceCase(m[1].trim());
  const l = trLower(head);
  if (/sözleşmeli/.test(l)) return 'Sözleşmeli personel alım ilanı';
  if (/sürekli işçi/.test(l)) return 'Sürekli işçi alım ilanı';
  if (/uzman yardımcısı/.test(l)) return 'Uzman yardımcısı alım ilanı';
  return 'Personel alım ilanı';
}

function sentenceCase(s) {
  const low = s.toLocaleLowerCase('tr-TR').replace(/\s+/g, ' ');
  return low.charAt(0).toLocaleUpperCase('tr-TR') + low.slice(1);
}

export function toFeedItem(entry, text, publishedAt) {
  const c = classifyRgText(text);
  if (!c) return null;
  const { levels, ptypes } = detectLevels(text);
  const hasKpss = /kpss/i.test(text);
  return {
    id: `rg:${entry.file.replace(/\.pdf$/i, '')}`,
    source: 'rg',
    kind: 'is',
    title: c.title,
    org: entry.org,
    url: entry.pdfUrl,
    publishedAt,
    deadline: guessDeadline(text, publishedAt),
    levels,
    tags: [...c.tags, ...ptypes.map((p) => `KPSS ${p}`)].filter((v, i, a) => a.indexOf(v) === i).slice(0, 5),
    // KPSS geçen ilanlarda her zaman yazılır (boş olabilir); uygulama alanın varlığına göre "puan şartı okundu" der.
    ...(hasKpss ? { scores: extractScoreRules(text) } : {}),
  };
}
