// UHDE - pekerja/pengesan-url.js  (v1.1: Auto URL Data Detection)
// Dimuatkan oleh pekerja-data.js (importScripts). Berkongsi fungsi pembantu fail itu
// (ralatPengguna, perluKunci, prosesBuffer, tukarUrlGoogle, nyahkodTeks, SAIZ_MAKS, ARAHAN).
//
// Cara kerja:
//  1. Pengguna memberi alamat dashboard / laman web biasa.
//  2. Halaman itu dibaca sebagai TEKS sahaja (kod laman itu tidak pernah dijalankan).
//  3. Fail kod JavaScript laman itu sendiri turut dibaca sebagai teks (library umum seperti
//     Chart.js, jQuery, Tailwind diabaikan).
//  4. Semua teks diimbas untuk mencari pautan sumber data: Google Sheets (ID + GID tab),
//     Google Apps Script, fail CSV / JSON / Excel.
//  5. Setiap sumber cuba dibaca terus oleh browser. Sumber peribadi, memerlukan log masuk,
//     atau disekat oleh laman (CORS) TIDAK dipintas; sebab sebenar dilaporkan.
//
// Keselamatan: tiada proxy atau server luar digunakan. Permintaan dibuat tanpa cookies
// (credentials: 'omit'), jadi hanya data yang memang terbuka kepada umum boleh dibaca.

const HAD_HALAMAN = 5 * 1024 * 1024;   // HTML / fail kod: maksimum 5 MB setiap satu
const HAD_SKRIP = 25;                  // bilangan fail kod maksimum yang diimbas
const HAD_CALON = 40;                  // bilangan sumber data maksimum yang dicuba
const cacheCalon = new Map();          // id calon -> { bait, format, sumber, label }

// Library umum yang tidak mungkin mengandungi pautan data dashboard
const HOS_LIBRARY = /(^|\.)(cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com|cdn\.tailwindcss\.com|code\.jquery\.com|ajax\.googleapis\.com|fonts\.googleapis\.com|fonts\.gstatic\.com|www\.googletagmanager\.com|www\.google-analytics\.com|stackpath\.bootstrapcdn\.com|maxcdn\.bootstrapcdn\.com|cdn\.plot\.ly|d3js\.org|kit\.fontawesome\.com|cdn\.sheetjs\.com|static\.cloudflareinsights\.com)$/i;
const FAIL_LIBRARY = /(jquery|bootstrap|chart(\.umd)?(\.min)?\.js|chartjs-|papaparse|lucide|tailwind|fontawesome|xlsx(\.full)?(\.min)?\.js|d3(\.v\d)?(\.min)?\.js|leaflet|plotly|react(-dom)?\.|vue(\.global)?\.|lodash|moment|datatables|select2|sweetalert|popper|highcharts|echarts|apexcharts|gtag|analytics)/i;

// ---------------- Muat turun ----------------

/** Muat turun alamat sebagai bait. Pulangkan { bait, jenisKandungan, namaFail } atau lontar ralat berpengguna. */
async function ambilUrl(url, had, lapor, label) {
  let res;
  try {
    res = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', redirect: 'follow' });
  } catch {
    throw ralatPengguna('URL_DISEKAT', 'Tidak dapat dibaca terus oleh browser. Sebab biasa: laman itu tidak membenarkan laman lain membaca kandungannya (sekatan CORS), sumber itu memerlukan log masuk, atau tiada sambungan internet.');
  }
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw ralatPengguna('AKSES_DITOLAK', `Akses ditolak (kod ${res.status}). Sumber ini peribadi atau memerlukan kebenaran.`);
    if (res.status === 404) throw ralatPengguna('TIDAK_DIJUMPAI', 'Alamat tidak dijumpai (kod 404).');
    throw ralatPengguna('PELAYAN_RALAT', `Pelayan memulangkan ralat (kod ${res.status}).`);
  }
  const jenisKandungan = (res.headers.get('content-type') || '').toLowerCase();
  const panjang = Number(res.headers.get('content-length')) || 0;
  if (panjang > had) throw ralatPengguna('TERLALU_BESAR', 'Data di alamat ini terlalu besar untuk dibaca dalam browser.');
  const bahagian = [];
  let diterima = 0;
  const pembaca = res.body && res.body.getReader ? res.body.getReader() : null;
  if (pembaca) {
    for (;;) {
      const { done, value } = await pembaca.read();
      if (done) break;
      bahagian.push(value);
      diterima += value.length;
      if (diterima > had) { pembaca.cancel(); throw ralatPengguna('TERLALU_BESAR', 'Data di alamat ini terlalu besar untuk dibaca dalam browser.'); }
      if (lapor && label) lapor(3, `${label} ${(diterima / 1024 / 1024).toFixed(1)} MB`);
    }
  } else {
    const b = new Uint8Array(await res.arrayBuffer());
    bahagian.push(b); diterima = b.length;
  }
  const bait = new Uint8Array(diterima);
  let pos = 0;
  for (const b of bahagian) { bait.set(b, pos); pos += b.length; }
  return { bait, jenisKandungan, namaFail: namaDariDisposition(res.headers.get('content-disposition')) };
}

/** Nama fail daripada pengepala Content-Disposition (jika laman itu membenarkan browser membacanya). */
function namaDariDisposition(h) {
  if (!h) return null;
  const utf = h.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  if (utf) { try { return decodeURIComponent(utf[1].trim()); } catch { /* abaikan */ } }
  const biasa = h.match(/filename\s*=\s*"?([^";]+)"?/i);
  return biasa ? biasa[1].trim() : null;
}

function nampakHtml(bait, jenisKandungan) {
  const awal = penyahkod.decode(bait.subarray(0, 1024)).trimStart().toLowerCase();
  return jenisKandungan.includes('text/html') || awal.startsWith('<!doctype html') || awal.startsWith('<html') || /^<(head|body|meta|script)\b/.test(awal);
}

function formatDaripada(bait, jenisKandungan, url) {
  const laluan = (() => { try { return new URL(url).pathname.toLowerCase(); } catch { return ''; } })();
  const awal = penyahkod.decode(bait.subarray(0, 256)).trimStart();
  if ((bait[0] === 0x50 && bait[1] === 0x4B && bait[2] === 0x03 && bait[3] === 0x04) || (bait[0] === 0xD0 && bait[1] === 0xCF && bait[2] === 0x11 && bait[3] === 0xE0)) return 'excel';
  if (jenisKandungan.includes('json') || laluan.endsWith('.json') || awal.startsWith('[') || awal.startsWith('{')) return 'json';
  return 'csv';
}

// ---------------- Mengimbas teks ----------------

/** Ambil semua pautan <script src>, <iframe src>, <a href> daripada HTML (sebagai teks, tanpa menjalankan apa-apa). */
function pautanHtml(html, asas) {
  const skrip = [], bingkai = [], pautan = [];
  const tambah = (senarai, v) => { try { const u = new URL(v.replace(/&amp;/g, '&'), asas); if (u.protocol === 'https:' || u.protocol === 'http:') senarai.push(u.href); } catch { /* abaikan */ } };
  for (const m of html.matchAll(/<script\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi)) tambah(skrip, m[1]);
  for (const m of html.matchAll(/<iframe\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi)) tambah(bingkai, m[1]);
  for (const m of html.matchAll(/<a\b[^>]*?\bhref\s*=\s*["']([^"']+)["']/gi)) tambah(pautan, m[1]);
  return { skrip, bingkai, pautan };
}

/** Import modul JavaScript (import ... from './x.js?v=1.1') di dalam fail kod. */
function importDalamSkrip(teks, asas) {
  const keluar = [];
  for (const m of teks.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["'`]((?:\.{1,2}\/|\/)[^"'`]+?\.m?js)(?:\?[^"'`]*)?["'`]/g)) {
    try { keluar.push(new URL(m[1], asas).href); } catch { /* abaikan */ }
  }
  return keluar;
}

function skripLibrary(url) {
  try {
    const u = new URL(url);
    return HOS_LIBRARY.test(u.hostname) || FAIL_LIBRARY.test(u.pathname.split('/').pop() || '');
  } catch { return true; }
}

const RE_SHEET = /https?:\/\/docs\.google\.com\/spreadsheets\/d\/(e\/)?([A-Za-z0-9_-]{20,})([^'"`\s<>\\)]*)/g;
const RE_SHEET_API = /sheets\.googleapis\.com\/v4\/spreadsheets\/([A-Za-z0-9_-]{20,})/g;
const RE_ID_SAHAJA = /['"`](1[A-Za-z0-9_-]{42,44})['"`]/g;
const RE_APPS_SCRIPT = /https:\/\/script\.google(?:usercontent)?\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec[^'"`\s<>\\)]*/g;
const RE_FAIL_DATA = /['"`]((?:https?:\/\/|\.{0,2}\/)?[^'"`\s<>{}()]*?\.(?:csv|tsv|json|xlsx|xls)(?:\?[^'"`\s<>]*)?)['"`]/gi;
const FAIL_BUKAN_DATA = /(^|\/)(package(-lock)?|manifest|tsconfig|composer|bower|site\.webmanifest|app\.webmanifest|[\w.-]*\.map)\.json/i;

/**
 * Cari sumber Google Sheets dalam satu teks.
 * GID (nombor tab) dicari: (a) dalam pautan itu sendiri, (b) "gid: 123" / "gid=123" berdekatan,
 * (c) senarai nombor dalam tanda petik berdekatan apabila pautan berakhir dengan "gid=" (pautan dibina oleh kod).
 */
function cariSheet(teks, dapat) {
  const idDalamTeks = new Set();
  for (const m of teks.matchAll(RE_SHEET)) {
    const terbit = !!m[1], id = m[2], baki = m[3] || '';
    idDalamTeks.add(id);
    const s = dapat(id, terbit);
    const gidPautan = baki.match(/[?&#]gid=(\d+)/);
    if (gidPautan) s.gid.add(gidPautan[1]);
    const helaian = baki.match(/[?&]sheet=([^&#]+)/);
    if (helaian) { try { s.namaTab.add(decodeURIComponent(helaian[1].replace(/\+/g, ' '))); } catch { /* abaikan */ } }
    const tetingkap = teks.slice(Math.max(0, m.index - 1500), m.index + m[0].length + 1500);
    for (const g of tetingkap.matchAll(/\bgid['"]?\s*[:=]\s*['"]?(\d{1,12})\b/gi)) s.gid.add(g[1]);
    if (/gid=$/.test(baki) || /gid=['"`]?\s*\+/.test(teks.slice(m.index, m.index + m[0].length + 20)) || /\$\{\s*\w*gid\w*\s*\}/i.test(baki)) {
      const selepas = teks.slice(Math.max(0, m.index - 300), m.index + m[0].length + 1500);
      for (const a of selepas.matchAll(/\[\s*((?:['"`]\d{1,12}['"`]\s*,\s*)*['"`]\d{1,12}['"`])\s*,?\s*\]/g)) {
        for (const g of a[1].matchAll(/\d{1,12}/g)) s.gid.add(g[0]);
      }
      s.dibina = true;
    }
  }
  for (const m of teks.matchAll(RE_SHEET_API)) { idDalamTeks.add(m[1]); dapat(m[1], false).dariApi = true; }
  // ID yang disimpan dalam pemboleh ubah (contoh: const SHEET_ID = '1AbC...') dan pautan dibina kemudian
  if (/docs\.google\.com\/spreadsheets|spreadsheets\/d\/|sheet_?id|spreadsheet_?id/i.test(teks)) {
    for (const m of teks.matchAll(RE_ID_SAHAJA)) {
      if (idDalamTeks.has(m[1])) continue;
      const sekitar = teks.slice(Math.max(0, m.index - 200), m.index + 200);
      if (/sheet|spreadsheet|gid/i.test(sekitar)) {
        const s = dapat(m[1], false);
        s.dariPembolehUbah = true;
        for (const g of teks.slice(Math.max(0, m.index - 1500), m.index + 1500).matchAll(/\bgid['"]?\s*[:=]\s*['"]?(\d{1,12})\b/gi)) s.gid.add(g[1]);
      }
    }
  }
}

// ---------------- Arahan utama ----------------

/**
 * Terima sebarang alamat https. Jika alamat itu sendiri data (CSV/JSON/Excel/Google Sheets), ia terus dibaca
 * seperti biasa. Jika ia laman web (dashboard), sumber data di dalamnya dikesan.
 */
async function kesanUrl({ url, barisHeader }, lapor) {
  perluKunci();
  const { google } = tukarUrlGoogle(url);
  if (google && !/\/(edit|htmlview|pubhtml)\b/.test(new URL(url).pathname)) {
    return { terus: await ARAHAN.bacaUrl({ url, barisHeader }, lapor) };
  }
  if (google) return kesanSheetSahaja(url, lapor);

  lapor(2, 'Membaca alamat yang diberi...');
  let h;
  try { h = await ambilUrl(url, SAIZ_MAKS, lapor, 'Memuat turun...'); } catch (e) {
    if (e.kod === 'URL_DISEKAT') throw ralatPengguna('HALAMAN_DISEKAT',
      'Alamat ini tidak dapat dibaca. Sebab yang mungkin: (1) laman ini tidak membenarkan browser membaca kandungannya dari laman lain (sekatan keselamatan "CORS"), (2) alamat tidak wujud, atau (3) tiada sambungan internet. Browser tidak memberitahu UHDE sebab yang tepat. ' +
      'UHDE tidak menggunakan proxy atau server luar untuk memintasnya, kerana data anda akan melalui pihak ketiga. ' +
      'Cara lain: minta pemilik dashboard pautan Google Sheets / fail data, atau muat turun fail dan import dari komputer.');
    throw e;
  }
  if (!nampakHtml(h.bait, h.jenisKandungan)) {
    // Alamat ini sendiri fail data
    const format = formatDaripada(h.bait, h.jenisKandungan, url);
    const sumber = { jenis: `URL (${format.toUpperCase()})`, nama: h.namaFail || new URL(url).hostname, saiz: h.bait.length, dari: 'url' };
    return { terus: await prosesBuffer(h.bait.buffer, format, sumber, barisHeader, lapor) };
  }
  return kesanDariHalaman(url, penyahkod.decode(h.bait), lapor);
}

async function kesanSheetSahaja(url, lapor) {
  const teks = url;
  return kesanDariTeks(url, 'Google Sheets', [{ dari: url, teks }], 0, [], lapor);
}

async function kesanDariHalaman(urlHalaman, html, lapor) {
  const tajuk = ((html.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1] || '').replace(/\s+/g, ' ').trim() || new URL(urlHalaman).hostname;
  const teksDiimbas = [{ dari: urlHalaman, teks: html }];
  const { skrip, bingkai, pautan } = pautanHtml(html, urlHalaman);
  const nota = [];

  // Bingkai (iframe) dan pautan biasa yang menunjuk terus ke Google Sheets / fail data dimasukkan sebagai teks untuk diimbas
  teksDiimbas.push({ dari: 'pautan dalam halaman', teks: [...bingkai, ...pautan].map(u => `"${u}"`).join('\n') });

  // Baca fail kod laman itu (bukan library umum)
  const giliran = skrip.filter(u => !skripLibrary(u));
  const diabaikan = skrip.length - giliran.length;
  const dilawat = new Set();
  let bilSkrip = 0, skripGagal = 0;
  while (giliran.length && bilSkrip < HAD_SKRIP) {
    const u = giliran.shift();
    if (dilawat.has(u)) continue;
    dilawat.add(u);
    bilSkrip++;
    lapor(5 + bilSkrip * 2, `Mengimbas fail kod ${bilSkrip}...`);
    try {
      const k = await ambilUrl(u, HAD_HALAMAN);
      const t = penyahkod.decode(k.bait);
      teksDiimbas.push({ dari: u, teks: t });
      for (const lagi of importDalamSkrip(t, u)) if (!dilawat.has(lagi) && !skripLibrary(lagi)) giliran.push(lagi);
    } catch {
      skripGagal++;
    }
  }
  if (skripGagal) nota.push(`${skripGagal} fail kod laman ini tidak dapat dibaca (mungkin disekat oleh laman itu). Sumber dalam fail itu mungkin tidak dikesan.`);
  return kesanDariTeks(urlHalaman, tajuk, teksDiimbas, bilSkrip, nota, lapor, diabaikan);
}

async function kesanDariTeks(urlHalaman, tajuk, teksDiimbas, bilSkrip, nota, lapor, diabaikan = 0) {
  // 1. Kumpul calon
  const sheets = new Map(); // id -> { id, terbit, gid:Set, namaTab:Set, ... }
  const dapat = (id, terbit) => {
    if (!sheets.has(id)) sheets.set(id, { id, terbit, gid: new Set(), namaTab: new Set(), dibina: false });
    return sheets.get(id);
  };
  const appsScript = new Set(), failData = new Set();
  for (const { teks } of teksDiimbas) {
    cariSheet(teks, dapat);
    for (const m of teks.matchAll(RE_APPS_SCRIPT)) appsScript.add(m[0]);
    for (const m of teks.matchAll(RE_FAIL_DATA)) {
      const v = m[1];
      if (FAIL_BUKAN_DATA.test(v) || /\$\{|\s/.test(v) || /docs\.google\.com/.test(v)) continue;
      try { const u = new URL(v, urlHalaman); if (u.protocol === 'https:') failData.add(u.href); } catch { /* abaikan */ }
    }
  }

  const calon = [];
  const tambahCalon = (c) => { if (calon.length < HAD_CALON) calon.push({ id: crypto.randomUUID(), ...c }); };
  for (const s of sheets.values()) {
    const asas = s.terbit ? `https://docs.google.com/spreadsheets/d/e/${s.id}/pub?output=csv` : `https://docs.google.com/spreadsheets/d/${s.id}/export?format=csv`;
    const cara = s.dariPembolehUbah ? 'ID dijumpai dalam kod (pemboleh ubah)' : s.dariApi ? 'Dijumpai melalui pautan Google Sheets API' : 'Pautan Google Sheets dalam kod';
    if (s.gid.size) {
      for (const g of s.gid) tambahCalon({ jenis: 'Google Sheets', idSheet: s.id, gid: g, url: `${asas}&gid=${g}`, cara });
    }
    for (const n of s.namaTab) {
      if (s.terbit) continue;
      tambahCalon({ jenis: 'Google Sheets', idSheet: s.id, namaTabKod: n, url: `https://docs.google.com/spreadsheets/d/${s.id}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(n)}`, cara });
    }
    if (!s.gid.size && !s.namaTab.size) {
      tambahCalon({ jenis: 'Google Sheets', idSheet: s.id, gid: '0', url: `${asas}&gid=0`, cara, nota: 'Nombor tab (GID) tidak dijumpai dalam kod. Hanya tab pertama dicuba.' });
    }
  }
  for (const u of appsScript) tambahCalon({ jenis: 'Google Apps Script', url: u, cara: 'Pautan Apps Script dalam kod' });
  for (const u of failData) tambahCalon({ jenis: 'Fail data', url: u, cara: 'Pautan fail dalam kod' });

  // 2. Cuba baca setiap calon
  let n = 0;
  for (const c of calon) {
    n++;
    lapor(40 + (n / Math.max(1, calon.length)) * 55, `Mencuba sumber ${n} daripada ${calon.length}...`);
    await cubaCalon(c, tajuk);
  }

  // Satu fail JSON mungkin fail tetapan yang menyimpan pautan Google Sheets: imbas sekali lagi
  const tambahan = calon.filter(c => c.jenis === 'Fail data' && c.teksTetapan);
  if (tambahan.length) {
    const sebelum = calon.length;
    const r = await kesanDariTeksTambahan(tambahan, urlHalaman, tajuk);
    for (const c of r) if (!calon.some(x => x.url === c.url)) calon.push(c);
    if (calon.length > sebelum) nota.push('Sebahagian sumber dijumpai di dalam fail tetapan (JSON) laman itu.');
  }

  if (!calon.length) {
    nota.push(bilSkrip
      ? `Tiada pautan sumber data dijumpai dalam halaman dan ${bilSkrip} fail kodnya. Dashboard ini mungkin mengambil data melalui sistem yang memerlukan log masuk, kunci API, atau pautan yang dibina dengan cara yang tidak dapat dikesan.`
      : 'Tiada pautan sumber data dijumpai dalam halaman ini.');
  }
  return {
    halaman: { url: urlHalaman, tajuk },
    imbasan: { bilSkrip, diabaikan },
    calon: calon.map(({ teksTetapan, ...c }) => c),
    nota,
  };
}

async function kesanDariTeksTambahan(fail, urlHalaman, tajuk) {
  const sheets = new Map();
  const dapat = (id, terbit) => { if (!sheets.has(id)) sheets.set(id, { id, terbit, gid: new Set(), namaTab: new Set() }); return sheets.get(id); };
  for (const f of fail) cariSheet(f.teksTetapan, dapat);
  const keluar = [];
  for (const s of sheets.values()) {
    const asas = s.terbit ? `https://docs.google.com/spreadsheets/d/e/${s.id}/pub?output=csv` : `https://docs.google.com/spreadsheets/d/${s.id}/export?format=csv`;
    const gid = s.gid.size ? [...s.gid] : ['0'];
    for (const g of gid) {
      const c = { id: crypto.randomUUID(), jenis: 'Google Sheets', idSheet: s.id, gid: g, url: `${asas}&gid=${g}`, cara: 'Dijumpai dalam fail tetapan JSON' };
      await cubaCalon(c, tajuk);
      keluar.push(c);
    }
  }
  return keluar;
}

/** Cuba baca satu calon dan isi maklumat ringkas (bilangan rekod, kolum). Data disimpan sementara dalam memori. */
async function cubaCalon(c, tajuk) {
  try {
    let h;
    try {
      h = await ambilUrl(c.url, SAIZ_MAKS);
    } catch (e) {
      // Cara alternatif Google (gviz) jika pautan eksport biasa disekat. Lebih lemah: Google meneka jenis
      // setiap kolum dan sel yang jenisnya berbeza mungkin dikosongkan, jadi pengguna diberi amaran.
      if (c.jenis !== 'Google Sheets' || c.idSheet === undefined || /gviz/.test(c.url) || !/\/export\?/.test(c.url)) throw e;
      const alt = `https://docs.google.com/spreadsheets/d/${c.idSheet}/gviz/tq?tqx=out:csv&gid=${c.gid}`;
      h = await ambilUrl(alt, SAIZ_MAKS);
      c.url = alt;
      c.nota = 'Dibaca melalui cara alternatif Google (gviz). Sel yang jenisnya berbeza daripada kebanyakan sel dalam kolum itu mungkin kosong. Semak preview dengan teliti.';
    }
    if (nampakHtml(h.bait, h.jenisKandungan)) {
      c.ok = false;
      c.sebab = c.jenis === 'Google Sheets'
        ? 'Google memulangkan halaman log masuk, bukan data. Sheet ini tidak dikongsi secara umum ("Anyone with the link" atau "Publish to web").'
        : 'Alamat ini memulangkan laman web, bukan data (mungkin memerlukan log masuk).';
      return;
    }
    const format = formatDaripada(h.bait, h.jenisKandungan, c.url);
    const r = kiraRingkas(h.bait, format);
    // Nama fail daripada Google biasanya "Nama Spreadsheet - Nama Tab.csv"
    if (h.namaFail && !/^data\.csv$/i.test(h.namaFail)) {
      const asas = h.namaFail.replace(/\.(csv|tsv|json|xlsx?)$/i, '');
      const sempang = asas.lastIndexOf(' - ');
      if (c.jenis === 'Google Sheets' && sempang > 0) { c.namaSumber = asas.slice(0, sempang); c.namaTab = asas.slice(sempang + 3); }
      else c.namaSumber = asas;
    }
    if (!c.namaSumber) c.namaSumber = c.jenis === 'Google Sheets' ? `Google Sheets (${c.idSheet.slice(0, 6)}...${c.idSheet.slice(-4)}) dari "${tajuk}"` : (new URL(c.url).pathname.split('/').pop() || new URL(c.url).hostname);
    if (!c.namaTab) c.namaTab = c.namaTabKod || (c.gid !== undefined ? `Tab GID ${c.gid}` : '-');
    c.ok = r.bilRekod > 0 || r.bilKolum > 0;
    c.bilRekod = r.bilRekod; c.bilKolum = r.bilKolum; c.kolum = r.kolum; c.format = format; c.saiz = h.bait.length;
    if (!c.ok) c.sebab = 'Sumber dapat dibaca tetapi kosong.';
    if (r.pautanSheet) c.teksTetapan = r.teksPenuh;
    cacheCalon.set(c.id, { bait: h.bait, format, sumber: { jenis: c.jenis === 'Google Sheets' ? 'Google Sheets' : `URL (${format.toUpperCase()})`, nama: `${c.namaSumber}${c.namaTab && c.namaTab !== '-' ? ' - ' + c.namaTab : ''}`, saiz: h.bait.length, dari: 'url' } });
  } catch (e) {
    c.ok = false;
    c.sebab = e && e.pengguna ? (c.jenis === 'Google Sheets' && e.kod === 'URL_DISEKAT'
      ? 'Google menolak permintaan. Biasanya kerana sheet ini peribadi (perlu log masuk) atau tab ini tidak wujud lagi.'
      : e.message) : 'Tidak dapat dibaca.';
  }
}

/** Kiraan ringkas tanpa mengubah data aktif. */
function kiraRingkas(bait, format) {
  if (format === 'excel') return { bilRekod: -1, bilKolum: -1, kolum: [] }; // dikira semasa preview
  const { teks } = nyahkodTeks(bait.buffer.slice(bait.byteOffset, bait.byteOffset + bait.byteLength));
  if (format === 'json') {
    let obj;
    try { obj = JSON.parse(teks); } catch { return { bilRekod: 0, bilKolum: 0, kolum: [] }; }
    const senarai = cariSenarai(obj);
    const pertama = senarai[0];
    const kolum = Array.isArray(pertama) ? pertama.map(String) : (pertama && typeof pertama === 'object' ? Object.keys(pertama) : []);
    const pautanSheet = /docs\.google\.com\/spreadsheets|spreadsheet_?id|sheet_?id/i.test(teks) && teks.length < HAD_HALAMAN;
    return { bilRekod: Array.isArray(pertama) ? Math.max(0, senarai.length - 1) : senarai.length, bilKolum: kolum.length, kolum: kolum.slice(0, 12), pautanSheet, teksPenuh: pautanSheet ? teks : null };
  }
  const t = teks.includes('\r') ? teks.replace(/\r\n?/g, '\n') : teks;
  const hasil = Papa.parse(t, { delimiter: '', skipEmptyLines: 'greedy' });
  const baris = hasil.data || [];
  const kepala = baris[0] || [];
  return { bilRekod: Math.max(0, baris.length - 1), bilKolum: kepala.length, kolum: kepala.slice(0, 12).map(String) };
}

/** Pengguna memilih satu sumber yang dikesan: baca untuk preview (sama seperti import biasa). */
async function importCalon({ id, barisHeader }, lapor) {
  perluKunci();
  const c = cacheCalon.get(id);
  if (!c) throw ralatPengguna('CALON_TAMAT', 'Data sumber ini sudah tiada dalam memori (mungkin UHDE telah dikunci). Sila tekan "Kesan & baca" sekali lagi.');
  const salinan = c.bait.slice().buffer;
  return prosesBuffer(salinan, c.format, { ...c.sumber }, barisHeader, lapor);
}

ARAHAN.kesanUrl = kesanUrl;
ARAHAN.importCalon = importCalon;
ARAHAN.buangCalon = async () => { cacheCalon.clear(); return true; };
