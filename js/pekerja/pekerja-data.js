// UHDE - pekerja/pekerja-data.js
// "Pekerja di dapur" (Web Worker). Semua kerja berat berlaku di sini supaya skrin tidak membeku:
// membaca fail, meneka jenis kolum, menyulit dan menyimpan data dalam IndexedDB.
//
// Peraturan keselamatan dalam fail ini:
//  - Tiada console.log data. Mesej ralat hanya menyebut nombor baris dan nama kolum, bukan isi sel.
//  - Kata laluan tidak disimpan. Hanya "garam" rawak dan nilai semakan yang disulitkan disimpan.
//  - Satu-satunya sambungan rangkaian ialah ke URL yang pengguna taip sendiri.
'use strict';

importScripts('../../lib/papaparse.min.js?v=1.1');

const VERSI_DATA = 1;
const ITERASI_PBKDF2 = 600000;
const SAIZ_MAKS = 300 * 1024 * 1024;
const BIL_PREVIEW = 20;
const HAD_UNIK = 10000;

// ---------------- Keadaan dalam memori pekerja ----------------
let kunci = null;    // kunci penyulitan (CryptoKey), hilang apabila dikunci atau halaman ditutup
let mentah = null;   // { matriks, sumber, workbook, sheets, sheetAktif, amaranBaca, dariJson }
let semasa = null;   // set data aktif: { kolum, jenis, rows, profil, sumber, barisHeader, amaranUmum, bilBarisKosongDiabai, meta }

// ======================= PENGENDALI MESEJ =======================

self.onmessage = async (e) => {
  const { id, jenis, data } = e.data || {};
  const lapor = pelapor(id);
  try {
    const f = ARAHAN[jenis];
    if (!f) throw ralatPengguna('ARAHAN_TIDAK_DIKENALI', 'Arahan tidak dikenali.');
    const hasil = await f(data || {}, lapor);
    self.postMessage({ id, ok: true, hasil });
  } catch (err) {
    self.postMessage({ id, ok: false, ralat: ralatSelamat(err) });
  }
};

const ARAHAN = {
  statusKunci: async () => ({ adaKataLaluan: !!(await dbDapat('tetapan', 'kunci')) }),
  sediaKunci,
  bukaKunci,
  kunci: async () => { kunci = null; mentah = null; semasa = null; perbandingan = null; cacheSetBanding.clear(); cacheCalon.clear(); return true; },
  padamSemua,

  bacaFail,
  bacaUrl,
  tukarSheet,
  tukarHeader,
  tukarJenis,
  buangSementara: async () => { mentah = null; if (semasa && !semasa.meta) semasa = null; return true; },

  simpanSetData,
  senaraiSetData,
  bukaSetData,
  padamSetData,

  // Fasa 3: Data Explorer
  explorerHalaman,
  explorerRekod,
  ringkasanAktif: async () => {
    perluSetAktif();
    return { meta: semasa.meta, ringkasan: ringkasan() };
  },
  // Fasa 4: Smart Filter
  nilaiUnik,
  kiraTapisan,
  gunaTapisan,
  buangTapisan: async () => { perluSetAktif(); semasa.tapisan = null; return true; },
  tapisanAktif: async () => { perluSetAktif(); return semasa.tapisan ? { def: semasa.tapisan.def, ringkasan: semasa.tapisan.ringkasan, jumlah: semasa.tapisan.indeks.length, jumlahAsal: semasa.rows.length } : null; },
  senaraiTapisan,
  simpanTapisan,
  padamTapisan,
  // Fasa 5: Data Cleaning
  imbasCleaning,
  previewCleaning,
  lulusCleaning,
  batalCleaning,
  setAktif: async () => {
    perluKunci();
    if (!semasa || !semasa.meta) return null;
    return { meta: semasa.meta, kolum: semasa.kolum, jenis: semasa.jenis };
  },
};

function pelapor(id) {
  let akhir = 0, peratusAkhir = -1;
  return (peratus, mesej) => {
    const kini = Date.now();
    const p = Math.round(peratus);
    if (mesej || (p !== peratusAkhir && kini - akhir > 120)) {
      akhir = kini;
      peratusAkhir = p;
      self.postMessage({ id, kemajuan: { peratus: p, mesej } });
    }
  };
}

function ralatPengguna(kod, mesej) {
  const e = new Error(mesej);
  e.kod = kod;
  e.pengguna = true;
  return e;
}

/** Tukar sebarang ralat kepada mesej yang mudah difahami, tanpa mendedahkan isi data. */
function ralatSelamat(err) {
  if (err && err.pengguna) return { kod: err.kod, mesej: err.message };
  const m = String(err && err.message || '');
  if (err && err.name === 'QuotaExceededError') {
    return { kod: 'STORAN_PENUH', mesej: 'Ruang storan browser tidak mencukupi. Padam set data lama di Dashboard, atau kosongkan ruang cakera komputer.' };
  }
  if (/password|encrypt/i.test(m)) {
    return { kod: 'FAIL_BERKATA_LALUAN', mesej: 'Fail Excel ini dilindungi kata laluan. Buka dalam Excel, buang kata laluan, simpan semula, dan cuba lagi.' };
  }
  if (/Unsupported|Corrupt|zip|CFB|header signature/i.test(m)) {
    return { kod: 'FAIL_ROSAK', mesej: 'Fail ini tidak dapat dibaca. Mungkin fail rosak atau bukan format yang disokong. Cuba buka dalam Excel dan simpan semula sebagai .xlsx atau .csv.' };
  }
  return { kod: 'RALAT_DALAMAN', mesej: 'Berlaku ralat yang tidak dijangka semasa memproses. Cuba sekali lagi. Jika berulang, catat langkah yang anda buat dan laporkan.' };
}

function perluKunci() {
  if (!kunci) throw ralatPengguna('DIKUNCI', 'UHDE dikunci. Sila muat semula halaman dan masukkan kata laluan.');
}

// ======================= INDEXEDDB =======================

let dbJanji = null;

function bukaDB() {
  if (dbJanji) return dbJanji;
  dbJanji = new Promise((selesai, gagal) => {
    const req = indexedDB.open('uhde', 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('tetapan')) db.createObjectStore('tetapan', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('isi')) db.createObjectStore('isi', { keyPath: 'id' });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); dbJanji = null; };
      selesai(db);
    };
    req.onerror = () => { dbJanji = null; gagal(ralatPengguna('DB_GAGAL', 'Storan browser (IndexedDB) tidak dapat dibuka. Jika anda menggunakan mod Incognito/InPrivate, cuba tetingkap biasa.')); };
    req.onblocked = () => { dbJanji = null; gagal(ralatPengguna('DB_DISEKAT', 'Storan sedang digunakan oleh tab UHDE lain. Tutup tab lain dan cuba lagi.')); };
  });
  return dbJanji;
}

function permintaan(req) {
  return new Promise((selesai, gagal) => {
    req.onsuccess = () => selesai(req.result);
    req.onerror = () => gagal(req.error);
  });
}

async function dbDapat(stor, kunciRekod) {
  const db = await bukaDB();
  return permintaan(db.transaction(stor, 'readonly').objectStore(stor).get(kunciRekod));
}
async function dbSemua(stor) {
  const db = await bukaDB();
  return permintaan(db.transaction(stor, 'readonly').objectStore(stor).getAll());
}
async function dbSimpan(stor, nilai) {
  const db = await bukaDB();
  const tx = db.transaction(stor, 'readwrite');
  tx.objectStore(stor).put(nilai);
  return selesaiTx(tx);
}
function selesaiTx(tx) {
  return new Promise((selesai, gagal) => {
    tx.oncomplete = () => selesai(true);
    tx.onerror = () => gagal(tx.error);
    tx.onabort = () => gagal(tx.error || new Error('Transaksi dibatalkan'));
  });
}

// ======================= PENYULITAN =======================

const pengekod = new TextEncoder();
const penyahkod = new TextDecoder();

async function janaKunci(kataLaluan, garam, iterasi) {
  const bahan = await crypto.subtle.importKey('raw', pengekod.encode(kataLaluan), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: garam, iterations: iterasi, hash: 'SHA-256' },
    bahan, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

async function sulit(bait, k = kunci) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, bait);
  return { iv, data };
}

async function nyahsulit({ iv, data }, k = kunci) {
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, k, data));
}

const sulitJson = (obj) => sulit(pengekod.encode(JSON.stringify(obj)));
const nyahsulitJson = async (rekod) => JSON.parse(penyahkod.decode(await nyahsulit(rekod)));

async function sediaKunci({ kataLaluan }) {
  if (await dbDapat('tetapan', 'kunci')) throw ralatPengguna('SUDAH_ADA', 'Kata laluan sudah ditetapkan. Sila muat semula halaman.');
  if (!kataLaluan || kataLaluan.length < 8) throw ralatPengguna('KL_PENDEK', 'Kata laluan mesti sekurang-kurangnya 8 aksara.');
  const garam = crypto.getRandomValues(new Uint8Array(16));
  const k = await janaKunci(kataLaluan, garam, ITERASI_PBKDF2);
  const semak = await sulit(pengekod.encode('UHDE-OK'), k);
  await dbSimpan('tetapan', { id: 'kunci', garam, iterasi: ITERASI_PBKDF2, semak, versi: VERSI_DATA, dicipta: new Date().toISOString() });
  kunci = k;
  return true;
}

// Fasa 10: had cubaan kata laluan. Selepas 5 kali salah berturut-turut, pengguna perlu menunggu
// (30 saat, kemudian berganda setiap kali salah lagi, maksimum 15 minit). Rekod ini hanya mengandungi
// bilangan cubaan dan masa, tiada maklumat peribadi.
const CUBAAN_BEBAS = 5;
function tempohTunggu(gagal) {
  if (gagal < CUBAAN_BEBAS) return 0;
  return Math.min(30000 * 2 ** (gagal - CUBAAN_BEBAS), 15 * 60 * 1000);
}
function teksTempoh(ms) {
  const saat = Math.ceil(ms / 1000);
  return saat >= 60 ? `${Math.ceil(saat / 60)} minit` : `${saat} saat`;
}

async function bukaKunci({ kataLaluan }) {
  const rekod = await dbDapat('tetapan', 'kunci');
  if (!rekod) throw ralatPengguna('TIADA_KL', 'Kata laluan belum ditetapkan. Sila muat semula halaman.');
  const cubaan = (await dbDapat('tetapan', 'cubaan')) || { id: 'cubaan', gagal: 0, sehingga: 0 };
  const baki = cubaan.sehingga - Date.now();
  if (baki > 0) throw ralatPengguna('KL_TUNGGU', `Terlalu banyak cubaan salah. Sila tunggu ${teksTempoh(baki)} sebelum mencuba lagi.`);
  const k = await janaKunci(kataLaluan || '', rekod.garam, rekod.iterasi);
  try {
    const hasil = penyahkod.decode(await nyahsulit(rekod.semak, k));
    if (hasil !== 'UHDE-OK') throw new Error();
  } catch {
    cubaan.gagal++;
    const tunggu = tempohTunggu(cubaan.gagal);
    cubaan.sehingga = tunggu ? Date.now() + tunggu : 0;
    await dbSimpan('tetapan', cubaan);
    throw ralatPengguna('KL_SALAH', tunggu
      ? `Kata laluan salah (${cubaan.gagal} kali berturut-turut). Sila tunggu ${teksTempoh(tunggu)} sebelum mencuba lagi.`
      : `Kata laluan salah. Sila cuba lagi. (Baki cubaan sebelum perlu menunggu: ${CUBAAN_BEBAS - cubaan.gagal})`);
  }
  if (cubaan.gagal) {
    const db = await bukaDB();
    const tx = db.transaction('tetapan', 'readwrite'); tx.objectStore('tetapan').delete('cubaan'); await selesaiTx(tx);
  }
  kunci = k;
  return true;
}

async function padamSemua() {
  if (dbJanji) {
    try { (await dbJanji).close(); } catch { /* abaikan */ }
    dbJanji = null;
  }
  kunci = null; mentah = null; semasa = null; perbandingan = null; cacheSetBanding.clear(); cacheCalon.clear();
  await new Promise((selesai, gagal) => {
    const req = indexedDB.deleteDatabase('uhde');
    req.onsuccess = () => selesai();
    req.onerror = () => gagal(ralatPengguna('PADAM_GAGAL', 'Data tidak dapat dipadam. Tutup semua tab UHDE lain dan cuba lagi.'));
    req.onblocked = () => gagal(ralatPengguna('PADAM_DISEKAT', 'Data tidak dapat dipadam kerana tab UHDE lain masih terbuka. Tutup tab lain dan cuba lagi.'));
  });
  return true;
}

// ======================= MEMBACA DATA =======================

async function bacaFail({ fail, barisHeader }, lapor) {
  perluKunci();
  if (!fail) throw ralatPengguna('TIADA_FAIL', 'Tiada fail dipilih.');
  if (fail.size > SAIZ_MAKS) throw ralatPengguna('TERLALU_BESAR', 'Fail terlalu besar untuk dibaca dalam browser.');
  lapor(2, 'Membaca fail dari komputer...');
  const buf = await fail.arrayBuffer();
  const sambungan = (fail.name.split('.').pop() || '').toLowerCase();
  const format = (sambungan === 'xlsx' || sambungan === 'xls') ? 'excel' : sambungan === 'json' ? 'json' : 'csv';
  const sumber = { jenis: format === 'excel' ? 'Excel' : format === 'json' ? 'JSON' : 'CSV', nama: fail.name, saiz: fail.size, dari: 'fail' };
  return prosesBuffer(buf, format, sumber, barisHeader, lapor);
}

async function bacaUrl({ url, barisHeader }, lapor) {
  perluKunci();
  const { url: urlSebenar, google } = tukarUrlGoogle(url);
  lapor(1, google ? 'Menghubungi Google Sheets...' : 'Menghubungi alamat URL...');
  let res;
  try {
    res = await fetch(urlSebenar, { credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', redirect: 'follow' });
  } catch {
    throw ralatPengguna('URL_DISEKAT',
      'Data dari alamat ini tidak dapat dibaca. Sebab biasa: (1) tiada sambungan internet, ' +
      '(2) laman itu tidak membenarkan browser membaca datanya secara terus, atau ' +
      (google ? '(3) Google Sheet itu tidak dikongsi secara "Anyone with the link" atau "Publish to web". ' : '(3) alamat itu memerlukan log masuk. ') +
      'UHDE tidak akan cuba memintas sekatan akses. Cara lain: muat turun fail itu dan import dari komputer.');
  }
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw ralatPengguna('AKSES_DITOLAK', `Akses ditolak (kod ${res.status}). Sumber ini peribadi atau memerlukan log masuk. UHDE tidak akan cuba memintas sekatan akses.`);
    if (res.status === 404) throw ralatPengguna('TIDAK_DIJUMPAI', 'Alamat tidak dijumpai (kod 404). Semak semula URL.');
    throw ralatPengguna('PELAYAN_RALAT', `Pelayan memulangkan ralat (kod ${res.status}). Cuba lagi kemudian.`);
  }
  const jenisKandungan = (res.headers.get('content-type') || '').toLowerCase();
  const panjang = Number(res.headers.get('content-length')) || 0;
  if (panjang > SAIZ_MAKS) throw ralatPengguna('TERLALU_BESAR', 'Data di alamat ini terlalu besar untuk dibaca dalam browser.');

  // Baca sedikit demi sedikit supaya bar kemajuan bergerak
  const bahagian = [];
  let diterima = 0;
  if (res.body && res.body.getReader) {
    const pembaca = res.body.getReader();
    for (;;) {
      const { done, value } = await pembaca.read();
      if (done) break;
      bahagian.push(value);
      diterima += value.length;
      if (diterima > SAIZ_MAKS) { pembaca.cancel(); throw ralatPengguna('TERLALU_BESAR', 'Data di alamat ini terlalu besar untuk dibaca dalam browser.'); }
      lapor(panjang ? Math.min(40, diterima / panjang * 40) : 10, `Memuat turun... ${(diterima / 1024 / 1024).toFixed(1)} MB`);
    }
  } else {
    const b = new Uint8Array(await res.arrayBuffer());
    bahagian.push(b);
    diterima = b.length;
  }
  const bait = new Uint8Array(diterima);
  let pos = 0;
  for (const b of bahagian) { bait.set(b, pos); pos += b.length; }

  const awal = penyahkod.decode(bait.subarray(0, 512)).trimStart().toLowerCase();
  if (jenisKandungan.includes('text/html') || awal.startsWith('<!doctype html') || awal.startsWith('<html')) {
    throw ralatPengguna('BUKAN_DATA', google
      ? 'Google memulangkan laman web, bukan data. Pastikan sheet dikongsi sebagai "Anyone with the link" (Viewer) atau "Publish to web". UHDE tidak akan cuba membuka sheet peribadi.'
      : 'Alamat ini memulangkan laman web, bukan fail data. Gunakan pautan terus ke fail CSV atau JSON.');
  }
  const laluan = new URL(urlSebenar).pathname.toLowerCase();
  let format = 'csv';
  if (jenisKandungan.includes('json') || laluan.endsWith('.json') || awal.startsWith('[') || awal.startsWith('{')) format = 'json';
  else if (jenisKandungan.includes('spreadsheetml') || laluan.endsWith('.xlsx') || laluan.endsWith('.xls')) format = 'excel';
  // Fasa 10: kenal pasti fail Excel dari kandungannya (alamat tanpa sambungan .xlsx)
  if ((bait[0] === 0x50 && bait[1] === 0x4B && bait[2] === 0x03 && bait[3] === 0x04) || (bait[0] === 0xD0 && bait[1] === 0xCF && bait[2] === 0x11 && bait[3] === 0xE0)) format = 'excel';

  const sumber = {
    jenis: google ? 'Google Sheets' : `URL (${format.toUpperCase()})`,
    nama: new URL(urlSebenar).hostname,
    saiz: diterima,
    dari: 'url',
  };
  return prosesBuffer(bait.buffer, format, sumber, barisHeader, lapor);
}

/** Tukar pautan Google Sheets biasa kepada pautan eksport CSV. Pautan lain tidak diubah. */
function tukarUrlGoogle(url) {
  let u;
  try { u = new URL(url); } catch { throw ralatPengguna('URL_TIDAK_SAH', 'Alamat URL tidak sah.'); }
  if (u.protocol !== 'https:') throw ralatPengguna('URL_TIDAK_SELAMAT', 'Hanya alamat https:// dibenarkan.');
  if (u.hostname === 'docs.google.com' && u.pathname.startsWith('/spreadsheets/')) {
    const gid = u.searchParams.get('gid') || (u.hash.match(/gid=(\d+)/) || [])[1];
    const terbit = u.pathname.match(/^\/spreadsheets\/d\/e\/([^/]+)/);
    if (terbit) {
      const keluar = new URL(`https://docs.google.com/spreadsheets/d/e/${terbit[1]}/pub`);
      keluar.searchParams.set('output', 'csv');
      if (gid) keluar.searchParams.set('gid', gid);
      return { url: keluar.href, google: true };
    }
    const m = u.pathname.match(/^\/spreadsheets\/d\/([^/]+)/);
    if (m) {
      const keluar = new URL(`https://docs.google.com/spreadsheets/d/${m[1]}/export`);
      keluar.searchParams.set('format', 'csv');
      if (gid) keluar.searchParams.set('gid', gid);
      return { url: keluar.href, google: true };
    }
  }
  return { url: u.href, google: false };
}

async function prosesBuffer(buf, format, sumber, barisHeader, lapor) {
  const amaranBaca = [];
  let matriks, workbook = null, sheets = null, sheetAktif = null, dariJson = false;

  semakKandunganFail(new Uint8Array(buf), format); // Fasa 10: tolak fail binari / tersalah jenis
  if (format === 'excel') {
    muatXlsx();
    lapor(10, 'Membuka buku kerja Excel... (fail besar mungkin mengambil masa)');
    workbook = self.XLSX.read(new Uint8Array(buf), { type: 'array', dense: true, cellNF: true, cellText: true, cellDates: false });
    sheets = workbook.SheetNames.slice();
    if (!sheets.length) throw ralatPengguna('TIADA_SHEET', 'Fail Excel ini tiada sheet.');
    sheetAktif = sheets[0];
    matriks = matriksDariSheet(workbook.Sheets[sheetAktif], lapor);
  } else {
    const { teks, pengekodan } = nyahkodTeks(buf);
    if (pengekodan !== 'UTF-8') amaranBaca.push({ tahap: 'info', mesej: `Fail dibaca menggunakan pengekodan ${pengekodan}. Jika huruf kelihatan pelik, simpan semula fail sebagai "CSV UTF-8".` });
    if (format === 'json') {
      lapor(20, 'Membaca JSON...');
      matriks = matriksDariJson(teks, amaranBaca);
      dariJson = true;
    } else {
      const hasil = await matriksDariCsv(teks, lapor);
      matriks = hasil.matriks;
      sumber.pemisah = hasil.pemisah;
      if (hasil.bilRalat) amaranBaca.push({ tahap: 'kuning', mesej: `${hasil.bilRalat} masalah format CSV ditemui (contohnya tanda petik yang tidak ditutup). Semak rekod yang berkaitan dalam preview.` });
    }
  }
  mentah = { matriks, sumber, workbook, sheets, sheetAktif, amaranBaca, dariJson };
  return binaSetData(dariJson ? 1 : barisHeader, lapor);
}

// Fasa 10: kesan fail yang bukan data (contoh gambar, program, atau fail rosak) sebelum dibaca.
function nampakBinari(b) {
  if ((b[0] === 0xFF && b[1] === 0xFE) || (b[0] === 0xFE && b[1] === 0xFF)) return false; // teks UTF-16
  const n = Math.min(b.length, 65536);
  if (!n) return false;
  let kawalan = 0;
  for (let i = 0; i < n; i++) {
    const c = b[i];
    if (c === 0) return true;
    if (c < 32 && c !== 9 && c !== 10 && c !== 13 && c !== 12) kawalan++;
  }
  return kawalan / n > 0.01;
}

function semakKandunganFail(b, format) {
  const zip = b[0] === 0x50 && b[1] === 0x4B && b[2] === 0x03 && b[3] === 0x04;
  const ole = b[0] === 0xD0 && b[1] === 0xCF && b[2] === 0x11 && b[3] === 0xE0;
  if (format === 'excel') {
    if (zip || ole) return;
    // Sesetengah sistem mengeksport "xls" yang sebenarnya teks (HTML/CSV). Itu dibenarkan; yang binari bukan Excel ditolak.
    if (nampakBinari(b)) throw ralatPengguna('BUKAN_EXCEL', 'Fail ini bukan fail Excel yang sah walaupun namanya berakhir .xlsx/.xls. Mungkin fail rosak atau jenis lain yang ditukar nama. Buka dalam Excel dan simpan semula sebagai .xlsx.');
    return;
  }
  if (zip || ole) throw ralatPengguna('SEBENARNYA_EXCEL', 'Fail ini kelihatan seperti fail Excel tetapi namanya berakhir .' + (format === 'json' ? 'json' : 'csv') + '. Tukar nama fail kepada .xlsx (atau .xls) dan import semula.');
  if (nampakBinari(b)) throw ralatPengguna('BUKAN_TEKS', 'Fail ini bukan fail teks (CSV/JSON). Mungkin fail rosak, gambar, atau program yang ditukar nama. Pastikan anda memilih fail data yang betul.');
}

function muatXlsx() {
  if (self.XLSX) return;
  try {
    importScripts('../../lib/xlsx.full.min.js?v=1.1');
  } catch {
    throw ralatPengguna('TIADA_LIB_EXCEL', 'Library Excel (lib/xlsx.full.min.js) tidak dijumpai. Pastikan semua fail UHDE dimuat naik, termasuk folder lib.');
  }
}

function nyahkodTeks(buf) {
  const b = new Uint8Array(buf);
  if (b[0] === 0xFF && b[1] === 0xFE) return { teks: new TextDecoder('utf-16le').decode(b.subarray(2)), pengekodan: 'UTF-16' };
  if (b[0] === 0xFE && b[1] === 0xFF) return { teks: new TextDecoder('utf-16be').decode(b.subarray(2)), pengekodan: 'UTF-16' };
  const mula = (b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF) ? 3 : 0;
  try {
    return { teks: new TextDecoder('utf-8', { fatal: true }).decode(b.subarray(mula)), pengekodan: 'UTF-8' };
  } catch {
    return { teks: new TextDecoder('windows-1252').decode(b), pengekodan: 'Windows-1252' };
  }
}

function matriksDariCsv(teks, lapor) {
  return new Promise((selesai, gagal) => {
    let pemisah;
    // Excel kadang-kadang menulis "sep=;" pada baris pertama
    // Fasa 10: seragamkan jenis baris baharu (Windows \r\n, Mac lama \r, Linux \n). Fail yang bercampur
    // (contohnya dua fail dicantum) sebelum ini boleh menyebabkan dua baris tergabung menjadi satu.
    if (teks.includes('\r')) teks = teks.replace(/\r\n?/g, '\n');
    const sep = teks.match(/^sep=(.)\n/);
    if (sep) { pemisah = sep[1]; teks = teks.slice(sep[0].length); }
    const matriks = [];
    let bilRalat = 0, pemisahDikesan = pemisah;
    const jumlah = teks.length || 1;
    Papa.parse(teks, {
      header: false,
      delimiter: pemisah || '',
      skipEmptyLines: false,
      chunkSize: 1024 * 1024,
      chunk: (res) => {
        const d = res.data;
        for (let i = 0; i < d.length; i++) matriks.push(d[i]);
        bilRalat += (res.errors || []).filter(x => x.type === 'Quotes').length;
        if (!pemisahDikesan && res.meta) pemisahDikesan = res.meta.delimiter;
        lapor(10 + (res.meta.cursor / jumlah) * 60, 'Membaca baris CSV...');
      },
      complete: () => {
        const nama = { ',': 'koma', ';': 'titik koma', '\t': 'tab', '|': 'garis tegak' }[pemisahDikesan] || pemisahDikesan;
        selesai({ matriks, pemisah: nama, bilRalat });
      },
      error: () => gagal(ralatPengguna('CSV_GAGAL', 'Fail CSV tidak dapat dibaca.')),
    });
  });
}

function matriksDariSheet(ws, lapor) {
  const X = self.XLSX;
  if (!ws || !ws['!ref']) return [];
  const julat = X.utils.decode_range(ws['!ref']);
  const padat = ws['!data'];
  const matriks = [];
  const jumlah = julat.e.r - julat.s.r + 1;
  for (let r = julat.s.r; r <= julat.e.r; r++) {
    const baris = [];
    const sumberBaris = padat ? padat[r] : null;
    for (let c = julat.s.c; c <= julat.e.c; c++) {
      const sel = padat ? (sumberBaris ? sumberBaris[c] : undefined) : ws[X.utils.encode_cell({ r, c })];
      baris.push(teksSel(sel));
    }
    matriks.push(baris);
    if ((r & 2047) === 0) lapor(20 + ((r - julat.s.r) / jumlah) * 50, 'Membaca baris Excel...');
  }
  return matriks;
}

/** Tukar satu sel Excel kepada teks, tanpa kehilangan sifar di hadapan atau digit IC. */
function teksSel(sel) {
  if (!sel) return '';
  const X = self.XLSX;
  if (sel.t === 'n') {
    const z = sel.z;
    if (z && typeof z === 'string') {
      if (X.SSF.is_date(z)) return isoDariSiri(sel.v);
      if (/^0+$/.test(z) || z.includes('%')) return sel.w != null ? String(sel.w) : String(sel.v);
    }
    // Nilai sebenar, bukan paparan (paparan Excel mungkin dibundarkan atau dalam format saintifik)
    return String(sel.v);
  }
  if (sel.t === 'd') return sel.v instanceof Date ? sel.v.toISOString().slice(0, 10) : String(sel.v);
  if (sel.t === 'b') return sel.v ? 'TRUE' : 'FALSE';
  if (sel.t === 'e') return '';
  if (sel.v != null) return String(sel.v);
  if (sel.w != null) return String(sel.w);
  return '';
}

function isoDariSiri(v) {
  const d = self.XLSX.SSF.parse_date_code(v);
  if (!d) return String(v);
  const p = (n) => String(n).padStart(2, '0');
  let s = `${d.y}-${p(d.m)}-${p(d.d)}`;
  if (d.H || d.M || d.S) s += ` ${p(d.H)}:${p(d.M)}` + (d.S ? `:${p(Math.floor(d.S))}` : '');
  return s;
}

function matriksDariJson(teks, amaranBaca) {
  let obj;
  try { obj = JSON.parse(teks); } catch { throw ralatPengguna('JSON_ROSAK', 'Fail JSON tidak sah (format rosak). Semak fail dengan aplikasi yang menghasilkannya.'); }
  const senarai = cariSenarai(obj);
  if (!senarai.length) throw ralatPengguna('JSON_KOSONG', 'Tiada rekod ditemui dalam JSON.');

  // Senarai baris (array dalam array): baris pertama dianggap nama kolum
  if (senarai.every(x => Array.isArray(x))) return senarai.map(b => b.map(nilaiKeTeks));

  const indeks = new Map();
  const rekodRata = senarai.map(r => {
    const rata = Object.create(null); // Fasa 10: medan bernama "__proto__" tidak hilang
    ratakan(r, '', rata, 0);
    for (const k of Object.keys(rata)) if (!indeks.has(k)) indeks.set(k, indeks.size);
    return rata;
  });
  const kunciKolum = [...indeks.keys()];
  if (kunciKolum.some(k => k.includes('.'))) amaranBaca.push({ tahap: 'info', mesej: 'JSON bersarang telah diratakan. Nama kolum seperti "alamat.daerah" bermaksud medan "daerah" di dalam "alamat".' });
  const matriks = [kunciKolum];
  for (const r of rekodRata) matriks.push(kunciKolum.map(k => (k in r ? r[k] : '')));
  return matriks;
}

function cariSenarai(obj) {
  if (Array.isArray(obj)) return obj;
  if (obj && typeof obj === 'object') {
    for (const v of Object.values(obj)) if (Array.isArray(v) && v.length && typeof v[0] === 'object') return v;
    for (const v of Object.values(obj)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        for (const w of Object.values(v)) if (Array.isArray(w) && w.length && typeof w[0] === 'object') return w;
      }
    }
    return [obj];
  }
  return [];
}

function ratakan(nilai, awalan, keluar, kedalaman) {
  if (nilai && typeof nilai === 'object' && !Array.isArray(nilai) && kedalaman < 4) {
    const kunciKunci = Object.keys(nilai);
    if (!kunciKunci.length && awalan) keluar[awalan] = '';
    for (const k of kunciKunci) ratakan(nilai[k], awalan ? `${awalan}.${k}` : k, keluar, kedalaman + 1);
  } else {
    keluar[awalan || 'nilai'] = nilaiKeTeks(nilai);
  }
}

function nilaiKeTeks(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  return JSON.stringify(v);
}

// ======================= MEMBINA SET DATA =======================

function binaSetData(barisHeader, lapor) {
  if (!mentah) throw ralatPengguna('TIADA_DATA', 'Tiada data untuk diproses. Sila import semula.');
  const { matriks } = mentah;
  const h = Math.max(1, Math.min(50, parseInt(barisHeader, 10) || 1));
  if (!matriks.length) throw ralatPengguna('FAIL_KOSONG', 'Fail ini tiada data.');
  if (h > matriks.length) throw ralatPengguna('HEADER_LUAR', `Baris tajuk ${h} melebihi jumlah baris dalam fail (${matriks.length}).`);

  const amaranUmum = [...mentah.amaranBaca];
  const kepala = matriks[h - 1] || [];
  const rows = [];
  let bilBarisKosongDiabai = 0;
  let lebar = kepala.length;
  let bilBarisPanjang = 0;
  for (let i = h; i < matriks.length; i++) {
    const r = matriks[i];
    let kosong = true;
    for (let j = 0; j < r.length; j++) {
      const v = r[j];
      if (typeof v !== 'string') r[j] = nilaiKeTeks(v);
      if (kosong && r[j].trim() !== '') kosong = false;
    }
    if (kosong) { bilBarisKosongDiabai++; continue; }
    if (r.length > kepala.length) bilBarisPanjang++;
    if (r.length > lebar) lebar = r.length;
    rows.push(r);
  }
  // Buang kolum kosong di hujung kanan yang tiada nama (biasa dalam Excel)
  while (lebar > 0 && !String(kepala[lebar - 1] ?? '').trim() && rows.every(r => !(r[lebar - 1] || '').trim())) lebar--;
  if (lebar === 0) throw ralatPengguna('TIADA_KOLUM', 'Tiada kolum ditemui. Semak nombor baris tajuk.');

  for (const r of rows) {
    if (r.length < lebar) for (let j = r.length; j < lebar; j++) r.push('');
    else if (r.length > lebar) r.length = lebar;
  }

  // Nama kolum: isi yang kosong, elakkan nama berulang
  const kolum = [];
  const digunakan = new Map();
  let bilDinamakan = 0, bilBerulang = 0;
  for (let j = 0; j < lebar; j++) {
    let nama = String(kepala[j] ?? '').replace(/\s+/g, ' ').trim();
    if (!nama) { nama = `Kolum_${j + 1}`; bilDinamakan++; }
    const asas = nama;
    if (digunakan.has(nama.toLowerCase())) {
      let n = 2;
      while (digunakan.has(`${asas}_${n}`.toLowerCase())) n++;
      nama = `${asas}_${n}`;
      bilBerulang++;
    }
    digunakan.set(nama.toLowerCase(), true);
    kolum.push(nama);
  }
  if (bilDinamakan) amaranUmum.push({ tahap: 'kuning', mesej: `${bilDinamakan} kolum tiada nama dan dinamakan secara automatik (contoh "Kolum_5").` });
  if (bilBerulang) amaranUmum.push({ tahap: 'kuning', mesej: `${bilBerulang} nama kolum berulang. Nombor ditambah di hujung nama (contoh "Tarikh_2").` });
  if (bilBarisPanjang && !mentah.dariJson) amaranUmum.push({ tahap: 'kuning', mesej: `${bilBarisPanjang} baris mempunyai lebih banyak sel daripada baris tajuk. Kolum tambahan dinamakan secara automatik.` });
  if (!rows.length) amaranUmum.push({ tahap: 'merah', mesej: 'Tiada rekod di bawah baris tajuk.' });

  lapor(75, 'Menganalisis kolum dan jenis data...');
  const profil = [];
  for (let j = 0; j < lebar; j++) {
    profil.push(profilKolum(rows, j, kolum[j]));
    lapor(75 + (j + 1) / lebar * 24);
  }
  const jenis = profil.map(p => p.jenisDiteka);

  semasa = {
    kolum, jenis, rows, profil, barisHeader: h, amaranUmum, bilBarisKosongDiabai,
    sumber: mentah.sumber, sheets: mentah.sheets, sheetAktif: mentah.sheetAktif, meta: null,
  };
  lapor(100, 'Siap');
  return ringkasan();
}

async function tukarSheet({ namaSheet, barisHeader }, lapor) {
  perluKunci();
  if (!mentah || !mentah.workbook) throw ralatPengguna('TIADA_DATA', 'Sila import fail Excel semula.');
  const ws = mentah.workbook.Sheets[namaSheet];
  if (!ws) throw ralatPengguna('TIADA_SHEET', 'Sheet tidak dijumpai.');
  mentah.sheetAktif = namaSheet;
  mentah.matriks = matriksDariSheet(ws, lapor);
  return binaSetData(barisHeader, lapor);
}

async function tukarHeader({ barisHeader }, lapor) {
  perluKunci();
  if (!mentah) throw ralatPengguna('TIADA_DATA', 'Sila import semula.');
  if (mentah.dariJson) throw ralatPengguna('JSON_HEADER', 'Fail JSON tidak menggunakan baris tajuk. Nama kolum diambil daripada nama medan.');
  return binaSetData(barisHeader, lapor);
}

async function tukarJenis({ indeks, jenis }) {
  perluKunci();
  if (!semasa || semasa.meta) throw ralatPengguna('TIADA_DATA', 'Jenis kolum hanya boleh diubah semasa import.');
  if (!['teks', 'nombor', 'tarikh', 'ic', 'kategori'].includes(jenis)) throw ralatPengguna('JENIS_SALAH', 'Jenis tidak sah.');
  if (indeks < 0 || indeks >= semasa.kolum.length) throw ralatPengguna('INDEKS_SALAH', 'Kolum tidak sah.');
  semasa.jenis[indeks] = jenis;
  return ringkasan();
}

// ---------------- Meneka jenis kolum ----------------

const RE_IC = /^(\d{2})(\d{2})(\d{2})-?(\d{2})-?(\d{4})$/;
const RE_NOMBOR = /^[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$|^[-+]?\.\d+$/;
const RE_SAINTIFIK = /^\d(?:\.\d+)?E\+\d+$/i;
const RE_NAMA_IC = /(^|[^a-z])(ic|nric|mykad|no\.?\s*kp|nokp|no_kp|kp|kad\s*pengenalan|no\.?\s*ic|noic|no_ic)([^a-z]|$)/i;
const BULAN = '(jan|feb|mac|mar|apr|mei|may|jun|jul|ogo|ogos|aug|sep|okt|oct|nov|dis|dec)[a-z]*';
const FORMAT_TARIKH = [
  ['YYYY-MM-DD', /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/, 3, 2],
  ['DD/MM/YYYY', /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?: \d{1,2}:\d{2}(?::\d{2})?(?: ?[AaPp][Mm])?)?$/, 1, 2],
  ['DD/MM/YY', /^(\d{1,2})\/(\d{1,2})\/(\d{2})$/, 1, 2],
  ['DD-MM-YYYY', /^(\d{1,2})-(\d{1,2})-(\d{4})$/, 1, 2],
  ['DD.MM.YYYY', /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/, 1, 2],
  ['DD MMM YYYY', new RegExp(`^\\d{1,2}[ -]${BULAN}[ -,]+\\d{2,4}$`, 'i'), 0, 0],
  ['YYYY/MM/DD', /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/, 3, 2],
];

function icSah(v) {
  const m = RE_IC.exec(v);
  if (!m) return false;
  const bulan = +m[2], hari = +m[3];
  return bulan >= 1 && bulan <= 12 && hari >= 1 && hari <= 31;
}

function formatTarikh(v) {
  for (const [nama, re, iHari, iBulan] of FORMAT_TARIKH) {
    const m = re.exec(v);
    if (!m) continue;
    if (iHari) {
      const hari = +m[iHari], bulan = +m[iBulan];
      if (hari < 1 || hari > 31 || bulan < 1 || bulan > 12) return null;
    }
    return nama;
  }
  return null;
}

function profilKolum(rows, j, nama) {
  let bilKosong = 0, bilIsi = 0, bilIc = 0, bilNombor = 0, bilTarikh = 0, bilSaintifik = 0, bil11 = 0, bilSifarDepan = 0;
  const unik = new Set();
  let unikTepat = true;
  const contoh = [];
  const formatT = {};
  const barisIcRosak = [], barisBukanNombor = [], barisBukanTarikh = [];

  for (let i = 0; i < rows.length; i++) {
    const v = rows[i][j];
    const t = v.trim();
    if (t === '') { bilKosong++; continue; }
    bilIsi++;
    if (unikTepat) {
      unik.add(t);
      if (unik.size > HAD_UNIK) unikTepat = false;
    }
    if (contoh.length < 3 && !contoh.includes(t)) contoh.push(t.length > 40 ? t.slice(0, 40) + '...' : t);

    const ic = icSah(t);
    if (ic) bilIc++;
    else {
      if (barisIcRosak.length < 5) barisIcRosak.push(i);
      if (RE_SAINTIFIK.test(t)) bilSaintifik++;
      else if (/^\d{11}$/.test(t)) bil11++;
    }
    if (RE_NOMBOR.test(t)) {
      if (/^[-+]?0\d/.test(t)) bilSifarDepan++;
      else bilNombor++;
    } else if (barisBukanNombor.length < 5) barisBukanNombor.push(i);
    const f = formatTarikh(t);
    if (f) { bilTarikh++; formatT[f] = (formatT[f] || 0) + 1; }
    else if (barisBukanTarikh.length < 5) barisBukanTarikh.push(i);
  }

  const bilUnik = unikTepat ? unik.size : HAD_UNIK;
  const namaIc = RE_NAMA_IC.test(nama);
  let jenisDiteka = 'teks';
  if (bilIsi === 0) jenisDiteka = 'kosong';
  else if (bilIc / bilIsi >= 0.8 || (namaIc && (bilIc + bilSaintifik + bil11) / bilIsi >= 0.5)) jenisDiteka = 'ic';
  else if (bilTarikh / bilIsi >= 0.9) jenisDiteka = 'tarikh';
  else if (bilNombor / bilIsi >= 0.9) jenisDiteka = 'nombor';
  else if (unikTepat && bilUnik <= 30 && bilIsi >= 10 && bilUnik <= bilIsi * 0.5) jenisDiteka = 'kategori';

  return {
    nama, jenisDiteka, bilKosong, bilIsi, bilUnik, unikTepat, contoh,
    bilIc, bilNombor, bilTarikh, bilSaintifik, bil11, bilSifarDepan, formatT,
    barisIcRosak, barisBukanNombor, barisBukanTarikh,
  };
}

function amaranKolum(p, jenis, barisHeader) {
  const a = [];
  const noBaris = (senarai) => senarai.map(i => i + barisHeader + 1).join(', ');
  if (p.jenisDiteka === 'kosong') {
    a.push({ tahap: 'kuning', mesej: 'kolum ini kosong sepenuhnya.' });
    return a;
  }
  if (jenis === 'ic') {
    const rosak = p.bilIsi - p.bilIc;
    if (p.bilSaintifik) a.push({ tahap: 'merah', mesej: `${p.bilSaintifik} nilai IC dalam format saintifik (contoh 9.01E+11). Digit IC ini telah hilang dalam fail asal dan tidak boleh dipulihkan. Semak sumber asal.` });
    if (p.bil11) a.push({ tahap: 'kuning', mesej: `${p.bil11} nilai IC hanya 11 digit. Kemungkinan sifar di hadapan hilang semasa disimpan dalam Excel. Pembetulan akan dicadangkan dalam modul Data Cleaning.` });
    const lain = rosak - p.bilSaintifik - p.bil11;
    if (lain > 0) a.push({ tahap: 'kuning', mesej: `${lain} nilai tidak mengikut format IC 12 digit.` });
    if (rosak > 0) a.push({ tahap: 'info', mesej: `contoh baris dalam fail yang perlu disemak: ${noBaris(p.barisIcRosak)}.` });
  }
  if (jenis === 'tarikh') {
    const format = Object.entries(p.formatT).sort((x, y) => y[1] - x[1]);
    if (format.length > 1) a.push({ tahap: 'kuning', mesej: `${format.length} format tarikh berbeza ditemui (${format.map(([f, n]) => `${f}: ${n}`).join(', ')}). Penyeragaman dalam modul Data Cleaning.` });
    const bukan = p.bilIsi - p.bilTarikh;
    if (bukan > 0) a.push({ tahap: 'kuning', mesej: `${bukan} nilai bukan tarikh yang dikenali (contoh baris ${noBaris(p.barisBukanTarikh)}).` });
  }
  if (jenis === 'nombor') {
    const bukan = p.bilIsi - p.bilNombor;
    if (bukan > 0) a.push({ tahap: 'kuning', mesej: `${bukan} nilai bukan nombor${p.bilSifarDepan ? ' atau bermula dengan sifar' : ''} (contoh baris ${noBaris(p.barisBukanNombor)}).` });
  }
  return a;
}

function ringkasan() {
  const s = semasa;
  let bilSelKosong = 0;
  for (const p of s.profil) bilSelKosong += p.bilKosong;
  const amaran = [...s.amaranUmum];
  const bilIc = s.jenis.filter(j => j === 'ic').length;
  if (bilIc) amaran.push({ tahap: 'info', mesej: `${bilIc} kolum IC dikesan (${s.kolum.filter((_, i) => s.jenis[i] === 'ic').join(', ')}). Nilai IC disimpan sebagai teks supaya sifar di hadapan tidak hilang.` });
  return {
    sumber: s.sumber,
    sheets: s.sheets,
    sheetAktif: s.sheetAktif,
    barisHeader: s.barisHeader,
    bilRekod: s.rows.length,
    bilKolum: s.kolum.length,
    bilBarisKosongDiabai: s.bilBarisKosongDiabai,
    bilSelKosong,
    jumSel: s.rows.length * s.kolum.length,
    amaran,
    kolum: s.profil.map((p, i) => ({
      nama: s.kolum[i],
      jenis: s.jenis[i],
      jenisDiteka: p.jenisDiteka,
      bilKosong: p.bilKosong,
      bilUnik: p.bilUnik,
      unikTepat: p.unikTepat,
      contoh: p.contoh,
      amaran: amaranKolum(p, s.jenis[i], s.barisHeader),
    })),
    preview: s.rows.slice(0, BIL_PREVIEW),
  };
}

// ======================= SIMPAN DAN BUKA =======================

async function simpanSetData({ nama }, lapor) {
  perluKunci();
  if (!semasa || !semasa.rows) throw ralatPengguna('TIADA_DATA', 'Tiada data untuk disimpan. Sila import dahulu.');
  nama = String(nama || '').trim().slice(0, 80);
  if (!nama) throw ralatPengguna('TIADA_NAMA', 'Sila beri nama set data.');

  const id = crypto.randomUUID();
  const meta = {
    id, nama,
    bilRekod: semasa.rows.length,
    bilKolum: semasa.kolum.length,
    sumber: { jenis: semasa.sumber.jenis, nama: semasa.sumber.nama, saiz: semasa.sumber.saiz },
    dicipta: new Date().toISOString(),
    versi: VERSI_DATA,
  };
  lapor(10, 'Menyediakan data...');
  const isi = {
    versi: VERSI_DATA,
    kolum: semasa.kolum, jenis: semasa.jenis, rows: semasa.rowsAsal || semasa.rows, ops: semasa.ops || [], profil: semasa.profilAsal || semasa.profil,
    sumber: semasa.sumber, sheetAktif: semasa.sheetAktif, barisHeader: semasa.barisHeader,
    amaranUmum: semasa.amaranUmum, bilBarisKosongDiabai: semasa.bilBarisKosongDiabai,
  };
  const bait = pengekod.encode(JSON.stringify(isi));
  lapor(40, 'Menyulit data...');
  const isiSulit = await sulit(bait);
  const metaSulit = await sulitJson(meta);
  lapor(75, 'Menyimpan dalam browser...');
  const db = await bukaDB();
  const tx = db.transaction(['meta', 'isi'], 'readwrite');
  tx.objectStore('isi').put({ id, iv: isiSulit.iv, data: isiSulit.data });
  tx.objectStore('meta').put({ id, iv: metaSulit.iv, data: metaSulit.data });
  await selesaiTx(tx);
  semasa.meta = meta;
  mentah = null;
  lapor(100, 'Siap');
  return meta;
}

async function senaraiSetData() {
  perluKunci();
  const semua = await dbSemua('meta');
  const hasil = [];
  for (const r of semua) {
    try { hasil.push(await nyahsulitJson(r)); } catch { /* rekod yang tidak boleh dibuka diabaikan */ }
  }
  hasil.sort((a, b) => String(b.dicipta).localeCompare(String(a.dicipta)));
  return hasil;
}

async function bukaSetData({ id }, lapor) {
  perluKunci();
  lapor(10, 'Membaca dari storan...');
  const [rMeta, rIsi] = await Promise.all([dbDapat('meta', id), dbDapat('isi', id)]);
  if (!rMeta || !rIsi) throw ralatPengguna('TIADA_SET', 'Set data tidak dijumpai. Mungkin telah dipadam.');
  lapor(35, 'Menyahsulit data...');
  const meta = await nyahsulitJson(rMeta);
  const bait = await nyahsulit(rIsi);
  lapor(70, 'Menyusun data...');
  const isi = JSON.parse(penyahkod.decode(bait));
  semasa = {
    kolum: isi.kolum, jenis: isi.jenis, rows: isi.rows, profil: isi.profil,
    sumber: isi.sumber, sheets: null, sheetAktif: isi.sheetAktif, barisHeader: isi.barisHeader,
    amaranUmum: isi.amaranUmum || [], bilBarisKosongDiabai: isi.bilBarisKosongDiabai || 0, meta,
    // Fasa 5: data asal tidak berubah; perubahan yang diluluskan disimpan sebagai senarai langkah (ops)
    rowsAsal: isi.rows, profilAsal: isi.profil, ops: isi.ops || [],
  };
  if (semasa.ops.length) {
    lapor(85, 'Menggunakan perubahan pembersihan yang telah diluluskan...');
    semasa.rows = terapkanSemuaOps(semasa.rowsAsal, semasa.ops);
    semasa.profil = semasa.kolum.map((k, j) => profilKolum(semasa.rows, j, k));
  }
  mentah = null;
  lapor(100, 'Siap');
  return { meta, ringkasan: ringkasan() };
}

async function padamSetData({ id }) {
  perluKunci();
  const db = await bukaDB();
  const tx = db.transaction(['meta', 'isi', 'tetapan'], 'readwrite');
  tx.objectStore('meta').delete(id);
  tx.objectStore('isi').delete(id);
  tx.objectStore('tetapan').delete('tapisan:' + id); // tapisan tersimpan (Fasa 4)
  await selesaiTx(tx);
  if (semasa && semasa.meta && semasa.meta.id === id) semasa = null;
  cacheSetBanding.delete(id);
  if (perbandingan && (perbandingan.a.meta.id === id || perbandingan.b.meta.id === id)) perbandingan = null;
  return true;
}

// ======================= FASA 3: DATA EXPLORER =======================
// Carian, susunan dan pagination. Hanya halaman yang diminta dihantar ke skrin.

const pengumpul = new Intl.Collator('ms', { numeric: true, sensitivity: 'base' });
let cacheExplorer = null; // { rows, indeksCarian, kunciCarian, indeks, kunciSusun }

function perluSetAktif() {
  perluKunci();
  if (!semasa || !semasa.rows || !semasa.meta) throw ralatPengguna('TIADA_SET_AKTIF', 'Tiada set data dibuka. Pilih set data dahulu.');
}

function cacheSemasa() {
  if (!cacheExplorer || cacheExplorer.rows !== semasa.rows) {
    cacheExplorer = { rows: semasa.rows, indeksCarian: null, kunciCarian: null, indeks: null, kunciSusun: null };
  }
  return cacheExplorer;
}

function binaIndeksCarian(rows) {
  const out = new Array(rows.length);
  for (let i = 0; i < rows.length; i++) out[i] = rows[i].join('\u0001').toLowerCase();
  return out;
}

/** Kunci susunan bagi satu kolum, ikut jenis data. */
function kunciSusunan(rows, j, jenis) {
  const n = rows.length;
  if (jenis === 'nombor') {
    const k = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const t = rows[i][j].trim().replace(/,/g, '');
      const v = t === '' ? NaN : Number(t);
      k[i] = Number.isFinite(v) ? v : NaN;
    }
    return { jenis: 'nombor', k };
  }
  if (jenis === 'tarikh') {
    const k = new Float64Array(n);
    for (let i = 0; i < n; i++) k[i] = nilaiTarikh(rows[i][j].trim());
    return { jenis: 'nombor', k };
  }
  return { jenis: 'teks', k: rows.map(r => r[j].trim()) };
}

const BULAN_NOMBOR = { jan: 1, feb: 2, mac: 3, mar: 3, apr: 4, mei: 5, may: 5, jun: 6, jul: 7, ogo: 8, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, dis: 12, dec: 12 };

/** Tukar teks tarikh kepada nombor YYYYMMDD.hhmm untuk susunan. NaN jika tidak dikenali. */
function nilaiTarikh(t) {
  if (!t) return NaN;
  let m, y, mo, d;
  if ((m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?(?![\d])/.exec(t))) { y = +m[1]; mo = +m[2]; d = +m[3]; return y * 1e4 + mo * 100 + d + (m[4] ? (+m[4] * 60 + +m[5]) / 1e4 : 0); }
  if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?:\s+(\d{1,2}):(\d{2}))?(?::\d{2})?(?:\s*[AaPp][Mm])?$/.exec(t))) {
    d = +m[1]; mo = +m[2]; y = +m[3];
    if (m[3].length === 2) y += y <= 30 ? 2000 : 1900;
    return y * 1e4 + mo * 100 + d + (m[4] ? (+m[4] * 60 + +m[5]) / 1e4 : 0);
  }
  if ((m = /^(\d{1,2})[ -]([a-z]{3})[a-z]*[ -,]+(\d{2,4})$/i.exec(t))) {
    mo = BULAN_NOMBOR[m[2].toLowerCase()];
    if (!mo) return NaN;
    d = +m[1]; y = +m[3];
    if (m[3].length === 2) y += y <= 30 ? 2000 : 1900;
    return y * 1e4 + mo * 100 + d;
  }
  return NaN;
}

async function explorerHalaman({ carian = '', kolumCarian = -1, susunKolum = -1, susunArah = 'naik', halaman = 1, saizHalaman = 50, kolumDipapar = null }) {
  perluSetAktif();
  const c = cacheSemasa();
  const rows = semasa.rows;
  const bilKolum = semasa.kolum.length;
  const istilah = String(carian || '').toLowerCase().split(/\s+/).filter(Boolean);
  kolumCarian = Number.isInteger(kolumCarian) && kolumCarian >= 0 && kolumCarian < bilKolum ? kolumCarian : -1;
  susunKolum = Number.isInteger(susunKolum) && susunKolum >= 0 && susunKolum < bilKolum ? susunKolum : -1;
  const arah = susunArah === 'turun' ? -1 : 1;
  const kunciCarian = JSON.stringify([istilah, kolumCarian]);
  // Fasa 4: jika tapisan aktif, carian hanya dalam rekod yang lulus tapisan
  const asas = semasa.tapisan ? semasa.tapisan.indeks : null;
  const versiTapisan = semasa.tapisan ? semasa.tapisan.versi : 0;
  const kunciSusun = JSON.stringify([kunciCarian, susunKolum, arah, versiTapisan]);
  const bilAsas = asas ? asas.length : rows.length;

  if (c.kunciSusun !== kunciSusun || !c.indeks) {
    // 1. Carian
    let indeks;
    if (!istilah.length) {
      if (asas) indeks = asas;
      else {
        indeks = new Int32Array(rows.length);
        for (let i = 0; i < rows.length; i++) indeks[i] = i;
      }
    } else {
      const sepadan = [];
      if (kolumCarian === -1) {
        if (!c.indeksCarian) c.indeksCarian = binaIndeksCarian(rows);
        const ic = c.indeksCarian;
        outer: for (let n = 0; n < bilAsas; n++) {
          const i = asas ? asas[n] : n;
          for (const t of istilah) if (!ic[i].includes(t)) continue outer;
          sepadan.push(i);
        }
      } else {
        outer2: for (let n = 0; n < bilAsas; n++) {
          const i = asas ? asas[n] : n;
          const v = rows[i][kolumCarian].toLowerCase();
          for (const t of istilah) if (!v.includes(t)) continue outer2;
          sepadan.push(i);
        }
      }
      indeks = Int32Array.from(sepadan);
    }
    // 2. Susunan (sel kosong sentiasa di bawah)
    if (susunKolum >= 0) {
      const { jenis, k } = kunciSusunan(rows, susunKolum, semasa.jenis[susunKolum]);
      const arr = Array.from(indeks);
      if (jenis === 'nombor') {
        arr.sort((a, b) => {
          const x = k[a], y = k[b], xn = Number.isNaN(x), yn = Number.isNaN(y);
          if (xn || yn) return xn === yn ? a - b : (xn ? 1 : -1);
          return x === y ? a - b : (x < y ? -arah : arah);
        });
      } else {
        arr.sort((a, b) => {
          const x = k[a], y = k[b];
          if (!x || !y) return (!x && !y) ? a - b : (!x ? 1 : -1);
          return (pengumpul.compare(x, y) * arah) || (a - b);
        });
      }
      indeks = Int32Array.from(arr);
    }
    c.indeks = indeks;
    c.kunciSusun = kunciSusun;
  }

  const jumlah = c.indeks.length;
  const saiz = [25, 50, 100, 200].includes(saizHalaman) ? saizHalaman : 50;
  const bilHalaman = Math.max(1, Math.ceil(jumlah / saiz));
  const hal = Math.min(Math.max(1, parseInt(halaman, 10) || 1), bilHalaman);
  const kol = Array.isArray(kolumDipapar) && kolumDipapar.length
    ? kolumDipapar.filter(j => Number.isInteger(j) && j >= 0 && j < bilKolum)
    : semasa.kolum.map((_, j) => j);
  const baris = [];
  for (let p = (hal - 1) * saiz; p < Math.min(jumlah, hal * saiz); p++) {
    const i = c.indeks[p];
    baris.push({ indeks: i, kedudukan: p, nilai: kol.map(j => rows[i][j]) });
  }
  return { jumlah, jumlahAsal: rows.length, jumlahTapisan: semasa.tapisan ? bilAsas : null, ringkasanTapisan: semasa.tapisan ? semasa.tapisan.ringkasan : null, halaman: hal, bilHalaman, saizHalaman: saiz, baris };
}

/** Butiran satu rekod. kedudukan = kedudukan dalam hasil carian semasa (untuk butang sebelum/seterusnya). */
async function explorerRekod({ kedudukan }) {
  perluSetAktif();
  const c = cacheSemasa();
  if (!c.indeks) throw ralatPengguna('TIADA_HASIL', 'Sila papar jadual dahulu.');
  const p = Math.min(Math.max(0, parseInt(kedudukan, 10) || 0), c.indeks.length - 1);
  if (p < 0) throw ralatPengguna('TIADA_HASIL', 'Tiada rekod.');
  const i = c.indeks[p];
  return {
    kedudukan: p, jumlah: c.indeks.length, indeks: i,
    medan: semasa.kolum.map((nama, j) => ({ nama, jenis: semasa.jenis[j], nilai: semasa.rows[i][j] })),
  };
}

// ======================= FASA 4: SMART FILTER =======================
// Tapisan dibina tanpa kod: kumpulan syarat, digabung dengan DAN (semua mesti benar)
// atau ATAU (cukup satu benar). Kolum dirujuk dengan nama supaya tapisan tersimpan
// masih boleh digunakan selepas set data diimport semula.

const OPERATOR = {
  sama: 'sama dengan', tidak_sama: 'tidak sama dengan', mengandungi: 'mengandungi', tidak_mengandungi: 'tidak mengandungi',
  bermula: 'bermula dengan', berakhir: 'berakhir dengan', salah_satu: 'salah satu daripada', bukan_salah_satu: 'bukan daripada',
  kosong: 'kosong', tidak_kosong: 'tidak kosong',
  lebih: '>', lebih_sama: '\u2265', kurang: '<', kurang_sama: '\u2264', antara: 'antara',
  pada: 'pada', sebelum: 'sebelum', selepas: 'selepas', antara_tarikh: 'antara',
  nom_sama: '=', nom_tidak_sama: '\u2260',
};
const OP_TANPA_NILAI = new Set(['kosong', 'tidak_kosong']);
const OP_SENARAI = new Set(['salah_satu', 'bukan_salah_satu']);
const OP_NOMBOR = new Set(['nom_sama', 'nom_tidak_sama', 'lebih', 'lebih_sama', 'kurang', 'kurang_sama', 'antara']);
const OP_TARIKH = new Set(['pada', 'sebelum', 'selepas', 'antara_tarikh']);

let versiTapisanSeterus = 1;

function keNombor(v) {
  const t = String(v).trim().replace(/,/g, '');
  if (t === '') return NaN;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

function tarikhInput(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || '').trim());
  return m ? (+m[1]) * 1e4 + (+m[2]) * 100 + (+m[3]) : NaN;
}

function formatTarikhPapar(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(v);
}

/** Semak dan tukar definisi tapisan kepada fungsi. Ralat menyebut nombor kumpulan dan syarat. */
function susunTapisan(def) {
  if (!def || !Array.isArray(def.kumpulan)) throw ralatPengguna('TAPISAN_TIDAK_SAH', 'Tapisan tidak sah.');
  const indeksKolum = new Map(semasa.kolum.map((k, j) => [k, j]));
  const kumpulan = [];
  const ringkasanKumpulan = [];
  def.kumpulan.forEach((kp, gi) => {
    const fungsi = [];
    const teks = [];
    (kp.syarat || []).forEach((sy, si) => {
      const tempat = `Kumpulan ${gi + 1}, syarat ${si + 1}`;
      const j = indeksKolum.get(sy.kolum);
      if (j === undefined) throw ralatPengguna('TAPISAN_KOLUM', `${tempat}: kolum "${sy.kolum || ''}" tidak wujud dalam set data ini. Sila pilih kolum.`);
      const op = sy.op;
      if (!OPERATOR[op]) throw ralatPengguna('TAPISAN_OP', `${tempat}: sila pilih jenis syarat.`);
      const f = binaSyarat(j, op, sy, tempat);
      fungsi.push(f);
      teks.push(ringkasanSyarat(sy));
    });
    if (fungsi.length) {
      kumpulan.push({ atau: kp.gabung === 'atau', fungsi });
      ringkasanKumpulan.push(teks.length > 1 ? `(${teks.join(kp.gabung === 'atau' ? ' ATAU ' : ' DAN ')})` : teks[0]);
    }
  });
  if (!kumpulan.length) throw ralatPengguna('TAPISAN_KOSONG', 'Tambah sekurang-kurangnya satu syarat.');
  const atau = def.gabung === 'atau';
  return {
    atau, kumpulan,
    ringkasan: ringkasanKumpulan.join(atau ? ' ATAU ' : ' DAN '),
  };
}

function binaSyarat(j, op, sy, tempat) {
  if (op === 'kosong') return (r) => r[j].trim() === '';
  if (op === 'tidak_kosong') return (r) => r[j].trim() !== '';

  if (OP_SENARAI.has(op)) {
    const senarai = Array.isArray(sy.senarai) ? sy.senarai.map(String) : [];
    if (!senarai.length) throw ralatPengguna('TAPISAN_NILAI', `${tempat}: pilih sekurang-kurangnya satu nilai.`);
    const set = new Set(senarai);
    return op === 'salah_satu' ? (r) => set.has(r[j].trim()) : (r) => !set.has(r[j].trim());
  }

  if (OP_NOMBOR.has(op)) {
    const a = keNombor(sy.nilai);
    if (Number.isNaN(a)) throw ralatPengguna('TAPISAN_NILAI', `${tempat}: masukkan nombor yang sah.`);
    let b = NaN;
    if (op === 'antara') {
      b = keNombor(sy.nilai2);
      if (Number.isNaN(b)) throw ralatPengguna('TAPISAN_NILAI', `${tempat}: masukkan nombor kedua yang sah.`);
    }
    const lo = Math.min(a, b), hi = Math.max(a, b);
    const banding = {
      nom_sama: (x) => x === a, nom_tidak_sama: (x) => x !== a,
      lebih: (x) => x > a, lebih_sama: (x) => x >= a, kurang: (x) => x < a, kurang_sama: (x) => x <= a,
      antara: (x) => x >= lo && x <= hi,
    }[op];
    return (r) => { const x = keNombor(r[j]); return !Number.isNaN(x) && banding(x); };
  }

  if (OP_TARIKH.has(op)) {
    const a = tarikhInput(sy.nilai);
    if (Number.isNaN(a)) throw ralatPengguna('TAPISAN_NILAI', `${tempat}: pilih tarikh.`);
    let b = NaN;
    if (op === 'antara_tarikh') {
      b = tarikhInput(sy.nilai2);
      if (Number.isNaN(b)) throw ralatPengguna('TAPISAN_NILAI', `${tempat}: pilih tarikh kedua.`);
    }
    const lo = Math.min(a, b), hi = Math.max(a, b);
    const banding = {
      pada: (x) => x === a, sebelum: (x) => x < a, selepas: (x) => x > a, antara_tarikh: (x) => x >= lo && x <= hi,
    }[op];
    return (r) => { const x = Math.floor(nilaiTarikh(r[j].trim())); return !Number.isNaN(x) && banding(x); };
  }

  // Syarat teks (tidak peka huruf besar/kecil, ruang di hujung diabaikan)
  const nilai = String(sy.nilai ?? '').trim().toLowerCase();
  if (!nilai) throw ralatPengguna('TAPISAN_NILAI', `${tempat}: masukkan nilai.`);
  switch (op) {
    case 'sama': return (r) => r[j].trim().toLowerCase() === nilai;
    case 'tidak_sama': return (r) => r[j].trim().toLowerCase() !== nilai;
    case 'mengandungi': return (r) => r[j].toLowerCase().includes(nilai);
    case 'tidak_mengandungi': return (r) => !r[j].toLowerCase().includes(nilai);
    case 'bermula': return (r) => r[j].trim().toLowerCase().startsWith(nilai);
    case 'berakhir': return (r) => r[j].trim().toLowerCase().endsWith(nilai);
    default: throw ralatPengguna('TAPISAN_OP', `${tempat}: jenis syarat tidak sah.`);
  }
}

function ringkasanSyarat(sy) {
  const op = OPERATOR[sy.op] || sy.op;
  if (OP_TANPA_NILAI.has(sy.op)) return `${sy.kolum} ${op}`;
  if (OP_SENARAI.has(sy.op)) {
    const s = sy.senarai || [];
    const papar = s.slice(0, 5).map(v => `"${v}"`).join(', ') + (s.length > 5 ? ` dan ${s.length - 5} lagi` : '');
    return `${sy.kolum} ${op}: ${papar}`;
  }
  if (OP_TARIKH.has(sy.op)) {
    return sy.op === 'antara_tarikh'
      ? `${sy.kolum} antara ${formatTarikhPapar(sy.nilai)} dan ${formatTarikhPapar(sy.nilai2)}`
      : `${sy.kolum} ${op} ${formatTarikhPapar(sy.nilai)}`;
  }
  if (sy.op === 'antara') return `${sy.kolum} antara ${sy.nilai} dan ${sy.nilai2}`;
  if (OP_NOMBOR.has(sy.op)) return `${sy.kolum} ${op} ${sy.nilai}`;
  return `${sy.kolum} ${op} "${sy.nilai}"`;
}

function jalankanTapisan(t) {
  const rows = semasa.rows;
  const keluar = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    let lulus;
    if (t.atau) {
      lulus = false;
      for (const k of t.kumpulan) { if (lulusKumpulan(k, r)) { lulus = true; break; } }
    } else {
      lulus = true;
      for (const k of t.kumpulan) { if (!lulusKumpulan(k, r)) { lulus = false; break; } }
    }
    if (lulus) keluar.push(i);
  }
  return Int32Array.from(keluar);
}

function lulusKumpulan(k, r) {
  if (k.atau) { for (const f of k.fungsi) if (f(r)) return true; return false; }
  for (const f of k.fungsi) if (!f(r)) return false;
  return true;
}

async function kiraTapisan({ def }) {
  perluSetAktif();
  const t = susunTapisan(def);
  const indeks = jalankanTapisan(t);
  return { jumlah: indeks.length, jumlahAsal: semasa.rows.length, ringkasan: t.ringkasan };
}

async function gunaTapisan({ def }) {
  perluSetAktif();
  const t = susunTapisan(def);
  const indeks = jalankanTapisan(t);
  semasa.tapisan = { def, indeks, ringkasan: t.ringkasan, versi: versiTapisanSeterus++ };
  return { jumlah: indeks.length, jumlahAsal: semasa.rows.length, ringkasan: t.ringkasan };
}

/** Senarai nilai dalam satu kolum dengan bilangan, untuk pilihan "adalah salah satu". */
async function nilaiUnik({ kolum }) {
  perluSetAktif();
  const j = semasa.kolum.indexOf(kolum);
  if (j < 0) throw ralatPengguna('TAPISAN_KOLUM', 'Kolum tidak dijumpai.');
  if (!semasa.cacheUnik) semasa.cacheUnik = new Map();
  if (semasa.cacheUnik.has(j)) return semasa.cacheUnik.get(j);
  const kira = new Map();
  let bilKosong = 0;
  for (const r of semasa.rows) {
    const v = r[j].trim();
    if (v === '') { bilKosong++; continue; }
    kira.set(v, (kira.get(v) || 0) + 1);
  }
  const semua = [...kira.entries()].sort((a, b) => b[1] - a[1] || pengumpul.compare(a[0], b[0]));
  const hasil = { nilai: semua.slice(0, 500).map(([v, n]) => ({ v, n })), jumlahUnik: semua.length, bilKosong };
  semasa.cacheUnik.set(j, hasil);
  return hasil;
}

// ---------------- Tapisan tersimpan (disulitkan, satu senarai bagi setiap set data) ----------------

async function bacaSenaraiTapisan(idSet) {
  const r = await dbDapat('tetapan', 'tapisan:' + idSet);
  if (!r) return [];
  try { return await nyahsulitJson(r); } catch { return []; }
}

async function tulisSenaraiTapisan(idSet, senarai) {
  const s = await sulitJson(senarai);
  await dbSimpan('tetapan', { id: 'tapisan:' + idSet, iv: s.iv, data: s.data });
}

async function senaraiTapisan() {
  perluSetAktif();
  const senarai = await bacaSenaraiTapisan(semasa.meta.id);
  const ada = new Set(semasa.kolum);
  return senarai.map(t => {
    let ringkasan = '';
    try { ringkasan = t.def.kumpulan.map(k => (k.syarat || []).map(ringkasanSyarat).join(k.gabung === 'atau' ? ' ATAU ' : ' DAN ')).filter(Boolean).join(t.def.gabung === 'atau' ? ' | ATAU | ' : ' | DAN | '); } catch { /* abaikan */ }
    const hilang = t.def.kumpulan.flatMap(k => (k.syarat || []).map(s => s.kolum)).filter(k => !ada.has(k));
    return { ...t, ringkasan, kolumHilang: [...new Set(hilang)] };
  });
}

async function simpanTapisan({ nama, def }) {
  perluSetAktif();
  nama = String(nama || '').trim().slice(0, 80);
  if (!nama) throw ralatPengguna('TIADA_NAMA', 'Sila beri nama tapisan.');
  susunTapisan(def); // pastikan sah sebelum disimpan
  const senarai = await bacaSenaraiTapisan(semasa.meta.id);
  const sedia = senarai.find(t => t.nama.toLowerCase() === nama.toLowerCase());
  if (sedia) { sedia.def = def; sedia.dikemaskini = new Date().toISOString(); }
  else senarai.push({ id: crypto.randomUUID(), nama, def, dicipta: new Date().toISOString() });
  await tulisSenaraiTapisan(semasa.meta.id, senarai);
  return { diganti: !!sedia };
}

async function padamTapisan({ id }) {
  perluSetAktif();
  const senarai = (await bacaSenaraiTapisan(semasa.meta.id)).filter(t => t.id !== id);
  await tulisSenaraiTapisan(semasa.meta.id, senarai);
  return true;
}

// ======================= FASA 5: DATA CLEANING =======================
// Prinsip: data asal (rowsAsal) TIDAK PERNAH diubah. Setiap perubahan yang diluluskan pengguna
// disimpan sebagai satu "langkah" (op). Data semasa = data asal + semua langkah, mengikut turutan.
// Pengguna boleh membatalkan langkah terakhir atau kembali ke data asal pada bila-bila masa.

const BIL_CONTOH = 10;

/** Tukar tarikh yang dikenali kepada format pilihan. Nilai yang tidak dikenali tidak diubah. */
function fungsiTarikh(format) {
  return (v) => {
    const t = v.trim();
    if (!t) return v;
    const x = nilaiTarikh(t);
    if (Number.isNaN(x)) return v;
    const ymd = Math.floor(x);
    const y = Math.floor(ymd / 1e4), m = Math.floor(ymd / 100) % 100, d = ymd % 100;
    if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1900 || y > 2100) return v;
    const minit = Math.round((x - ymd) * 1e4);
    const p = (n) => String(n).padStart(2, '0');
    const masa = minit ? ` ${p(Math.floor(minit / 60))}:${p(minit % 60)}` : '';
    return (format === 'YYYY-MM-DD' ? `${y}-${p(m)}-${p(d)}` : `${p(d)}/${p(m)}/${y}`) + masa;
  };
}

function fungsiIcSifar() {
  return (v) => {
    const t = v.trim();
    if (/^\d{11}$/.test(t) && icSah('0' + t)) return '0' + t;
    if (/^\d{5}-\d{2}-\d{4}$/.test(t) && icSah('0' + t)) return '0' + t;
    return v;
  };
}

function fungsiIcFormat(format) {
  return (v) => {
    const t = v.trim();
    if (!icSah(t)) return v;
    const d = t.replace(/-/g, '');
    return format === 'tanpa' ? d : `${d.slice(0, 6)}-${d.slice(6, 8)}-${d.slice(8)}`;
  };
}

const fungsiRuang = () => (v) => v.replace(/\s+/g, ' ').trim();

function fungsiHuruf(rows, j, gaya) {
  if (gaya === 'besar') return (v) => v.toUpperCase();
  if (gaya === 'kecil') return (v) => v.toLowerCase();
  if (gaya === 'tajuk') return (v) => v.toLowerCase().replace(/(^|[\s(/-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
  // 'kerap': gunakan ejaan yang paling kerap muncul bagi setiap nilai.
  // Perbezaan ruang sahaja tidak dikira di sini (itu tugas pembersihan "ruang berlebihan").
  const bersihkan = (v) => v.replace(/\s+/g, ' ').trim();
  const kumpulan = new Map(); // kunci huruf kecil -> Map(ejaan -> bil), ikut turutan pertama dijumpai
  for (const r of rows) {
    const b = bersihkan(r[j]);
    if (!b) continue;
    const k = b.toLowerCase();
    let g = kumpulan.get(k);
    if (!g) { g = new Map(); kumpulan.set(k, g); }
    g.set(b, (g.get(b) || 0) + 1);
  }
  const terbaik = new Map();
  for (const [k, g] of kumpulan) {
    if (g.size < 2) continue;
    let best = null, n = -1;
    for (const [ejaan, bil] of g) if (bil > n) { best = ejaan; n = bil; } // seri: ejaan pertama dijumpai
    terbaik.set(k, best);
  }
  return (v) => {
    const b = bersihkan(v);
    if (!b) return v;
    const t = terbaik.get(b.toLowerCase());
    return t === undefined || t === b ? v : t;
  };
}

function kunciPendua(j) {
  if (j < 0) return (r) => r.map(v => v.replace(/\s+/g, ' ').trim().toLowerCase()).join('\u0001');
  return (r) => { const t = r[j].replace(/\s+/g, ' ').trim().toLowerCase(); return t === '' ? null : t; };
}

/** Bina fungsi sel bagi satu langkah. */
function fungsiOp(rows, op, j) {
  switch (op.jenis) {
    case 'tarikh': return fungsiTarikh(op.format);
    case 'ic_sifar': return fungsiIcSifar();
    case 'ic_format': return fungsiIcFormat(op.format);
    case 'ruang': return fungsiRuang();
    case 'huruf': return fungsiHuruf(rows, j, op.gaya);
    default: throw ralatPengguna('OP_TIDAK_SAH', 'Jenis pembersihan tidak dikenali.');
  }
}

function indeksKolumOp(op) {
  if (op.jenis === 'pendua' && op.kolum === null) return -1;
  const j = semasa.kolum.indexOf(op.kolum);
  if (j < 0) throw ralatPengguna('OP_KOLUM', `Kolum "${op.kolum}" tidak dijumpai.`);
  return j;
}

/** Terapkan satu langkah. Pulangkan baris baharu (data lama tidak diubah) dan bilangan terjejas. */
function terapkanOp(rows, op, kolum = semasa.kolum) {
  const j = op.jenis === 'pendua' && op.kolum === null ? -1 : kolum.indexOf(op.kolum);
  if (op.jenis !== 'pendua' && j < 0) return { rows, bil: 0 };
  if (op.jenis === 'pendua') {
    const kunci = kunciPendua(j);
    const dilihat = new Set();
    const keluar = [];
    for (const r of rows) {
      const k = kunci(r);
      if (k !== null && dilihat.has(k)) continue;
      if (k !== null) dilihat.add(k);
      keluar.push(r);
    }
    return { rows: keluar, bil: rows.length - keluar.length };
  }
  const f = fungsiOp(rows, op, j);
  const keluar = rows.slice();
  let bil = 0;
  for (let i = 0; i < rows.length; i++) {
    const v = rows[i][j];
    const nv = f(v);
    if (nv !== v) {
      const salinan = rows[i].slice();
      salinan[j] = nv;
      keluar[i] = salinan;
      bil++;
    }
  }
  return { rows: keluar, bil };
}

function terapkanSemuaOps(rowsAsal, ops, kolum = semasa.kolum) {
  let rows = rowsAsal;
  for (const op of ops) rows = terapkanOp(rows, op, kolum).rows;
  return rows;
}

/** Preview satu langkah tanpa mengubah apa-apa. */
function previewOp(op) {
  const rows = semasa.rows;
  const j = indeksKolumOp(op);
  const noBaris = (i) => i + 1;
  if (op.jenis === 'pendua') {
    const kunci = kunciPendua(j);
    const kumpulan = new Map();
    for (let i = 0; i < rows.length; i++) {
      const k = kunci(rows[i]);
      if (k === null) continue;
      const g = kumpulan.get(k);
      if (g) g.push(i); else kumpulan.set(k, [i]);
    }
    let bil = 0, bilKumpulan = 0;
    const contoh = [];
    for (const g of kumpulan.values()) {
      if (g.length < 2) continue;
      bil += g.length - 1;
      bilKumpulan++;
      if (contoh.length < BIL_CONTOH) {
        contoh.push({
          simpan: noBaris(g[0]),
          buang: g.slice(1, 6).map(noBaris),
          lebih: Math.max(0, g.length - 6),
          nilai: j < 0 ? rows[g[0]].slice(0, 4).join(' | ') + (rows[g[0]].length > 4 ? ' | ...' : '') : rows[g[0]][j],
        });
      }
    }
    return { bil, bilKumpulan, contoh };
  }
  const f = fungsiOp(rows, op, j);
  let bil = 0;
  const contoh = [];
  const ringkas = new Map(); // sebelum -> {selepas, bil} untuk paparan perubahan unik
  for (let i = 0; i < rows.length; i++) {
    const v = rows[i][j];
    const nv = f(v);
    if (nv === v) continue;
    bil++;
    if (contoh.length < BIL_CONTOH) contoh.push({ baris: noBaris(i), sebelum: v, selepas: nv });
    if (op.jenis === 'huruf' && ringkas.size < 50) {
      const r = ringkas.get(v);
      if (r) r.bil++; else ringkas.set(v, { selepas: nv, bil: 1 });
    }
  }
  const hasil = { bil, contoh };
  if (op.jenis === 'huruf') hasil.ringkas = [...ringkas.entries()].map(([sebelum, x]) => ({ sebelum, selepas: x.selepas, bil: x.bil }));
  return hasil;
}

function keteranganOp(op) {
  const k = op.kolum === null ? 'semua kolum' : `kolum "${op.kolum}"`;
  switch (op.jenis) {
    case 'pendua': return op.kolum === null ? 'Buang rekod pendua (semua kolum sama), simpan rekod pertama' : `Buang rekod pendua berdasarkan ${k}, simpan rekod pertama`;
    case 'tarikh': return `Seragamkan format tarikh dalam ${k} kepada ${op.format}`;
    case 'ic_sifar': return `Tambah sifar di hadapan IC 11 digit dalam ${k}`;
    case 'ic_format': return `Seragamkan format IC dalam ${k} kepada ${op.format === 'tanpa' ? '900101011234 (tanpa sengkang)' : '900101-01-1234 (dengan sengkang)'}`;
    case 'ruang': return `Buang ruang kosong berlebihan dalam ${k}`;
    case 'huruf': return `Seragamkan huruf besar/kecil dalam ${k} (${{ kerap: 'ejaan paling kerap', besar: 'HURUF BESAR', kecil: 'huruf kecil', tajuk: 'Huruf Tajuk' }[op.gaya]})`;
    default: return op.jenis;
  }
}

function sahkanOp(op) {
  if (!op || typeof op !== 'object') throw ralatPengguna('OP_TIDAK_SAH', 'Pembersihan tidak sah.');
  const bersih = { jenis: op.jenis, kolum: op.kolum ?? null };
  if (op.jenis === 'tarikh') bersih.format = op.format === 'YYYY-MM-DD' ? 'YYYY-MM-DD' : 'DD/MM/YYYY';
  if (op.jenis === 'ic_format') bersih.format = op.format === 'tanpa' ? 'tanpa' : 'sengkang';
  if (op.jenis === 'huruf') bersih.gaya = ['kerap', 'besar', 'kecil', 'tajuk'].includes(op.gaya) ? op.gaya : 'kerap';
  if (!['pendua', 'tarikh', 'ic_sifar', 'ic_format', 'ruang', 'huruf'].includes(bersih.jenis)) throw ralatPengguna('OP_TIDAK_SAH', 'Jenis pembersihan tidak dikenali.');
  if (bersih.jenis !== 'pendua' && bersih.kolum === null) throw ralatPengguna('OP_KOLUM', 'Sila pilih kolum.');
  indeksKolumOp(bersih);
  return bersih;
}

async function previewCleaning({ op }) {
  perluSetAktif();
  const o = sahkanOp(op);
  return { ...previewOp(o), keterangan: keteranganOp(o) };
}

/** Imbas set data aktif dan senaraikan cadangan pembersihan. */
async function imbasCleaning(_, lapor) {
  perluSetAktif();
  const rows = semasa.rows;
  const cadangan = [];
  const tambah = (op, tajuk, nota, pilihan = null) => {
    const pv = previewOp(op);
    if (pv.bil > 0) cadangan.push({ op, tajuk, nota, pilihan, bil: pv.bil, bilKumpulan: pv.bilKumpulan, keterangan: keteranganOp(op) });
  };
  const bilKolum = semasa.kolum.length;

  lapor(5, 'Mencari rekod pendua...');
  tambah({ jenis: 'pendua', kolum: null }, 'Rekod pendua (semua kolum sama)',
    'Rekod yang sama sepenuhnya dalam semua kolum. Rekod pertama disimpan, salinan seterusnya dibuang.');

  const kosong = [];
  const ic = [];
  semasa.kolum.forEach((nama, j) => {
    lapor(10 + (j / bilKolum) * 85, `Memeriksa kolum "${nama}"...`);
    const jenis = semasa.jenis[j];
    // Sel kosong (laporan sahaja)
    let bk = 0;
    for (const r of rows) if (r[j].trim() === '') bk++;
    kosong.push({ kolum: nama, bil: bk, peratus: rows.length ? bk / rows.length * 100 : 0 });

    if (jenis === 'ic') {
      tambah({ jenis: 'pendua', kolum: nama }, `Pendua berdasarkan ${nama}`,
        'Lebih daripada satu rekod mempunyai IC yang sama. Luluskan hanya jika setiap pesakit sepatutnya muncul sekali sahaja (contoh senarai daftar), BUKAN untuk senarai lawatan.');
      tambah({ jenis: 'ic_sifar', kolum: nama }, `IC 11 digit dalam ${nama}`,
        'Sifar di hadapan IC hilang (biasanya kerana disimpan sebagai nombor dalam Excel). UHDE menambah "0" hanya jika hasilnya ialah IC dengan tarikh lahir yang sah.');
      // Format campuran (dengan / tanpa sengkang)
      let dgn = 0, tanpa = 0;
      for (const r of rows) { const t = r[j].trim(); if (icSah(t)) { if (t.includes('-')) dgn++; else tanpa++; } }
      if (dgn && tanpa) {
        const sasaran = dgn >= tanpa ? 'sengkang' : 'tanpa';
        tambah({ jenis: 'ic_format', kolum: nama, format: sasaran }, `Format IC tidak seragam dalam ${nama}`,
          `${nombor_(dgn)} IC dengan sengkang dan ${nombor_(tanpa)} IC tanpa sengkang.`,
          { kunci: 'format', nilai: [['sengkang', '900101-01-1234'], ['tanpa', '900101011234']] });
      }
      // IC yang tidak boleh dibetulkan (laporan sahaja)
      let saintifik = 0, lain = 0;
      const contohBaris = [];
      for (let i = 0; i < rows.length; i++) {
        const t = rows[i][j].trim();
        if (!t || icSah(t)) continue;
        if (/^\d{11}$/.test(t) && icSah('0' + t)) continue;
        if (/^\d{5}-\d{2}-\d{4}$/.test(t) && icSah('0' + t)) continue;
        if (RE_SAINTIFIK.test(t)) saintifik++; else lain++;
        if (contohBaris.length < 10) contohBaris.push(i + 1);
      }
      if (saintifik || lain) ic.push({ kolum: nama, saintifik, lain, contohBaris });
    }
    if (jenis === 'tarikh') {
      const format = {};
      for (const r of rows) { const f = formatTarikh(r[j].trim()); if (f) format[f] = (format[f] || 0) + 1; }
      const senarai = Object.entries(format).sort((a, b) => b[1] - a[1]);
      if (senarai.length > 1) {
        const sasaran = senarai[0][0].startsWith('YYYY') ? 'YYYY-MM-DD' : 'DD/MM/YYYY';
        tambah({ jenis: 'tarikh', kolum: nama, format: sasaran }, `Format tarikh tidak seragam dalam ${nama}`,
          `Ditemui: ${senarai.map(([f, n]) => `${f} (${nombor_(n)})`).join(', ')}. Tarikh seperti 05/03/2026 dibaca sebagai 5 Mac (hari/bulan/tahun, cara Malaysia).`,
          { kunci: 'format', nilai: [['DD/MM/YYYY', 'DD/MM/YYYY (05/03/2026)'], ['YYYY-MM-DD', 'YYYY-MM-DD (2026-03-05)']] });
      }
    }
    tambah({ jenis: 'ruang', kolum: nama }, `Ruang kosong berlebihan dalam ${nama}`,
      'Ruang di awal atau hujung nilai, atau dua ruang berturut-turut. Ini boleh menyebabkan "KK A" dan "KK A " dikira sebagai dua fasiliti berbeza.');
    if (jenis === 'kategori' || jenis === 'teks') {
      const p = semasa.profil[j];
      if (p && p.unikTepat && p.bilUnik <= 2000) {
        tambah({ jenis: 'huruf', kolum: nama, gaya: 'kerap' }, `Huruf besar/kecil tidak seragam dalam ${nama}`,
          'Nilai yang sama ditulis dengan cara berbeza, contohnya "Aktif", "AKTIF" dan "aktif".',
          { kunci: 'gaya', nilai: [['kerap', 'Ikut ejaan paling kerap'], ['besar', 'HURUF BESAR'], ['kecil', 'huruf kecil'], ['tajuk', 'Huruf Tajuk']] });
      }
    }
  });
  lapor(100, 'Siap');
  return {
    cadangan, kosong, ic,
    bilRekod: rows.length, bilRekodAsal: (semasa.rowsAsal || rows).length,
    langkah: (semasa.ops || []).map(o => ({ keterangan: keteranganOp(o), bil: o.bil, masa: o.masa })),
  };
}

function nombor_(n) { return Number(n).toLocaleString('en-MY'); }

/** Selepas data berubah: kira semula profil, kosongkan cache, kira semula tapisan aktif. */
function selepasDataBerubah() {
  semasa.profil = semasa.kolum.map((k, j) => profilKolum(semasa.rows, j, k));
  semasa.cacheUnik = null;
  let tapisanDikira = false;
  if (semasa.tapisan) {
    try {
      const t = susunTapisan(semasa.tapisan.def);
      semasa.tapisan = { ...semasa.tapisan, indeks: jalankanTapisan(t), versi: versiTapisanSeterus++ };
      tapisanDikira = true;
    } catch { semasa.tapisan = null; }
  }
  return tapisanDikira;
}

/** Simpan semula set data aktif (data asal + langkah) dalam IndexedDB. */
async function simpanSemula(lapor) {
  const meta = { ...semasa.meta, bilRekod: semasa.rows.length, dikemaskini: new Date().toISOString() };
  const isi = {
    versi: VERSI_DATA,
    kolum: semasa.kolum, jenis: semasa.jenis, rows: semasa.rowsAsal, ops: semasa.ops, profil: semasa.profilAsal,
    sumber: semasa.sumber, sheetAktif: semasa.sheetAktif, barisHeader: semasa.barisHeader,
    amaranUmum: semasa.amaranUmum, bilBarisKosongDiabai: semasa.bilBarisKosongDiabai,
  };
  lapor(60, 'Menyulit dan menyimpan...');
  const isiSulit = await sulit(pengekod.encode(JSON.stringify(isi)));
  const metaSulit = await sulitJson(meta);
  const db = await bukaDB();
  const tx = db.transaction(['meta', 'isi'], 'readwrite');
  tx.objectStore('isi').put({ id: meta.id, iv: isiSulit.iv, data: isiSulit.data });
  tx.objectStore('meta').put({ id: meta.id, iv: metaSulit.iv, data: metaSulit.data });
  await selesaiTx(tx);
  semasa.meta = meta;
  cacheSetBanding.delete(meta.id);
  return meta;
}

function pastikanLapisan() {
  if (!semasa.rowsAsal) { semasa.rowsAsal = semasa.rows; semasa.profilAsal = semasa.profil; }
  if (!semasa.ops) semasa.ops = [];
}

async function lulusCleaning({ op }, lapor) {
  perluSetAktif();
  pastikanLapisan();
  const o = sahkanOp(op);
  lapor(10, 'Menggunakan perubahan...');
  const { rows, bil } = terapkanOp(semasa.rows, o);
  if (!bil) throw ralatPengguna('TIADA_PERUBAHAN', 'Tiada rekod yang perlu diubah.');
  semasa.rows = rows;
  semasa.ops.push({ ...o, bil, masa: new Date().toISOString() });
  lapor(30, 'Mengemas kini maklumat kolum...');
  const tapisanDikira = selepasDataBerubah();
  const meta = await simpanSemula(lapor);
  lapor(100, 'Siap');
  return { bil, meta, keterangan: keteranganOp(o), tapisanDikira };
}

async function batalCleaning({ semua }, lapor) {
  perluSetAktif();
  pastikanLapisan();
  if (!semasa.ops.length) throw ralatPengguna('TIADA_LANGKAH', 'Tiada perubahan untuk dibatalkan.');
  if (semua) semasa.ops = [];
  else semasa.ops.pop();
  lapor(20, 'Membina semula data daripada data asal...');
  semasa.rows = terapkanSemuaOps(semasa.rowsAsal, semasa.ops);
  const tapisanDikira = selepasDataBerubah();
  const meta = await simpanSemula(lapor);
  lapor(100, 'Siap');
  return { meta, tapisanDikira };
}

// ======================= FASA 6: DATA ANALYTICS =======================
// Semua pengiraan analitik dibuat di sini, atas data semasa (selepas pembersihan).
// Jika pengguna memilih "guna tapisan aktif", hanya rekod dalam tapisan aktif dikira.

const HAD_KUMPULAN = 1000;       // had kumpulan yang dipulangkan untuk satu jadual
const NAMA_BULAN = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogo', 'Sep', 'Okt', 'Nov', 'Dis'];
const LABEL_KOSONG = '(kosong)';
const LABEL_TARIKH_SALAH = '(tarikh tidak dikenali)';
const LABEL_BUKAN_NOMBOR = '(bukan nombor)';

/** Senarai nombor baris yang dianalisis: semua rekod, atau rekod dalam tapisan aktif. */
function indeksAnalitik(gunaTapisan) {
  if (gunaTapisan && semasa.tapisan) return semasa.tapisan.indeks;
  return null; // null = semua rekod
}

function untukSetiap(indeks, f) {
  const rows = semasa.rows;
  if (indeks) { for (let n = 0; n < indeks.length; n++) f(rows[indeks[n]]); }
  else { for (let i = 0; i < rows.length; i++) f(rows[i]); }
}

function cariKolum(nama, tempat = 'Kolum') {
  const j = semasa.kolum.indexOf(nama);
  if (j < 0) throw ralatPengguna('ANALITIK_KOLUM', `${tempat}: sila pilih kolum yang wujud dalam set data ini.`);
  return j;
}

/** Tarikh teks -> {y, m, d} yang sah, atau null. */
function bahagianTarikh(t) {
  const v = nilaiTarikh(String(t).trim());
  if (Number.isNaN(v)) return null;
  const n = Math.floor(v);
  const y = Math.floor(n / 1e4), m = Math.floor(n / 100) % 100, d = n % 100;
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1000) return null;
  return { y, m, d };
}

const pad2 = (n) => String(n).padStart(2, '0');

function formatAngka(x, perpuluhan = 2) {
  if (!Number.isFinite(x)) return '-';
  const bulat = Math.abs(x - Math.round(x)) < 1e-9;
  return x.toLocaleString('en-MY', { minimumFractionDigits: bulat ? 0 : Math.min(perpuluhan, 2), maximumFractionDigits: bulat ? 0 : perpuluhan });
}

async function analitikKonteks({ gunaTapisan = true }) {
  perluSetAktif();
  const indeks = indeksAnalitik(gunaTapisan);
  return {
    meta: semasa.meta, kolum: semasa.kolum, jenis: semasa.jenis,
    bilRekod: indeks ? indeks.length : semasa.rows.length,
    bilSemua: semasa.rows.length,
    adaTapisan: !!semasa.tapisan,
    tapisan: semasa.tapisan ? semasa.tapisan.ringkasan : null,
    bilTapisan: semasa.tapisan ? semasa.tapisan.indeks.length : null,
    bilLangkahCleaning: (semasa.ops || []).length,
  };
}

const FUNGSI_ANALITIK = {
  count: 'Bilangan rekod (COUNT)',
  counta: 'Bilangan sel berisi (COUNTA)',
  unik: 'Bilangan nilai unik',
  sum: 'Jumlah (SUM)',
  avg: 'Purata (AVERAGE)',
  min: 'Minimum (MIN)',
  max: 'Maksimum (MAX)',
  countif: 'Kira bersyarat (COUNTIF)',
  countifs: 'Kira beberapa syarat (COUNTIFS)',
  peratus: 'Peratus rekod memenuhi syarat',
};

/** Bina fungsi syarat (semua mesti benar) daripada senarai syarat, guna enjin Smart Filter. */
function binaSyaratAnalitik(syarat) {
  if (!Array.isArray(syarat) || !syarat.length) throw ralatPengguna('ANALITIK_SYARAT', 'Tambah sekurang-kurangnya satu syarat.');
  const t = susunTapisan({ gabung: 'dan', kumpulan: [{ gabung: 'dan', syarat }] });
  const fungsi = t.kumpulan[0].fungsi;
  return { uji: (r) => { for (const f of fungsi) if (!f(r)) return false; return true; }, ringkasan: t.ringkasan };
}

async function analitikKira({ fungsi, kolum, syarat, gunaTapisan = true }) {
  perluSetAktif();
  if (!FUNGSI_ANALITIK[fungsi]) throw ralatPengguna('ANALITIK_FUNGSI', 'Sila pilih jenis pengiraan.');
  const indeks = indeksAnalitik(gunaTapisan);
  const asas = indeks ? indeks.length : semasa.rows.length;
  const hasil = { fungsi, label: FUNGSI_ANALITIK[fungsi], asas, kolum: kolum || null };

  if (fungsi === 'count') {
    hasil.nilai = asas; hasil.papar = nombor_(asas);
    return hasil;
  }
  if (fungsi === 'countif' || fungsi === 'countifs' || fungsi === 'peratus') {
    if (fungsi === 'countif' && Array.isArray(syarat) && syarat.length > 1) syarat = syarat.slice(0, 1);
    const s = binaSyaratAnalitik(syarat);
    let bil = 0;
    untukSetiap(indeks, (r) => { if (s.uji(r)) bil++; });
    hasil.syarat = s.ringkasan;
    hasil.bil = bil;
    if (fungsi === 'peratus') {
      hasil.nilai = asas ? (bil / asas) * 100 : 0;
      hasil.papar = asas ? formatAngka(hasil.nilai, 1) + '%' : '-';
      hasil.nota = `${nombor_(bil)} daripada ${nombor_(asas)} rekod`;
    } else {
      hasil.nilai = bil; hasil.papar = nombor_(bil);
      hasil.nota = asas ? `${formatAngka((bil / asas) * 100, 1)}% daripada ${nombor_(asas)} rekod` : '';
    }
    return hasil;
  }

  const j = cariKolum(kolum);
  const jenis = semasa.jenis[j];
  if (fungsi === 'counta' || fungsi === 'unik') {
    let bil = 0; const unik = new Set();
    untukSetiap(indeks, (r) => { const v = r[j].trim(); if (v !== '') { bil++; if (fungsi === 'unik') unik.add(v); } });
    hasil.nilai = fungsi === 'unik' ? unik.size : bil;
    hasil.papar = nombor_(hasil.nilai);
    hasil.nota = fungsi === 'counta' ? `${nombor_(asas - bil)} sel kosong` : `daripada ${nombor_(bil)} sel berisi`;
    return hasil;
  }

  // MIN / MAX boleh untuk tarikh; SUM / AVERAGE hanya untuk nombor
  if (jenis === 'tarikh' && (fungsi === 'min' || fungsi === 'max')) {
    let terbaik = NaN, teks = '', bil = 0, salah = 0;
    untukSetiap(indeks, (r) => {
      const t = r[j].trim();
      if (t === '') return;
      const b = bahagianTarikh(t);
      if (!b) { salah++; return; }
      const v = b.y * 1e4 + b.m * 100 + b.d;
      bil++;
      if (Number.isNaN(terbaik) || (fungsi === 'min' ? v < terbaik : v > terbaik)) { terbaik = v; teks = `${pad2(b.d)}/${pad2(b.m)}/${b.y}`; }
    });
    hasil.nilai = terbaik; hasil.papar = bil ? teks : '-';
    hasil.bilDigunakan = bil; hasil.bilDiabai = salah;
    hasil.nota = `daripada ${nombor_(bil)} tarikh` + (salah ? `; ${nombor_(salah)} tidak dikenali` : '');
    return hasil;
  }
  if (jenis !== 'nombor') {
    throw ralatPengguna('ANALITIK_JENIS', `"${FUNGSI_ANALITIK[fungsi]}" hanya untuk kolum nombor${fungsi === 'min' || fungsi === 'max' ? ' atau tarikh' : ''}. Kolum "${kolum}" berjenis ${jenis}. Tukar jenis kolum di Data Import jika perlu.`);
  }
  let bil = 0, salah = 0, jum = 0, mn = Infinity, mx = -Infinity;
  untukSetiap(indeks, (r) => {
    const t = r[j];
    if (t.trim() === '') return;
    const x = keNombor(t);
    if (Number.isNaN(x)) { salah++; return; }
    bil++; jum += x;
    if (x < mn) mn = x;
    if (x > mx) mx = x;
  });
  const nilai = { sum: jum, avg: bil ? jum / bil : NaN, min: bil ? mn : NaN, max: bil ? mx : NaN }[fungsi];
  hasil.nilai = Number.isFinite(nilai) ? nilai : null;
  hasil.papar = bil ? formatAngka(nilai, 2) : '-';
  hasil.bilDigunakan = bil; hasil.bilDiabai = salah;
  hasil.nota = `daripada ${nombor_(bil)} nilai nombor` + (salah ? `; ${nombor_(salah)} bukan nombor diabaikan` : '') + (asas - bil - salah ? `; ${nombor_(asas - bil - salah)} kosong` : '');
  return hasil;
}

/**
 * Pembina kunci kumpulan bagi satu kolum.
 * tetapan: { kolum, tempoh: 'hari'|'bulan'|'suku'|'tahun' (tarikh), julat: lebar julat (nombor, pilihan) }
 * Pulangkan { kunci(r) -> string, susunTetap: true jika susunan semula jadi (masa/julat), banding, isiJurang }
 */
function pembinaKunci(tetapan, tempat) {
  const j = cariKolum(tetapan && tetapan.kolum, tempat);
  const jenis = semasa.jenis[j];
  if (jenis === 'tarikh') {
    const tempoh = ['hari', 'bulan', 'suku', 'tahun'].includes(tetapan.tempoh) ? tetapan.tempoh : 'bulan';
    const kunci = (r) => {
      const t = r[j].trim();
      if (t === '') return LABEL_KOSONG;
      const b = bahagianTarikh(t);
      if (!b) return LABEL_TARIKH_SALAH;
      if (tempoh === 'hari') return `${b.y}-${pad2(b.m)}-${pad2(b.d)}`;
      if (tempoh === 'bulan') return `${b.y}-${pad2(b.m)}`;
      if (tempoh === 'suku') return `${b.y}-S${Math.ceil(b.m / 3)}`;
      return String(b.y);
    };
    return { j, jenis, kunci, masa: true, tempoh, label: (k) => labelMasa(k, tempoh), isiJurang: (ks) => isiJurangMasa(ks, tempoh) };
  }
  const julat = Number(tetapan.julat);
  if (jenis === 'nombor' && Number.isFinite(julat) && julat > 0) {
    const kunci = (r) => {
      const t = r[j].trim();
      if (t === '') return LABEL_KOSONG;
      const x = keNombor(t);
      if (Number.isNaN(x)) return LABEL_BUKAN_NOMBOR;
      return String(Math.floor(x / julat + 1e-9) * julat);
    };
    const label = (k) => {
      const a = Number(k);
      if (Number.isNaN(a) || k === '') return k;
      return `${formatAngka(a, 4)} hingga < ${formatAngka(a + julat, 4)}`;
    };
    return { j, jenis, kunci, julat, label, banding: (a, b) => Number(a) - Number(b) };
  }
  return { j, jenis, kunci: (r) => { const v = r[j].trim(); return v === '' ? LABEL_KOSONG : v; }, label: (k) => k };
}

function labelMasa(k, tempoh) {
  if (k === LABEL_KOSONG || k === LABEL_TARIKH_SALAH) return k;
  if (tempoh === 'hari') { const [y, m, d] = k.split('-'); return `${d}/${m}/${y}`; }
  if (tempoh === 'bulan') { const [y, m] = k.split('-'); return `${NAMA_BULAN[+m - 1]} ${y}`; }
  if (tempoh === 'suku') { const [y, s] = k.split('-'); return `${s.replace('S', 'Suku ')} ${y}`; }
  return k;
}

/** Isi tempoh yang tiada rekod (contoh bulan tanpa data) supaya carta garis tidak mengelirukan. */
function isiJurangMasa(kunciAda, tempoh) {
  const sah = kunciAda.filter(k => k !== LABEL_KOSONG && k !== LABEL_TARIKH_SALAH).sort();
  if (sah.length < 2) return sah;
  const keNo = (k) => {
    if (tempoh === 'tahun') return +k;
    if (tempoh === 'bulan') { const [y, m] = k.split('-'); return +y * 12 + (+m - 1); }
    if (tempoh === 'suku') { const [y, s] = k.split('-S'); return +y * 4 + (+s - 1); }
    return Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10)) / 864e5;
  };
  const dariNo = (n) => {
    if (tempoh === 'tahun') return String(n);
    if (tempoh === 'bulan') return `${Math.floor(n / 12)}-${pad2(n % 12 + 1)}`;
    if (tempoh === 'suku') return `${Math.floor(n / 4)}-S${n % 4 + 1}`;
    const d = new Date(n * 864e5);
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
  };
  const a = keNo(sah[0]), b = keNo(sah[sah.length - 1]);
  if (b - a + 1 > HAD_KUMPULAN) return sah; // terlalu panjang: tidak diisi
  const keluar = [];
  for (let n = a; n <= b; n++) keluar.push(dariNo(n));
  return keluar;
}

function susunKunci(kira, pk, susun) {
  const istimewa = (k) => k === LABEL_KOSONG || k === LABEL_TARIKH_SALAH || k === LABEL_BUKAN_NOMBOR;
  let kunci;
  if (pk.masa) kunci = pk.isiJurang([...kira.keys()]);
  else kunci = [...kira.keys()].filter(k => !istimewa(k));
  if (!pk.masa) {
    if (susun === 'label') kunci.sort(pk.banding || ((a, b) => pengumpul.compare(a, b)));
    else if (pk.julat && susun !== 'bil') kunci.sort(pk.banding);
    else kunci.sort((a, b) => (kira.get(b) - kira.get(a)) || pengumpul.compare(a, b));
  }
  // Kumpulan istimewa (kosong / tidak dikenali) sentiasa di hujung
  for (const k of [LABEL_BUKAN_NOMBOR, LABEL_TARIKH_SALAH, LABEL_KOSONG]) if (kira.has(k)) kunci.push(k);
  return kunci;
}

/**
 * Kumpulan (group by): bilangan rekod bagi setiap nilai/tempoh, dengan pilihan ukuran nombor.
 * ukuran: { fungsi: 'count'|'sum'|'avg'|'min'|'max', kolum }
 */
async function analitikKumpulan({ kumpulan, ukuran = { fungsi: 'count' }, susun = 'bil', had = 20, gunaTapisan = true }, lapor) {
  perluSetAktif();
  const pk = pembinaKunci(kumpulan, 'Kumpulkan ikut');
  const indeks = indeksAnalitik(gunaTapisan);
  const asas = indeks ? indeks.length : semasa.rows.length;
  let ju = -1;
  const fungsiUkuran = ukuran && ukuran.fungsi && ukuran.fungsi !== 'count' ? ukuran.fungsi : 'count';
  if (fungsiUkuran !== 'count') {
    if (!['sum', 'avg', 'min', 'max'].includes(fungsiUkuran)) throw ralatPengguna('ANALITIK_UKURAN', 'Ukuran tidak sah.');
    ju = cariKolum(ukuran.kolum, 'Kolum ukuran');
    if (semasa.jenis[ju] !== 'nombor') throw ralatPengguna('ANALITIK_JENIS', `Kolum ukuran "${ukuran.kolum}" mesti berjenis nombor.`);
  }
  lapor(20, 'Mengira kumpulan...');
  const kira = new Map();
  const ukur = new Map(); // kunci -> { bil, jum, mn, mx }
  untukSetiap(indeks, (r) => {
    const k = pk.kunci(r);
    kira.set(k, (kira.get(k) || 0) + 1);
    if (ju >= 0) {
      const x = keNombor(r[ju]);
      if (Number.isNaN(x)) return;
      let u = ukur.get(k);
      if (!u) { u = { bil: 0, jum: 0, mn: Infinity, mx: -Infinity }; ukur.set(k, u); }
      u.bil++; u.jum += x; if (x < u.mn) u.mn = x; if (x > u.mx) u.mx = x;
    }
  });
  lapor(70, 'Menyusun hasil...');
  const kunci = susunKunci(kira, pk, susun);
  const nilaiUkur = (u) => {
    if (!u || !u.bil) return null;
    return { sum: u.jum, avg: u.jum / u.bil, min: u.mn, max: u.mx }[fungsiUkuran];
  };
  const bilKumpulan = kunci.filter(k => (kira.get(k) || 0) > 0).length;
  const hadSebenar = pk.masa || pk.julat ? HAD_KUMPULAN : Math.max(1, Math.min(Number(had) || 20, HAD_KUMPULAN));
  const papar = kunci.slice(0, hadSebenar);
  const baki = kunci.slice(hadSebenar);
  const baris = papar.map(k => {
    const bil = kira.get(k) || 0;
    return { kunci: k, label: pk.label(k), bil, peratus: asas ? (bil / asas) * 100 : 0, nilai: ju >= 0 ? nilaiUkur(ukur.get(k)) : null, istimewa: k === LABEL_KOSONG || k === LABEL_TARIKH_SALAH || k === LABEL_BUKAN_NOMBOR };
  });
  let lain = null;
  if (baki.length) {
    const u = { bil: 0, jum: 0, mn: Infinity, mx: -Infinity };
    let bil = 0;
    for (const k of baki) {
      bil += kira.get(k) || 0;
      const x = ukur.get(k);
      if (x) { u.bil += x.bil; u.jum += x.jum; u.mn = Math.min(u.mn, x.mn); u.mx = Math.max(u.mx, x.mx); }
    }
    lain = { label: `Lain-lain (${nombor_(baki.length)} nilai)`, bil, peratus: asas ? (bil / asas) * 100 : 0, nilai: ju >= 0 ? nilaiUkur(u) : null, bilKumpulan: baki.length };
  }
  let ukurSemua = null;
  if (ju >= 0) {
    const u = { bil: 0, jum: 0, mn: Infinity, mx: -Infinity };
    for (const x of ukur.values()) { u.bil += x.bil; u.jum += x.jum; u.mn = Math.min(u.mn, x.mn); u.mx = Math.max(u.mx, x.mx); }
    ukurSemua = nilaiUkur(u);
  }
  lapor(100, 'Siap');
  return {
    kolum: kumpulan.kolum, jenisKolum: pk.jenis, tempoh: pk.tempoh || null, julat: pk.julat || null, masa: !!pk.masa,
    ukuran: { fungsi: fungsiUkuran, kolum: ju >= 0 ? ukuran.kolum : null, label: fungsiUkuran === 'count' ? 'Bilangan rekod' : `${FUNGSI_ANALITIK[fungsiUkuran].replace(/ \(.*\)$/, '')} ${ukuran.kolum}` },
    baris, lain, asas, bilKumpulan, ukurSemua,
    terpotong: (pk.masa || pk.julat) && kunci.length > HAD_KUMPULAN,
  };
}

/**
 * Jadual silang (cross-tab): bilangan rekod bagi setiap pasangan nilai baris x nilai lajur.
 * Lajur dihadkan (lebihan digabung sebagai "Lain-lain") supaya carta kekal boleh dibaca.
 */
async function analitikSilang({ baris, lajur, hadBaris = 30, hadLajur = 7, gunaTapisan = true }, lapor) {
  perluSetAktif();
  const pb = pembinaKunci(baris, 'Baris');
  const pl = pembinaKunci(lajur, 'Lajur');
  if (pb.j === pl.j && !(pb.masa && pl.masa)) throw ralatPengguna('ANALITIK_SAMA', 'Pilih dua kolum yang berbeza untuk baris dan lajur.');
  const indeks = indeksAnalitik(gunaTapisan);
  const asas = indeks ? indeks.length : semasa.rows.length;
  lapor(20, 'Mengira jadual silang...');
  const kiraB = new Map(), kiraL = new Map(), sel = new Map();
  untukSetiap(indeks, (r) => {
    const kb = pb.kunci(r), kl = pl.kunci(r);
    kiraB.set(kb, (kiraB.get(kb) || 0) + 1);
    kiraL.set(kl, (kiraL.get(kl) || 0) + 1);
    let m = sel.get(kb);
    if (!m) { m = new Map(); sel.set(kb, m); }
    m.set(kl, (m.get(kl) || 0) + 1);
  });
  lapor(70, 'Menyusun hasil...');
  const kunciB = susunKunci(kiraB, pb, pb.masa || pb.julat ? 'label' : 'bil');
  const kunciL = susunKunci(kiraL, pl, pl.masa || pl.julat ? 'label' : 'bil');
  const hB = Math.max(1, Math.min(Number(hadBaris) || 30, 200));
  const hL = Math.max(1, Math.min(Number(hadLajur) || 7, 20));
  // Lajur: simpan hL yang paling besar (atau ikut masa), selebihnya "Lain-lain"
  let lajurPapar = kunciL, lajurLain = [];
  if (kunciL.length > hL) {
    if (pl.masa || pl.julat) { lajurPapar = kunciL.slice(0, hL); lajurLain = kunciL.slice(hL); }
    else {
      const ikutBil = [...kunciL].sort((a, b) => (kiraL.get(b) || 0) - (kiraL.get(a) || 0));
      const pilih = new Set(ikutBil.slice(0, hL));
      lajurPapar = kunciL.filter(k => pilih.has(k));
      lajurLain = kunciL.filter(k => !pilih.has(k));
    }
  }
  let barisPapar = kunciB, barisLain = [];
  if (kunciB.length > hB) { barisPapar = kunciB.slice(0, hB); barisLain = kunciB.slice(hB); }

  const nilaiSel = (kb, senaraiKl) => { const m = sel.get(kb); if (!m) return 0; let s = 0; for (const k of senaraiKl) s += m.get(k) || 0; return s; };
  const binaBaris = (kb) => {
    const isi = lajurPapar.map(kl => (sel.get(kb) && sel.get(kb).get(kl)) || 0);
    if (lajurLain.length) isi.push(nilaiSel(kb, lajurLain));
    return isi;
  };
  const jadual = barisPapar.map(kb => ({ label: pb.label(kb), isi: binaBaris(kb), jumlah: kiraB.get(kb) || 0 }));
  if (barisLain.length) {
    const isi = new Array(lajurPapar.length + (lajurLain.length ? 1 : 0)).fill(0);
    let jumlah = 0;
    for (const kb of barisLain) { binaBaris(kb).forEach((v, i) => { isi[i] += v; }); jumlah += kiraB.get(kb) || 0; }
    jadual.push({ label: `Lain-lain (${nombor_(barisLain.length)} nilai)`, isi, jumlah, lain: true });
  }
  const labelLajur = lajurPapar.map(k => pl.label(k));
  const jumlahLajur = lajurPapar.map(k => kiraL.get(k) || 0);
  if (lajurLain.length) {
    labelLajur.push(`Lain-lain (${nombor_(lajurLain.length)} nilai)`);
    jumlahLajur.push(lajurLain.reduce((s, k) => s + (kiraL.get(k) || 0), 0));
  }
  lapor(100, 'Siap');
  return {
    kolumBaris: baris.kolum, kolumLajur: lajur.kolum,
    labelLajur, jumlahLajur, adaLajurLain: lajurLain.length > 0,
    baris: jadual, jumlah: asas,
    bilNilaiBaris: kunciB.length, bilNilaiLajur: kunciL.length,
  };
}

ARAHAN.analitikKonteks = analitikKonteks;
ARAHAN.analitikKira = analitikKira;
ARAHAN.analitikKumpulan = analitikKumpulan;
ARAHAN.analitikSilang = analitikSilang;

// ======================= FASA 7: DATA COMPARISON =======================
// Banding dua set data tersimpan (A = asas/lama, B = baharu) menggunakan kolum kunci padanan.
// Data yang dibandingkan ialah data selepas pembersihan. Tiada data asal diubah.

let perbandingan = null;               // hasil perbandingan terakhir (untuk paparan halaman)
const cacheSetBanding = new Map();     // id -> { meta, kolum, jenis, rows } (hanya set bukan aktif)
const HAD_CACHE_BANDING = 2;

/** Baca satu set data tersimpan (dengan langkah pembersihan) tanpa menukar set data aktif. */
async function bacaSetBanding(id, lapor, mula, akhir) {
  if (semasa && semasa.meta && semasa.meta.id === id && semasa.rows) {
    return { meta: semasa.meta, kolum: semasa.kolum, jenis: semasa.jenis, rows: semasa.rows };
  }
  if (cacheSetBanding.has(id)) return cacheSetBanding.get(id);
  lapor(mula, 'Membaca dan menyahsulit set data...');
  const [rMeta, rIsi] = await Promise.all([dbDapat('meta', id), dbDapat('isi', id)]);
  if (!rMeta || !rIsi) throw ralatPengguna('TIADA_SET', 'Set data tidak dijumpai. Mungkin telah dipadam.');
  const meta = await nyahsulitJson(rMeta);
  const isi = JSON.parse(penyahkod.decode(await nyahsulit(rIsi)));
  let rows = isi.rows;
  if (isi.ops && isi.ops.length) {
    lapor(Math.round((mula + akhir) / 2), 'Menggunakan langkah pembersihan...');
    rows = terapkanSemuaOps(isi.rows, isi.ops, isi.kolum);
  }
  const set = { meta, kolum: isi.kolum, jenis: isi.jenis, rows };
  while (cacheSetBanding.size >= HAD_CACHE_BANDING) cacheSetBanding.delete(cacheSetBanding.keys().next().value);
  cacheSetBanding.set(id, set);
  return set;
}

async function bacaDuaSet(idA, idB, lapor) {
  perluKunci();
  if (!idA || !idB) throw ralatPengguna('BANDING_PILIH', 'Pilih dua set data.');
  if (idA === idB) throw ralatPengguna('BANDING_SAMA', 'Pilih dua set data yang berbeza.');
  const a = await bacaSetBanding(idA, lapor, 5, 30);
  const b = await bacaSetBanding(idB, lapor, 35, 60);
  return { a, b };
}

/** Langkah 1: senarai kolum sepunya, kolum yang hanya ada dalam satu set, dan cadangan kunci. */
async function bandingKolum({ idA, idB }, lapor) {
  const { a, b } = await bacaDuaSet(idA, idB, lapor);
  lapor(70, 'Menyemak kolum...');
  const setB = new Set(b.kolum);
  const sepunya = a.kolum.filter(k => setB.has(k));
  const hanyaA = a.kolum.filter(k => !setB.has(k));
  const setA = new Set(a.kolum);
  const hanyaB = b.kolum.filter(k => !setA.has(k));
  const keunikan = (set, nama) => {
    const j = set.kolum.indexOf(nama);
    const u = new Set();
    let kosong = 0;
    for (const r of set.rows) { const v = r[j].trim(); if (v === '') kosong++; else u.add(v); }
    const berisi = set.rows.length - kosong;
    return { unik: u.size, berisi, peratusUnik: berisi ? (u.size / berisi) * 100 : 0 };
  };
  const info = sepunya.map(nama => {
    const ua = keunikan(a, nama), ub = keunikan(b, nama);
    return {
      nama, jenisA: a.jenis[a.kolum.indexOf(nama)], jenisB: b.jenis[b.kolum.indexOf(nama)],
      unikA: ua.peratusUnik, unikB: ub.peratusUnik,
    };
  });
  // Cadangan kunci: kolum IC dahulu, kemudian kolum yang hampir unik dalam kedua-dua set
  const calon = info.filter(x => Math.min(x.unikA, x.unikB) >= 95)
    .sort((x, y) => ((y.jenisA === 'ic') - (x.jenisA === 'ic')) || (Math.min(y.unikA, y.unikB) - Math.min(x.unikA, x.unikB)));
  const ic = info.find(x => x.jenisA === 'ic' || x.jenisB === 'ic');
  const cadanganKunci = ic ? [ic.nama] : (calon[0] ? [calon[0].nama] : []);
  lapor(100, 'Siap');
  return {
    a: { meta: a.meta, bilRekod: a.rows.length, bilKolum: a.kolum.length },
    b: { meta: b.meta, bilRekod: b.rows.length, bilKolum: b.kolum.length },
    sepunya: info, hanyaA, hanyaB, cadanganKunci,
  };
}

function normalTeks(v, abaikanHuruf) {
  const t = String(v).replace(/\s+/g, ' ').trim();
  return abaikanHuruf ? t.toLowerCase() : t;
}

/** Langkah 2: jalankan perbandingan. */
async function bandingJalan({ idA, idB, kunci: kolumKunci, kolumBanding, abaikanHuruf = false, abaikanSengkangIc = true, abaikanFormat = true }, lapor) {
  const { a, b } = await bacaDuaSet(idA, idB, lapor);
  if (!Array.isArray(kolumKunci) || !kolumKunci.length) throw ralatPengguna('BANDING_KUNCI', 'Pilih sekurang-kurangnya satu kolum kunci padanan (contoh No KP).');
  const jA = kolumKunci.map(n => a.kolum.indexOf(n));
  const jB = kolumKunci.map(n => b.kolum.indexOf(n));
  if (jA.includes(-1) || jB.includes(-1)) throw ralatPengguna('BANDING_KUNCI', 'Kolum kunci mesti wujud dalam kedua-dua set data.');
  const banding = (Array.isArray(kolumBanding) ? kolumBanding : [])
    .filter(n => !kolumKunci.includes(n) && a.kolum.includes(n) && b.kolum.includes(n))
    .map(n => {
      const ja = a.kolum.indexOf(n), jb = b.kolum.indexOf(n);
      return { nama: n, ja, jb, nombor: a.jenis[ja] === 'nombor' && b.jenis[jb] === 'nombor', tarikh: a.jenis[ja] === 'tarikh' || b.jenis[jb] === 'tarikh' };
    });

  const icKunci = kolumKunci.map((n, i) => a.jenis[jA[i]] === 'ic' || b.jenis[jB[i]] === 'ic');
  const binaKunci = (r, js) => {
    let kosongSemua = true;
    const bahagian = js.map((j, i) => {
      let t = normalTeks(r[j], abaikanHuruf);
      if (icKunci[i] && abaikanSengkangIc) t = t.replace(/[-\s]/g, '');
      if (t !== '') kosongSemua = false;
      return t;
    });
    return kosongSemua ? null : bahagian.join('\u0001');
  };

  const indeksKunci = (set, js, mula) => {
    const peta = new Map(); // kunci -> nombor baris pertama, atau -1 jika pendua
    const pendua = new Map(); // kunci -> senarai baris
    const kosong = [];
    for (let i = 0; i < set.rows.length; i++) {
      if (i % 20000 === 0) lapor(mula + Math.round((i / set.rows.length) * 10), 'Membina indeks kunci...');
      const k = binaKunci(set.rows[i], js);
      if (k === null) { kosong.push(i); continue; }
      if (!peta.has(k)) { peta.set(k, i); continue; }
      const sedia = peta.get(k);
      if (sedia !== -1) { pendua.set(k, [sedia, i]); peta.set(k, -1); }
      else pendua.get(k).push(i);
    }
    return { peta, pendua, kosong };
  };
  const iA = indeksKunci(a, jA, 62);
  const iB = indeksKunci(b, jB, 72);

  const samaNilai = (va, vb, c) => {
    const ta = normalTeks(va, abaikanHuruf), tb = normalTeks(vb, abaikanHuruf);
    if (ta === tb) return true;
    if (!abaikanFormat || ta === '' || tb === '') return false;
    if (c.nombor) { const x = keNombor(ta), y = keNombor(tb); if (!Number.isNaN(x) && !Number.isNaN(y)) return x === y; }
    if (c.tarikh) {
      const x = bahagianTarikh(ta), y = bahagianTarikh(tb);
      if (x && y) return x.y === y.y && x.m === y.m && x.d === y.d;
    }
    return false;
  };

  lapor(82, 'Membandingkan rekod...');
  const sama = [], berubah = [], hanyaA = [], hanyaB = [];
  const ubahKolum = new Array(banding.length).fill(0);
  const sel = []; // { a, b, c } setiap sel yang berubah
  for (const [k, ia] of iA.peta) {
    if (ia === -1) continue; // kunci pendua dalam A: tidak dibandingkan
    if (!iB.peta.has(k)) { if (!iB.pendua.has(k)) hanyaA.push(ia); continue; }
    const ib = iB.peta.get(k);
    if (ib === -1) continue; // kunci pendua dalam B
    const ra = a.rows[ia], rb = b.rows[ib];
    let ada = false;
    for (let c = 0; c < banding.length; c++) {
      const cb = banding[c];
      if (!samaNilai(ra[cb.ja], rb[cb.jb], cb)) { ada = true; ubahKolum[c]++; sel.push({ a: ia, b: ib, c }); }
    }
    (ada ? berubah : sama).push([ia, ib]);
  }
  for (const [k, ib] of iB.peta) {
    if (ib === -1) continue;
    if (!iA.peta.has(k) && !iA.pendua.has(k)) hanyaB.push(ib);
  }
  hanyaA.sort((x, y) => x - y); hanyaB.sort((x, y) => x - y);
  berubah.sort((x, y) => x[1] - y[1]); sama.sort((x, y) => x[1] - y[1]);
  sel.sort((x, y) => (x.b - y.b) || (x.c - y.c));

  // Rekod dengan kunci pendua (dalam A atau B): disenaraikan untuk semakan, tidak dibandingkan
  const pendua = [];
  const kunciPendua = new Set([...iA.pendua.keys(), ...iB.pendua.keys()]);
  for (const k of kunciPendua) {
    for (const i of (iA.pendua.get(k) || (iA.peta.has(k) ? [iA.peta.get(k)] : []))) pendua.push({ set: 'A', i, k });
    for (const i of (iB.pendua.get(k) || (iB.peta.has(k) ? [iB.peta.get(k)] : []))) pendua.push({ set: 'B', i, k });
  }
  pendua.sort((x, y) => (x.k < y.k ? -1 : x.k > y.k ? 1 : 0) || (x.set < y.set ? -1 : x.set > y.set ? 1 : 0) || x.i - y.i);
  const kosong = [...iA.kosong.map(i => ({ set: 'A', i })), ...iB.kosong.map(i => ({ set: 'B', i }))];

  perbandingan = {
    a, b, kolumKunci, banding, sama, berubah, hanyaA, hanyaB, sel, pendua, kosong,
    tetapan: { abaikanHuruf, abaikanSengkangIc, abaikanFormat },
  };
  lapor(100, 'Siap');
  return ringkasanBanding();
}

function ringkasanBanding() {
  const p = perbandingan;
  const penduaA = p.pendua.filter(x => x.set === 'A').length;
  const penduaB = p.pendua.filter(x => x.set === 'B').length;
  return {
    a: { meta: p.a.meta, bilRekod: p.a.rows.length, kolum: p.a.kolum },
    b: { meta: p.b.meta, bilRekod: p.b.rows.length, kolum: p.b.kolum },
    kolumKunci: p.kolumKunci, kolumBanding: p.banding.map(c => c.nama),
    bil: {
      padan: p.sama.length + p.berubah.length, sama: p.sama.length, berubah: p.berubah.length,
      hanyaA: p.hanyaA.length, hanyaB: p.hanyaB.length,
      sel: p.sel.length, penduaA, penduaB,
      kunciPendua: new Set(p.pendua.map(x => x.k)).size,
      kosongA: p.kosong.filter(x => x.set === 'A').length, kosongB: p.kosong.filter(x => x.set === 'B').length,
    },
    ubahKolum: p.banding.map((c, i) => ({ kolum: c.nama, bil: p.sel.filter(s => s.c === i).length })).filter(x => x.bil > 0).sort((x, y) => y.bil - x.bil),
    tetapan: p.tetapan,
  };
}

/** Satu halaman hasil bagi satu kategori. Nombor baris = kedudukan rekod dalam set data (bermula 1). */
async function bandingHalaman({ kategori, halaman = 1, saiz = 100, kolum = null }) {
  perluKunci();
  const p = perbandingan;
  if (!p) throw ralatPengguna('BANDING_TIADA', 'Tiada hasil perbandingan. Sila jalankan perbandingan semula.');
  saiz = Math.max(10, Math.min(Number(saiz) || 100, 500));
  const kunciPapar = (set, i) => p.kolumKunci.map(n => set.rows[i][set.kolum.indexOf(n)]).join(' | ');
  let senarai, kepala, bina;
  switch (kategori) {
    case 'hanyaA':
      senarai = p.hanyaA; kepala = ['Baris A', ...p.a.kolum];
      bina = (i) => [String(i + 1), ...p.a.rows[i]];
      break;
    case 'hanyaB':
      senarai = p.hanyaB; kepala = ['Baris B', ...p.b.kolum];
      bina = (i) => [String(i + 1), ...p.b.rows[i]];
      break;
    case 'sama':
      senarai = p.sama; kepala = ['Baris A', 'Baris B', ...p.b.kolum];
      bina = ([ia, ib]) => [String(ia + 1), String(ib + 1), ...p.b.rows[ib]];
      break;
    case 'berubah': {
      const c = kolum ? p.banding.findIndex(x => x.nama === kolum) : -1;
      senarai = c >= 0 ? p.sel.filter(s => s.c === c) : p.sel;
      kepala = ['Baris A', 'Baris B', `Kunci (${p.kolumKunci.join(' + ')})`, 'Kolum', 'Nilai dalam A', 'Nilai dalam B'];
      bina = (s) => {
        const cb = p.banding[s.c];
        return [String(s.a + 1), String(s.b + 1), kunciPapar(p.b, s.b), cb.nama, p.a.rows[s.a][cb.ja], p.b.rows[s.b][cb.jb]];
      };
      break;
    }
    case 'pendua':
      senarai = p.pendua; kepala = ['Set', 'Baris', `Kunci (${p.kolumKunci.join(' + ')})`, 'Ringkasan rekod'];
      bina = (x) => {
        const set = x.set === 'A' ? p.a : p.b;
        return [x.set, String(x.i + 1), kunciPapar(set, x.i), set.rows[x.i].filter(v => v.trim() !== '').slice(0, 6).join(' | ')];
      };
      break;
    case 'kosong':
      senarai = p.kosong; kepala = ['Set', 'Baris', 'Ringkasan rekod'];
      bina = (x) => {
        const set = x.set === 'A' ? p.a : p.b;
        return [x.set, String(x.i + 1), set.rows[x.i].filter(v => v.trim() !== '').slice(0, 6).join(' | ')];
      };
      break;
    default:
      throw ralatPengguna('BANDING_KATEGORI', 'Kategori tidak dikenali.');
  }
  const jumlah = senarai.length;
  const bilHalaman = Math.max(1, Math.ceil(jumlah / saiz));
  halaman = Math.max(1, Math.min(Number(halaman) || 1, bilHalaman));
  const baris = senarai.slice((halaman - 1) * saiz, halaman * saiz).map(bina);
  return { kategori, kepala, baris, jumlah, halaman, bilHalaman, saiz };
}

ARAHAN.bandingKolum = bandingKolum;
ARAHAN.bandingJalan = bandingJalan;
ARAHAN.bandingHalaman = bandingHalaman;
ARAHAN.bandingRingkasan = async () => { perluKunci(); return perbandingan ? ringkasanBanding() : null; };

// ======================= FASA 8: DATA EXPORT =======================
// Fail eksport dibina sepenuhnya dalam browser (pekerja ini) dan diserahkan ke skrin untuk dimuat turun.
// Tiada fail dihantar ke mana-mana server.

const HAD_PDF_BARIS = 5000;   // PDF untuk dibaca/dicetak; data besar patut dieksport ke Excel/CSV
const HAD_EXCEL_BARIS = 1048575;

function muatPdf() {
  if (self.jspdf && self.jspdf.jsPDF) return;
  try {
    importScripts('../../lib/jspdf.umd.min.js?v=1.1');
    importScripts('../../lib/jspdf.plugin.autotable.min.js?v=1.1');
  } catch {
    throw ralatPengguna('TIADA_LIB_PDF', 'Library PDF (lib/jspdf.umd.min.js) tidak dijumpai. Pastikan semua fail UHDE dimuat naik, termasuk folder lib.');
  }
}

function tarikhMasaKini() {
  const d = new Date();
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** Pilih rekod dan kolum untuk dieksport. */
function pilihEksport({ sumber = 'semua', kolum = null }) {
  perluSetAktif();
  const indeks = sumber === 'tapisan' ? (semasa.tapisan ? semasa.tapisan.indeks : null) : null;
  if (sumber === 'tapisan' && !semasa.tapisan) throw ralatPengguna('EKSPORT_TIADA_TAPISAN', 'Tiada tapisan aktif. Pilih "Semua rekod" atau guna tapisan di Smart Filter dahulu.');
  const nama = Array.isArray(kolum) && kolum.length ? kolum : semasa.kolum;
  const js = nama.map(n => semasa.kolum.indexOf(n));
  if (js.includes(-1)) throw ralatPengguna('EKSPORT_KOLUM', 'Ada kolum yang dipilih tidak wujud lagi. Sila pilih kolum semula.');
  const bil = indeks ? indeks.length : semasa.rows.length;
  const baris = (n) => semasa.rows[indeks ? indeks[n] : n];
  return { nama, js, jenis: js.map(j => semasa.jenis[j]), bil, baris };
}

const RE_NOMBOR_SELAMAT = /^-?(0|[1-9]\d{0,14})(\.\d+)?$/;

/** Bina helaian Excel. Kolum nombor ditulis sebagai nombor; semua yang lain (termasuk IC) kekal teks. */
function binaHelaian(kepala, jenis, bil, ambil) {
  const aoa = new Array(bil + 1);
  aoa[0] = kepala;
  const lebar = kepala.map(k => Math.min(40, Math.max(8, String(k).length + 2)));
  for (let n = 0; n < bil; n++) {
    const r = ambil(n);
    const keluar = new Array(r.length);
    for (let c = 0; c < r.length; c++) {
      const v = r[c] == null ? '' : String(r[c]);
      if (v === '') keluar[c] = null; // sel kosong kekal kosong dalam Excel
      else if (jenis && jenis[c] === 'nombor') {
        const t = v.trim();
        keluar[c] = RE_NOMBOR_SELAMAT.test(t) ? Number(t) : v;
      } else keluar[c] = v;
      if (n < 200 && v.length + 2 > lebar[c]) lebar[c] = Math.min(40, v.length + 2);
    }
    aoa[n + 1] = keluar;
  }
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = lebar.map(w => ({ wch: w }));
  if (bil > 0 && kepala.length) ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: bil, c: kepala.length - 1 } }) };
  return ws;
}

function namaHelaian(n) { return String(n).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Helaian'; }

function tulisXlsx(helaian) {
  muatXlsx();
  const wb = XLSX.utils.book_new();
  for (const [nama, ws] of helaian) XLSX.utils.book_append_sheet(wb, ws, namaHelaian(nama));
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx', compression: true, bookSST: true });
}

/** Satu sel CSV: dipetik jika perlu; dilindungi daripada formula jika diminta. */
function selCsv(v, pemisah, lindungFormula, icExcel) {
  let t = v == null ? '' : String(v);
  if (icExcel && /^\d{6,}$/.test(t.trim())) return `"=""${t.trim()}"""`;
  if (lindungFormula && /^[=+@\t\r]/.test(t)) t = "'" + t;
  else if (lindungFormula && /^-/.test(t) && !RE_NOMBOR_SELAMAT.test(t.trim())) t = "'" + t;
  if (t.includes('"') || t.includes(pemisah) || t.includes('\n') || t.includes('\r') || /^\s|\s$/.test(t)) t = '"' + t.replace(/"/g, '""') + '"';
  return t;
}

function tulisCsv(kepala, jenis, bil, ambil, { pemisah = ',', lindungFormula = true, icExcel = true } = {}, lapor) {
  const bahagian = ['\ufeff' + kepala.map(k => selCsv(k, pemisah, lindungFormula, false)).join(pemisah)];
  for (let n = 0; n < bil; n++) {
    if (n % 20000 === 0) lapor(10 + Math.round((n / Math.max(1, bil)) * 80), 'Menulis CSV...');
    const r = ambil(n);
    bahagian.push(r.map((v, c) => selCsv(v, pemisah, lindungFormula, icExcel && jenis && jenis[c] === 'ic')).join(pemisah));
  }
  return pengekod.encode(bahagian.join('\r\n')).buffer;
}

/** PDF hanya menyokong huruf Latin asas: gantikan simbol lain supaya tidak menjadi huruf pelik. */
function teksPdf(v) {
  return String(v == null ? '' : v)
    .replace(/\u2265/g, '>=').replace(/\u2264/g, '<=').replace(/\u2260/g, '!=')
    .replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2192/g, '->').replace(/\u2193/g, 'v').replace(/\u00b7/g, '-').replace(/\u2423/g, '_')
    .replace(/[^\x09\x0a\x0d\x20-\x7e\xa0-\xff]/g, '?');
}

/** Dokumen PDF baharu (A4 melintang) dengan tajuk dan nombor muka surat. */
function pdfBaru(tajuk, subtajuk) {
  muatPdf();
  const doc = new self.jspdf.jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
  doc.setProperties({ title: teksPdf(tajuk), creator: 'UHDE' });
  doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.setTextColor(11, 31, 58);
  doc.text(teksPdf(tajuk), 12, 14);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(91, 102, 120);
  const baris = doc.splitTextToSize(teksPdf(subtajuk), 270);
  doc.text(baris, 12, 20);
  return { doc, y: 20 + baris.length * 4 + 2 };
}

function jadualPdf(doc, y, kepala, badan, pilihan = {}) {
  const f = self.autoTable || ((d, o) => d.autoTable(o));
  f(doc, {
    startY: y,
    head: [kepala.map(teksPdf)],
    body: badan.map(r => r.map(teksPdf)),
    margin: { left: 12, right: 12 },
    styles: { fontSize: pilihan.saizFon || 7, cellPadding: 1.2, overflow: 'linebreak', textColor: [28, 36, 51] },
    headStyles: { fillColor: [18, 48, 90], textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 253] },
    columnStyles: pilihan.columnStyles || {},
    didParseCell: pilihan.didParseCell,
  });
  return doc.lastAutoTable.finalY + 6;
}

function tamatPdf(doc) {
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setFontSize(7.5); doc.setTextColor(91, 102, 120);
    doc.text(`UHDE - dijana ${tarikhMasaKini()} - muka surat ${i} / ${n}`, 12, 203);
    doc.text('SULIT: mengandungi data yang mungkin sensitif. Simpan dan kongsi mengikut peraturan.', 285, 203, { align: 'right' });
  }
  return doc.output('arraybuffer');
}

function tajukPdf(doc, y, teks) {
  if (y > 185) { doc.addPage(); y = 14; }
  doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(11, 31, 58);
  doc.text(teksPdf(teks), 12, y);
  doc.setFont('helvetica', 'normal');
  return y + 4;
}

function namaFail(asas, ext) {
  const bersih = String(asas || 'UHDE').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || 'UHDE';
  return `${bersih}.${ext}`;
}

const MIME = { xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv;charset=utf-8', pdf: 'application/pdf' };

/** Eksport data (semua / ditapis, kolum terpilih). */
async function eksportData({ sumber, kolum, format, namaAsas, pilihanCsv }, lapor) {
  const p = pilihEksport({ sumber, kolum });
  if (!p.bil) throw ralatPengguna('EKSPORT_KOSONG', 'Tiada rekod untuk dieksport.');
  let bait, nota = null, bilDieksport = p.bil;
  const ambil = (n) => { const r = p.baris(n); return p.js.map(j => r[j]); };
  if (format === 'xlsx') {
    if (p.bil > HAD_EXCEL_BARIS) throw ralatPengguna('EKSPORT_EXCEL_BESAR', 'Excel menghadkan 1,048,575 baris. Guna CSV untuk data sebesar ini.');
    lapor(10, 'Menyusun data untuk Excel...');
    muatXlsx();
    const ws = binaHelaian(p.nama, p.jenis, p.bil, ambil);
    lapor(55, 'Memampatkan fail Excel...');
    const info = binaHelaian(['Perkara', 'Nilai'], null, 0, null);
    XLSX.utils.sheet_add_aoa(info, infoEksport(p, sumber).map(x => [x[0], String(x[1])]), { origin: 'A2' });
    info['!cols'] = [{ wch: 28 }, { wch: 80 }];
    bait = tulisXlsx([['Data', ws], ['Maklumat', info]]);
  } else if (format === 'csv') {
    bait = tulisCsv(p.nama, p.jenis, p.bil, ambil, pilihanCsv, lapor);
  } else if (format === 'pdf') {
    lapor(10, 'Menyediakan PDF...');
    bilDieksport = Math.min(p.bil, HAD_PDF_BARIS);
    if (p.bil > HAD_PDF_BARIS) nota = `PDF dihadkan kepada ${nombor_(HAD_PDF_BARIS)} rekod pertama daripada ${nombor_(p.bil)}. Guna Excel atau CSV untuk semua rekod.`;
    const info = infoEksport(p, sumber).map(x => `${x[0]}: ${x[1]}`).join('  |  ');
    const { doc, y } = pdfBaru(`${semasa.meta.nama}`, info + (nota ? `  |  ${nota}` : ''));
    const badan = [];
    for (let n = 0; n < bilDieksport; n++) badan.push(ambil(n));
    lapor(40, 'Melukis jadual PDF...');
    jadualPdf(doc, y, p.nama, badan, { saizFon: p.nama.length > 12 ? 6 : 7 });
    lapor(85, 'Menyimpan PDF...');
    bait = tamatPdf(doc);
  } else throw ralatPengguna('EKSPORT_FORMAT', 'Format tidak dikenali.');
  lapor(100, 'Siap');
  return { bait, nama: namaFail(namaAsas || semasa.meta.nama, format), mime: MIME[format], bilRekod: bilDieksport, bilKolum: p.nama.length, nota };
}

function infoEksport(p, sumber) {
  const x = [
    ['Set data', semasa.meta.nama],
    ['Rekod dieksport', nombor_(p.bil)],
    ['Jumlah rekod dalam set data', nombor_(semasa.rows.length)],
  ];
  if (sumber === 'tapisan' && semasa.tapisan) x.push(['Tapisan', semasa.tapisan.ringkasan]);
  if ((semasa.ops || []).length) x.push(['Langkah pembersihan', `${semasa.ops.length} langkah diluluskan`]);
  x.push(['Kolum', `${p.nama.length} kolum`], ['Dijana', tarikhMasaKini()]);
  return x;
}

/** Profil ringkas setiap kolum bagi rekod yang dipilih (untuk laporan statistik). */
function profilLaporan(indeks) {
  const bil = indeks ? indeks.length : semasa.rows.length;
  const baris = (n) => semasa.rows[indeks ? indeks[n] : n];
  return semasa.kolum.map((nama, j) => {
    const jenis = semasa.jenis[j];
    let isi = 0, jum = 0, bn = 0, mn = Infinity, mx = -Infinity, tMin = null, tMax = null, vMin = Infinity, vMax = -Infinity;
    const unik = new Set(); let unikPenuh = false;
    for (let n = 0; n < bil; n++) {
      const t = baris(n)[j].trim();
      if (t === '') continue;
      isi++;
      if (!unikPenuh) { unik.add(t); if (unik.size > HAD_UNIK) unikPenuh = true; }
      if (jenis === 'nombor') { const x = keNombor(t); if (!Number.isNaN(x)) { bn++; jum += x; if (x < mn) mn = x; if (x > mx) mx = x; } }
      else if (jenis === 'tarikh') {
        const b = bahagianTarikh(t);
        if (b) { const v = b.y * 1e4 + b.m * 100 + b.d; if (v < vMin) { vMin = v; tMin = b; } if (v > vMax) { vMax = v; tMax = b; } }
      }
    }
    const tarikh = (b) => (b ? `${pad2(b.d)}/${pad2(b.m)}/${b.y}` : '-');
    let ringkas = '';
    if (jenis === 'nombor' && bn) ringkas = `min ${formatAngka(mn)}, purata ${formatAngka(jum / bn)}, maks ${formatAngka(mx)}`;
    else if (jenis === 'tarikh' && tMin) ringkas = `${tarikh(tMin)} hingga ${tarikh(tMax)}`;
    return [nama, jenis, nombor_(isi), nombor_(bil - isi), bil ? ((bil - isi) / bil * 100).toFixed(1) + '%' : '-', unikPenuh ? `> ${nombor_(HAD_UNIK)}` : nombor_(unik.size), ringkas];
  });
}

/**
 * Laporan statistik: maklumat set data, profil kolum, dan hasil Data Analytics yang dihantar dari skrin
 * (kad ringkasan, kumpulan, jadual silang, gambar carta).
 */
async function eksportLaporan({ format, gunaTapisan = true, namaAsas, analitik = {}, carta = [] }, lapor) {
  perluSetAktif();
  const indeks = gunaTapisan && semasa.tapisan ? semasa.tapisan.indeks : null;
  const bil = indeks ? indeks.length : semasa.rows.length;
  lapor(10, 'Mengira profil kolum...');
  const profil = profilLaporan(indeks);
  const kepalaProfil = ['Kolum', 'Jenis', 'Berisi', 'Kosong', '% kosong', 'Nilai unik', 'Ringkasan'];
  const info = [
    ['Set data', semasa.meta.nama],
    ['Rekod dianalisis', nombor_(bil)],
    ['Jumlah rekod dalam set data', nombor_(semasa.rows.length)],
    ['Tapisan', indeks ? semasa.tapisan.ringkasan : 'Tiada (semua rekod)'],
    ['Langkah pembersihan', (semasa.ops || []).length ? (semasa.ops || []).map(o => keteranganOp(o)).join('; ') : 'Tiada'],
    ['Dijana', tarikhMasaKini()],
  ];
  const kad = Array.isArray(analitik.kad) ? analitik.kad : [];
  const kp = analitik.kumpulan || null;
  const sl = analitik.silang || null;
  const jadualKumpulan = kp ? {
    kepala: ['#', kp.kolum, 'Bilangan rekod', 'Peratus', ...(kp.ukuran.fungsi !== 'count' ? [kp.ukuran.label] : [])],
    badan: [
      ...kp.baris.map((b, i) => [String(i + 1), b.label, nombor_(b.bil), b.peratus.toFixed(1) + '%', ...(kp.ukuran.fungsi !== 'count' ? [b.nilai == null ? '-' : formatAngka(b.nilai)] : [])]),
      ...(kp.lain ? [['', kp.lain.label, nombor_(kp.lain.bil), kp.lain.peratus.toFixed(1) + '%', ...(kp.ukuran.fungsi !== 'count' ? [kp.lain.nilai == null ? '-' : formatAngka(kp.lain.nilai)] : [])]] : []),
      ['', 'Jumlah', nombor_(kp.asas), '100.0%', ...(kp.ukuran.fungsi !== 'count' ? [kp.ukurSemua == null ? '-' : formatAngka(kp.ukurSemua)] : [])],
    ],
    tajuk: `${kp.ukuran.label} mengikut ${kp.kolum} (dikira atas ${nombor_(kp.asas)} rekod)`,
  } : null;
  const jadualSilang = sl ? {
    kepala: [`${sl.kolumBaris} / ${sl.kolumLajur}`, ...sl.labelLajur, 'Jumlah'],
    badan: [
      ...sl.baris.map(b => [b.label, ...b.isi.map(nombor_), nombor_(b.jumlah)]),
      ['Jumlah', ...sl.jumlahLajur.map(nombor_), nombor_(sl.jumlah)],
    ],
    tajuk: `${sl.kolumBaris} mengikut ${sl.kolumLajur} (dikira atas ${nombor_(sl.jumlah)} rekod)`,
  } : null;

  let bait;
  if (format === 'xlsx') {
    muatXlsx();
    lapor(50, 'Menyusun buku kerja Excel...');
    const helaian = [];
    const wsInfo = XLSX.utils.aoa_to_sheet([['Laporan statistik UHDE'], [], ...info, [], ...(kad.length ? [['Kad ringkasan', 'Nilai', 'Nota'], ...kad.map(k => [k.tajuk, k.papar, k.nota || ''])] : []), [], ...(jadualKumpulan ? [['Helaian Kumpulan', jadualKumpulan.tajuk]] : []), ...(jadualSilang ? [['Helaian Jadual silang', jadualSilang.tajuk]] : [])]);
    wsInfo['!cols'] = [{ wch: 45 }, { wch: 60 }, { wch: 50 }];
    helaian.push(['Ringkasan', wsInfo]);
    helaian.push(['Profil kolum', binaHelaian(kepalaProfil, null, profil.length, n => profil[n])]);
    if (jadualKumpulan) helaian.push(['Kumpulan', binaHelaian(jadualKumpulan.kepala, null, jadualKumpulan.badan.length, n => jadualKumpulan.badan[n])]);
    if (jadualSilang) helaian.push(['Jadual silang', binaHelaian(jadualSilang.kepala, null, jadualSilang.badan.length, n => jadualSilang.badan[n])]);
    bait = tulisXlsx(helaian);
  } else if (format === 'pdf') {
    lapor(40, 'Menyediakan PDF...');
    let { doc, y } = pdfBaru(`Laporan statistik: ${semasa.meta.nama}`, info.map(x => `${x[0]}: ${x[1]}`).join('  |  '));
    if (kad.length) {
      y = tajukPdf(doc, y, 'Kad ringkasan');
      y = jadualPdf(doc, y, ['Perkara', 'Nilai', 'Nota'], kad.map(k => [k.tajuk, k.papar, k.nota || '']), { saizFon: 8.5, columnStyles: { 1: { fontStyle: 'bold', halign: 'right' } } });
    }
    y = tajukPdf(doc, y, 'Profil kolum');
    y = jadualPdf(doc, y, kepalaProfil, profil, { saizFon: 7.5 });
    const imej = (nama) => carta.find(c => c.nama === nama && /^data:image\/png;base64,/.test(c.dataUrl || ''));
    const letakCarta = (c) => {
      const w = 260, h = Math.min(110, w * (c.tinggi / Math.max(1, c.lebar)));
      if (y + h > 195) { doc.addPage(); y = 14; }
      doc.addImage(c.dataUrl, 'PNG', 12, y, w, h);
      y += h + 6;
    };
    for (const [j, nama] of [[jadualKumpulan, 'kumpulan'], [jadualSilang, 'silang']]) {
      if (!j) continue;
      doc.addPage(); y = 14;
      y = tajukPdf(doc, y, j.tajuk);
      const c = imej(nama);
      if (c) letakCarta(c);
      y = jadualPdf(doc, y, j.kepala, j.badan, { saizFon: 7.5 });
    }
    lapor(85, 'Menyimpan PDF...');
    bait = tamatPdf(doc);
  } else throw ralatPengguna('EKSPORT_FORMAT', 'Laporan statistik boleh dieksport ke Excel atau PDF sahaja.');
  lapor(100, 'Siap');
  return { bait, nama: namaFail(namaAsas || `Laporan ${semasa.meta.nama}`, format), mime: MIME[format], bilRekod: bil };
}

/** Eksport hasil perbandingan (Fasa 7). */
async function eksportBanding({ format, kategori = 'berubah', namaAsas }, lapor) {
  perluKunci();
  if (!perbandingan) throw ralatPengguna('BANDING_TIADA', 'Tiada hasil perbandingan. Jalankan perbandingan di Data Comparison dahulu.');
  const r = ringkasanBanding();
  const kategoriSemua = ['berubah', 'hanyaB', 'hanyaA', 'pendua', 'kosong'];
  const labelKat = { berubah: 'Berubah', hanyaB: 'Hanya dalam B (baharu)', hanyaA: 'Hanya dalam A', pendua: 'Kunci pendua', kosong: 'Tiada kunci', sama: 'Sama' };
  const semua = async (kat) => {
    const h = await bandingHalaman({ kategori: kat, halaman: 1, saiz: 10 });
    const keluar = [];
    for (let hal = 1; hal <= Math.ceil(h.jumlah / 500); hal++) keluar.push(...(await bandingHalaman({ kategori: kat, halaman: hal, saiz: 500 })).baris);
    return { kepala: h.kepala, baris: keluar };
  };
  const ringkas = [
    ['Set A', r.a.meta.nama, nombor_(r.a.bilRekod) + ' rekod'],
    ['Set B', r.b.meta.nama, nombor_(r.b.bilRekod) + ' rekod'],
    ['Kunci padanan', r.kolumKunci.join(' + '), ''],
    ['Kolum dibandingkan', r.kolumBanding.join(', '), ''],
    ['Rekod sama', nombor_(r.bil.sama), ''],
    ['Rekod berubah', nombor_(r.bil.berubah), `${nombor_(r.bil.sel)} nilai berbeza`],
    ['Hanya dalam B (baharu)', nombor_(r.bil.hanyaB), ''],
    ['Hanya dalam A', nombor_(r.bil.hanyaA), ''],
    ['Kunci pendua', nombor_(r.bil.penduaA + r.bil.penduaB), `${nombor_(r.bil.kunciPendua)} kunci; tidak dibandingkan`],
    ['Tiada kunci', nombor_(r.bil.kosongA + r.bil.kosongB), ''],
    ...r.ubahKolum.map(x => [`Perubahan: ${x.kolum}`, nombor_(x.bil), '']),
    ['Dijana', tarikhMasaKini(), ''],
  ];
  let bait;
  if (format === 'xlsx') {
    muatXlsx();
    const helaian = [];
    const wsR = XLSX.utils.aoa_to_sheet([['Perbandingan data UHDE'], [], ...ringkas]);
    wsR['!cols'] = [{ wch: 30 }, { wch: 60 }, { wch: 40 }];
    helaian.push(['Ringkasan', wsR]);
    let i = 0;
    for (const kat of kategoriSemua) {
      lapor(10 + (i++) * 15, `Menyusun: ${labelKat[kat]}...`);
      const d = await semua(kat);
      helaian.push([labelKat[kat], binaHelaian(d.kepala, null, d.baris.length, n => d.baris[n])]);
    }
    lapor(85, 'Memampatkan fail Excel...');
    bait = tulisXlsx(helaian);
  } else if (format === 'csv') {
    if (!kategoriSemua.includes(kategori) && kategori !== 'sama') throw ralatPengguna('EKSPORT_KATEGORI', 'Pilih senarai untuk dieksport.');
    const d = await semua(kategori);
    bait = tulisCsv(d.kepala, null, d.baris.length, n => d.baris[n], {}, lapor);
  } else if (format === 'pdf') {
    let { doc, y } = pdfBaru(`Perbandingan: ${r.a.meta.nama} (A) dan ${r.b.meta.nama} (B)`, `Kunci: ${r.kolumKunci.join(' + ')}  |  Dijana ${tarikhMasaKini()}`);
    y = jadualPdf(doc, y, ['Perkara', 'Nilai', 'Nota'], ringkas, { saizFon: 8.5 });
    const d = await semua(kategori);
    const potong = d.baris.length > HAD_PDF_BARIS;
    doc.addPage(); y = 14;
    y = tajukPdf(doc, y, `${labelKat[kategori]} (${nombor_(d.baris.length)} baris${potong ? `; ${nombor_(HAD_PDF_BARIS)} pertama dipaparkan` : ''})`);
    lapor(50, 'Melukis jadual PDF...');
    jadualPdf(doc, y, d.kepala, d.baris.slice(0, HAD_PDF_BARIS), { saizFon: d.kepala.length > 12 ? 6 : 7 });
    bait = tamatPdf(doc);
  } else throw ralatPengguna('EKSPORT_FORMAT', 'Format tidak dikenali.');
  lapor(100, 'Siap');
  return { bait, nama: namaFail(namaAsas || `Perbandingan ${r.a.meta.nama} vs ${r.b.meta.nama}`, format), mime: MIME[format] };
}

ARAHAN.eksportData = eksportData;
ARAHAN.eksportLaporan = eksportLaporan;
ARAHAN.eksportBanding = eksportBanding;
ARAHAN.eksportKonteks = async () => {
  perluKunci();
  return {
    set: semasa && semasa.meta ? { meta: semasa.meta, kolum: semasa.kolum, jenis: semasa.jenis, bilRekod: semasa.rows.length } : null,
    tapisan: semasa && semasa.tapisan ? { ringkasan: semasa.tapisan.ringkasan, bil: semasa.tapisan.indeks.length } : null,
    banding: perbandingan ? ringkasanBanding() : null,
  };
};

// ======================= FASA 9: PENGURUSAN PROJEK =======================
// Projek = nama + senarai set data + keadaan kerja (pilihan kolum, tapisan aktif, kad Analytics,
// tetapan perbandingan). Disimpan disulitkan dalam stor 'tetapan' dengan kunci 'projek:<id>'.
// Memadam projek TIDAK memadam set data.

const AWALAN_PROJEK = 'projek:';
const HAD_SAIZ_PROJEK = 2 * 1024 * 1024;

async function senaraiProjek() {
  perluKunci();
  const semua = await dbSemua('tetapan');
  const hasil = [];
  for (const r of semua) {
    if (typeof r.id !== 'string' || !r.id.startsWith(AWALAN_PROJEK)) continue;
    try {
      const p = await nyahsulitJson(r);
      hasil.push({ id: p.id, nama: p.nama, keterangan: p.keterangan || '', setData: p.setData || [], setUtama: p.setUtama || null, dicipta: p.dicipta, dikemaskini: p.dikemaskini });
    } catch { /* rekod yang tidak boleh dibuka diabaikan */ }
  }
  hasil.sort((a, b) => String(b.dikemaskini).localeCompare(String(a.dikemaskini)));
  return hasil;
}

async function bacaProjek({ id }) {
  perluKunci();
  const r = await dbDapat('tetapan', AWALAN_PROJEK + id);
  if (!r) throw ralatPengguna('TIADA_PROJEK', 'Projek tidak dijumpai. Mungkin telah dipadam.');
  return nyahsulitJson(r);
}

async function simpanProjek({ projek }) {
  perluKunci();
  if (!projek || typeof projek !== 'object') throw ralatPengguna('PROJEK_TIDAK_SAH', 'Maklumat projek tidak sah.');
  const nama = String(projek.nama || '').trim().slice(0, 80);
  if (!nama) throw ralatPengguna('PROJEK_NAMA', 'Sila beri nama projek.');
  const setData = Array.isArray(projek.setData) ? [...new Set(projek.setData.map(String))] : [];
  if (!setData.length) throw ralatPengguna('PROJEK_SET', 'Pilih sekurang-kurangnya satu set data untuk projek ini.');
  // Nama projek mesti unik (supaya mudah dikenal pasti)
  const sedia = await senaraiProjek();
  if (sedia.some(p => p.id !== projek.id && p.nama.toLowerCase() === nama.toLowerCase())) {
    throw ralatPengguna('PROJEK_NAMA_SAMA', `Projek bernama "${nama}" sudah wujud. Pilih nama lain.`);
  }
  let lama = null;
  if (projek.id) { try { lama = await bacaProjek({ id: projek.id }); } catch { lama = null; } }
  const id = projek.id && lama ? projek.id : crypto.randomUUID();
  const kini = new Date().toISOString();
  const keadaan = {};
  for (const idSet of setData) if (projek.keadaan && projek.keadaan[idSet]) keadaan[idSet] = projek.keadaan[idSet];
  const rekod = {
    id, nama,
    keterangan: String(projek.keterangan || '').trim().slice(0, 500),
    setData,
    setUtama: setData.includes(projek.setUtama) ? projek.setUtama : setData[0],
    keadaan,
    banding: projek.banding || null,
    dicipta: lama ? lama.dicipta : kini,
    dikemaskini: kini,
    versi: 1,
  };
  const json = JSON.stringify(rekod);
  if (json.length > HAD_SAIZ_PROJEK) throw ralatPengguna('PROJEK_BESAR', 'Maklumat projek terlalu besar untuk disimpan.');
  const s = await sulit(pengekod.encode(json));
  await dbSimpan('tetapan', { id: AWALAN_PROJEK + id, iv: s.iv, data: s.data });
  return rekod;
}

async function padamProjek({ id }) {
  perluKunci();
  const db = await bukaDB();
  const tx = db.transaction(['tetapan'], 'readwrite');
  tx.objectStore('tetapan').delete(AWALAN_PROJEK + id);
  await selesaiTx(tx);
  return true;
}

ARAHAN.senaraiProjek = senaraiProjek;
ARAHAN.bacaProjek = bacaProjek;
ARAHAN.simpanProjek = simpanProjek;
ARAHAN.padamProjek = padamProjek;
ARAHAN.tapisanDef = async () => { perluKunci(); return semasa && semasa.tapisan ? semasa.tapisan.def : null; };

// v1.1: Auto URL Data Detection (fail berasingan, berkongsi fungsi pembantu di atas)
importScripts('pengesan-url.js?v=1.1');
