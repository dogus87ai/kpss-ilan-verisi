import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import * as osym from '../src/osym.mjs';
import * as rg from '../src/resmigazete.mjs';
import { detectLevels, extractScoreRules, findDates, guessDeadline } from '../src/util.mjs';

const fx = (n) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');

test('ÖSYM listesi ayrıştırılır, çiftler atılır, ilgisizler süzülür', () => {
  const list = osym.parseOsymList(fx('osym-list.html'));
  assert.equal(list.length, 5);
  assert.equal(list[0].title, '2026-İcra Sınavı İçin Sınav Günü Açık Tutulacak İl/İlçe Nüfus Müdürlükleri');
  assert.equal(list[0].date, '2026-12-03');
  assert.equal(list[0].url, 'https://www.osym.gov.tr/3-aralik-2026-2026-icra-sinavi-icin-sinav-gunu-acik-tutulacak-ililce-nufus-mudurlukleri');
  const rel = list.filter((e) => osym.isRelevantOsym(e.title)).map((e) => e.title);
  assert.ok(!rel.some((t) => t.includes('TUS')));
  assert.ok(rel.some((t) => t.includes('Kaymakamlık')));
  const k = osym.toFeedItem(list.find((e) => e.title.includes('Kaymakamlık')));
  assert.deepEqual(k.tags, ['Başvuru']);
  assert.deepEqual(k.levels, ['lisans']);
  const ol = osym.toFeedItem(list.find((e) => e.title.includes('Ön Lisans')));
  assert.deepEqual(ol.levels, ['onlisans']);
  assert.ok(ol.tags.includes('KPSS') && ol.tags.includes('Sonuç'));
});

test('Resmî Gazete dizini ve kurum adı', () => {
  const url = rg.rgIndexUrl('2026-12-04');
  assert.equal(url, 'https://www.resmigazete.gov.tr/ilanlar/eskiilanlar/2026/12/20261204-4.htm');
  const e = rg.parseRgIndex(fx('rg-index.htm'), url);
  assert.equal(e.length, 4);
  assert.equal(e[1].pdfUrl, 'https://www.resmigazete.gov.tr/ilanlar/eskiilanlar/2026/12/20261204-4-12.pdf');
  assert.deepEqual(e.map((x) => x.org), [
    'Çevre, Şehircilik ve İklim Değişikliği Bakanlığı Milli Emlak Genel Müdürlüğü',
    'Adalet Bakanlığı',
    'Anadolu Üniversitesi Rektörlüğü',
    'Türkiye Cumhuriyet Merkez Bankası',
  ]);
});

const PERSONEL = 'ADALET BAKANLIĞI SÖZLEŞMELİ PERSONEL ALIM İLANI Bakanlığımız taşra teşkilatında istihdam edilmek üzere 2026 KPSS (B) grubu puan sırasına göre sözleşmeli personel alınacaktır. Ortaöğretim mezunları için KPSSP94, ön lisans mezunları için KPSSP93 puan türü esas alınır. Başvurular 08.12.2026 - 19.12.2026 tarihleri arasında e-Devlet üzerinden yapılacaktır.';
const IHALE = 'TAŞINMAZ SATIŞ İLANI Mülkiyeti Hazineye ait taşınmaz 2886 sayılı Kanun gereğince ihale ile satılacaktır. İhale 15.12.2026 tarihinde yapılacaktır.';
const AKADEMIK = 'ÖĞRETİM ÜYESİ ALIM İLANI Üniversitemize profesör ve doçent alınacaktır. Son başvuru tarihi 20.12.2026.';

test('Resmî Gazete PDF metni sınıflandırılır', () => {
  const entry = { file: '20261204-4-12.pdf', pdfUrl: 'https://x/20261204-4-12.pdf', org: 'Adalet Bakanlığı' };
  const item = rg.toFeedItem(entry, PERSONEL, '2026-12-04');
  assert.ok(item);
  assert.equal(item.id, 'rg:20261204-4-12');
  assert.equal(item.title, 'Adalet bakanlığı sözleşmeli personel alım ilanı');
  assert.equal(item.deadline, '2026-12-19');
  assert.deepEqual(item.levels.sort(), ['onlisans', 'ortaogretim']);
  assert.ok(item.tags.includes('KPSS') && item.tags.includes('Sözleşmeli'));
  assert.equal(rg.toFeedItem(entry, IHALE, '2026-12-04'), null);
  assert.equal(rg.toFeedItem(entry, AKADEMIK, '2026-12-04'), null);
});

test('tarih ve öğrenim yardımcıları', () => {
  assert.deepEqual(findDates('son gün 5 Ocak 2027 ve 03/01/2027').map((d) => d.day), ['2027-01-05', '2027-01-03']);
  assert.equal(guessDeadline('Son başvuru tarihi: 5 Ocak 2027 saat 23.59', '2026-12-10'), '2027-01-05');
  assert.equal(guessDeadline('Başvuru 01.01.2020 tarihinde', '2026-12-10'), undefined);
  assert.deepEqual(detectLevels('lisans mezunu olmak, KPSS P3 puanı').levels, ['lisans']);
  assert.deepEqual(detectLevels('önlisans mezunları').levels, ['onlisans']);
});

test('KPSS puan şartı ilan metninden okunur', () => {
  const ex = (s) => extractScoreRules(s);
  assert.deepEqual(ex('2024 yılı Kamu Personel Seçme Sınavı KPSS (B) grubu P3 puan türünden 70 ve üzeri puan almış olmak.'), [{ type: 'P3', min: 70 }]);
  assert.deepEqual(ex('KPSSP93 puan türünden en az 60 puan almış olmak, ortaöğretim mezunları için KPSSP94 puan türünden en az 55 puan'), [
    { type: 'P93', min: 60 },
    { type: 'P94', min: 55 },
  ]);
  assert.deepEqual(ex('Lisans mezunları için KPSS P3 puanının 75 (yetmiş beş) ve üzeri olması gerekmektedir.'), [{ type: 'P3', min: 75 }]);
  assert.deepEqual(ex('en az 65 puan almış olmak (KPSS-P3).'), [{ type: 'P3', min: 65 }]);
  assert.deepEqual(ex('Başvurularda KPSS P3 puanı esas alınacaktır. Başvuru 18.12.2026 tarihinde sona erer.'), [{ type: 'P3' }]);
  // Farklı kadrolarda farklı sınır: en düşüğü
  assert.deepEqual(ex('Mühendis için KPSS P3 puan türünden en az 80 puan. Tekniker için KPSS P3 puan türünden en az 70 puan.'), [{ type: 'P3', min: 70 }]);
  // 2026 gibi yıllar ve saçma değerler alt sınır sayılmaz
  assert.deepEqual(ex('KPSS P3 puanı 2026 yılı sınavından alınmış olmalıdır'), [{ type: 'P3' }]);
  assert.deepEqual(ex('Sürekli işçi alınacaktır.'), []);
});
