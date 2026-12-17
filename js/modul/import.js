// UHDE - modul/import.js  (Fasa 2)
// Modul Data Import: pilih fail atau URL, baca struktur data,
// papar ringkasan, jenis kolum, amaran dan preview, kemudian simpan.

import { el, isiSemula, nombor, saizFail, toast, ralat, tunjukLoading, kemaskiniLoading, tutupLoading } from '../teras/mesej.js?v=1.1';
import { arahan } from '../teras/pekerja.js?v=1.1';
import { tetap } from '../teras/keadaan.js?v=1.1';

export const LABEL_JENIS = {
  teks: 'Teks',
  nombor: 'Nombor',
  tarikh: 'Tarikh',
  ic: 'No. IC',
  kategori: 'Kategori',
  kosong: 'Kosong',
};
const JENIS_BOLEH_PILIH = ['teks', 'nombor', 'tarikh', 'ic', 'kategori'];
const SAIZ_MAKS_FAIL = 300 * 1024 * 1024; // 300 MB

let alat = { pergiKe: () => {}, kemaskiniDashboard: () => {} };
let modPaparan = 'tiada'; // 'tiada' | 'baharu' (belum disimpan) | 'tersimpan'
let ringkasanSemasa = null;

export function mula(alatan) {
  alat = alatan;

  // Tab sumber
  document.querySelector('#skrin-import .tab-bar').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tab]');
    if (!b) return;
    for (const x of document.querySelectorAll('#skrin-import .tab-bar button')) x.classList.toggle('aktif', x === b);
    for (const x of document.querySelectorAll('#skrin-import [data-tab-isi]')) x.classList.toggle('tersembunyi', x.dataset.tabIsi !== b.dataset.tab);
  });

  // Fail: klik atau seret
  const zon = document.getElementById('zon-fail');
  const input = document.getElementById('input-fail');
  zon.addEventListener('click', () => input.click());
  zon.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
  zon.addEventListener('dragover', (e) => { e.preventDefault(); zon.classList.add('atas'); });
  zon.addEventListener('dragleave', () => zon.classList.remove('atas'));
  zon.addEventListener('drop', (e) => {
    e.preventDefault();
    zon.classList.remove('atas');
    const f = e.dataTransfer?.files?.[0];
    if (f) bacaFail(f);
  });
  input.addEventListener('change', () => {
    const f = input.files?.[0];
    if (f) bacaFail(f);
    input.value = '';
  });

  // URL
  document.getElementById('butang-baca-url').addEventListener('click', bacaUrl);
  document.getElementById('input-url').addEventListener('keydown', (e) => { if (e.key === 'Enter') bacaUrl(); });

  // Baris header
  document.getElementById('input-baris-header').addEventListener('change', async () => {
    if (modPaparan !== 'baharu') return;
    await jalan('Menyusun semula kolum...', () => arahan('tukarHeader', { barisHeader: barisHeader() }, kemaskiniLoading));
  });

  document.getElementById('butang-simpan').addEventListener('click', simpan);
  document.getElementById('butang-batal').addEventListener('click', batal);
}

function barisHeader() {
  const n = parseInt(document.getElementById('input-baris-header').value, 10);
  return Number.isFinite(n) && n >= 1 ? Math.min(n, 50) : 1;
}

/** Jalankan satu arahan dengan paparan loading dan pengendalian ralat. */
async function jalan(mesej, fungsi) {
  tunjukLoading(mesej, true);
  try {
    const hasil = await fungsi();
    modPaparan = 'baharu';
    papar(hasil);
    return hasil;
  } catch (e) {
    ralat(e.message);
    return null;
  } finally {
    tutupLoading();
  }
}

async function bacaFail(fail) {
  const nama = fail.name || '';
  const sambungan = nama.toLowerCase().split('.').pop();
  if (!['xlsx', 'xls', 'csv', 'txt', 'json'].includes(sambungan)) {
    ralat(`Jenis fail ".${sambungan}" tidak disokong. Gunakan Excel (.xlsx, .xls), CSV (.csv, .txt) atau JSON (.json).`);
    return;
  }
  if (fail.size === 0) { ralat('Fail ini kosong (0 bait).'); return; }
  if (fail.size > SAIZ_MAKS_FAIL) {
    ralat(`Fail ini terlalu besar (${saizFail(fail.size)}). Had semasa ialah ${saizFail(SAIZ_MAKS_FAIL)}. Cuba pecahkan fail atau simpan sebagai CSV.`);
    return;
  }
  if (sambungan === 'xlsx' || sambungan === 'xls') {
    if (fail.size > 50 * 1024 * 1024) toast('Fail Excel yang besar mungkin mengambil masa lebih seminit untuk dibaca. Sila tunggu.', 'amaran', 8000);
  }
  document.getElementById('input-nama-set').value = nama.replace(/\.[^.]+$/, '');
  await jalan(`Membaca ${nama}...`, () => arahan('bacaFail', { fail, barisHeader: barisHeader() }, kemaskiniLoading));
}

async function bacaUrl() {
  const url = document.getElementById('input-url').value.trim();
  if (!url) { ralat('Sila masukkan alamat URL.'); return; }
  let u;
  try { u = new URL(url); } catch { ralat('Alamat URL tidak sah. Pastikan ia bermula dengan https://'); return; }
  if (u.protocol !== 'https:') { ralat('Hanya alamat https:// dibenarkan untuk keselamatan.'); return; }
  document.getElementById('input-nama-set').value = '';
  document.getElementById('panel-kesan').classList.add('tersembunyi');
  tunjukLoading('Membaca alamat dan mengesan sumber data...', true);
  let h;
  try {
    h = await arahan('kesanUrl', { url, barisHeader: barisHeader() }, kemaskiniLoading);
  } catch (e) {
    ralat(e.message);
    return;
  } finally {
    tutupLoading();
  }
  if (h.terus) { modPaparan = 'baharu'; papar(h.terus); return; }
  paparKesan(h);
}

// ---------------- v1.1: Auto URL Data Detection ----------------

/** Papar senarai sumber data yang dikesan daripada dashboard / laman web. */
function paparKesan(h) {
  const panel = document.getElementById('panel-kesan');
  panel.classList.remove('tersembunyi');
  document.getElementById('panel-hasil').classList.add('tersembunyi');
  const boleh = h.calon.filter(c => c.ok).length;
  document.getElementById('kesan-tajuk').textContent = `Sumber data dikesan: ${h.halaman.tajuk}`;
  document.getElementById('kesan-info').textContent =
    `${h.calon.length} sumber dijumpai, ${boleh} boleh dibaca. Diimbas: halaman utama` +
    (h.imbasan.bilSkrip ? ` dan ${h.imbasan.bilSkrip} fail kod` : '') +
    (h.imbasan.diabaikan ? ` (${h.imbasan.diabaikan} library umum diabaikan)` : '') + '.';
  const baris = h.calon.map(c => el('tr', {},
    el('td', { kelas: 'bungkus' }, el('strong', {}, c.namaSumber || c.jenis), el('div', { kelas: 'teks-lembut kecil' }, c.jenis + ' \u00b7 ' + c.cara)),
    el('td', {}, c.namaTab || '-'),
    el('td', { kelas: 'nombor' }, c.ok ? (c.bilRekod >= 0 ? nombor(c.bilRekod) : 'Excel') : '-'),
    el('td', { kelas: 'nombor' }, c.ok && c.bilKolum >= 0 ? nombor(c.bilKolum) : '-'),
    el('td', { kelas: 'bungkus' }, c.ok
      ? [el('span', { kelas: 'lencana hijau' }, 'Boleh dibaca'), c.kolum && c.kolum.length ? el('div', { kelas: 'teks-lembut kecil' }, 'Kolum: ' + c.kolum.slice(0, 6).join(', ') + (c.bilKolum > 6 ? ', ...' : '')) : null, c.nota ? el('div', { kelas: 'teks-lembut kecil' }, c.nota) : null]
      : [el('span', { kelas: 'lencana merah' }, 'Tidak dapat dibaca'), el('div', { kelas: 'kecil' }, c.sebab || '')]),
    el('td', {}, c.ok ? el('button', { kelas: 'butang kecil', onclick: () => previewCalon(c) }, 'Preview & import') : null)));
  isiSemula(document.getElementById('kesan-jadual'), h.calon.length
    ? el('table', { kelas: 'jadual' },
      el('thead', {}, el('tr', {}, el('th', {}, 'Sumber'), el('th', {}, 'Tab'), el('th', {}, 'Rekod'), el('th', {}, 'Kolum'), el('th', {}, 'Status'), el('th', {}, ''))),
      el('tbody', {}, baris))
    : el('p', { kelas: 'teks-lembut' }, 'Tiada sumber data dijumpai.'));
  isiSemula(document.getElementById('kesan-nota'), (h.nota || []).map(n => el('li', { kelas: 'info' }, n)));
}

async function previewCalon(c) {
  document.getElementById('input-nama-set').value = [c.namaSumber, c.namaTab && c.namaTab !== '-' ? c.namaTab : null].filter(Boolean).join(' - ').slice(0, 80);
  await jalan(`Menyediakan preview ${c.namaTab || ''}...`, () => arahan('importCalon', { id: c.id, barisHeader: barisHeader() }, kemaskiniLoading));
}

async function simpan() {
  const nama = document.getElementById('input-nama-set').value.trim();
  if (!nama) { ralat('Sila beri nama set data.'); document.getElementById('input-nama-set').focus(); return; }
  tunjukLoading('Menyulit dan menyimpan set data...', true);
  try {
    const meta = await arahan('simpanSetData', { nama }, kemaskiniLoading);
    tetap('setDataAktif', meta);
    toast(`Set data "${meta.nama}" disimpan (${nombor(meta.bilRekod)} rekod).`);
    reset();
    alat.pergiKe('explorer');
  } catch (e) {
    ralat(e.message);
  } finally {
    tutupLoading();
  }
}

async function batal() {
  try { await arahan('buangSementara'); } catch { /* abaikan */ }
  reset();
  toast('Import dibatalkan. Tiada data disimpan.');
}

function reset() {
  modPaparan = 'tiada';
  ringkasanSemasa = null;
  document.getElementById('panel-hasil').classList.add('tersembunyi');
  document.getElementById('input-url').value = '';
}

/** Papar set data yang sudah disimpan (dibuka dari Dashboard). */
export function paparSetTersimpan(hasil) {
  modPaparan = 'tersimpan';
  papar(hasil.ringkasan, hasil.meta);
}

// ======================= PAPARAN =======================

function papar(r, metaTersimpan = null) {
  ringkasanSemasa = r;
  const tersimpan = !!metaTersimpan;
  document.getElementById('panel-hasil').classList.remove('tersembunyi');
  document.getElementById('panel-simpan').classList.toggle('tersembunyi', tersimpan);
  document.getElementById('hasil-tajuk').textContent = tersimpan ? `Set data: ${metaTersimpan.nama}` : 'Ringkasan data (belum disimpan)';
  const s = r.sumber || {};
  document.getElementById('hasil-sumber').textContent = [s.jenis, s.nama, s.saiz ? saizFail(s.saiz) : null].filter(Boolean).join(' \u00b7 ');

  // Pilihan sheet Excel
  const kawalan = document.getElementById('kawalan-sheet');
  if (!tersimpan && r.sheets && r.sheets.length > 1) {
    const pilih = el('select', { 'aria-label': 'Pilih sheet' }, r.sheets.map(n => el('option', { value: n, selected: n === r.sheetAktif }, n)));
    pilih.addEventListener('change', () => jalan(`Membaca sheet "${pilih.value}"...`,
      () => arahan('tukarSheet', { namaSheet: pilih.value, barisHeader: barisHeader() }, kemaskiniLoading)));
    isiSemula(kawalan, el('label', { kelas: 'kecil' }, 'Sheet: ', pilih));
  } else if (r.sheetAktif) {
    isiSemula(kawalan, el('span', { kelas: 'lencana' }, `Sheet: ${r.sheetAktif}`));
  } else {
    isiSemula(kawalan);
  }

  // Kad statistik
  const peratusKosong = r.jumSel ? (r.bilSelKosong / r.jumSel * 100) : 0;
  isiSemula(document.getElementById('hasil-statistik'),
    kadStat('Jumlah rekod', nombor(r.bilRekod), r.bilBarisKosongDiabai ? `${nombor(r.bilBarisKosongDiabai)} baris kosong diabaikan` : 'tidak termasuk baris tajuk'),
    kadStat('Jumlah kolum', nombor(r.bilKolum), null, 'navy'),
    kadStat('Kolum kosong sepenuhnya', nombor(r.kolum.filter(k => k.jenisDiteka === 'kosong').length), null, r.kolum.some(k => k.jenisDiteka === 'kosong') ? 'kuning' : ''),
    kadStat('Sel kosong', peratusKosong.toFixed(1) + '%', `${nombor(r.bilSelKosong)} daripada ${nombor(r.jumSel)} sel`, 'navy'),
  );

  // Amaran
  const amaran = [...(r.amaran || [])];
  for (const k of r.kolum) for (const a of k.amaran || []) amaran.push({ tahap: a.tahap, mesej: `Kolum "${k.nama}": ${a.mesej}` });
  if (!amaran.length) amaran.push({ tahap: 'hijau', mesej: 'Tiada masalah struktur ditemui.' });
  isiSemula(document.getElementById('hasil-amaran'), amaran.map(a => el('li', { kelas: a.tahap === 'kuning' ? '' : a.tahap }, a.mesej)));

  // Jadual kolum
  const baris = r.kolum.map((k, i) => {
    let jenisSel;
    if (k.jenisDiteka === 'kosong' && k.jenis === 'kosong') {
      jenisSel = el('span', { kelas: 'lencana kuning' }, 'Kosong');
    } else {
      const pilih = el('select', { 'aria-label': `Jenis untuk kolum ${k.nama}`, disabled: tersimpan },
        JENIS_BOLEH_PILIH.map(j => el('option', { value: j, selected: j === k.jenis }, LABEL_JENIS[j] + (j === k.jenisDiteka ? ' (diteka)' : ''))));
      pilih.addEventListener('change', () => jalan('Mengemas kini jenis kolum...',
        () => arahan('tukarJenis', { indeks: i, jenis: pilih.value })));
      jenisSel = pilih;
    }
    const pKosong = r.bilRekod ? (k.bilKosong / r.bilRekod * 100) : 0;
    return el('tr', {},
      el('td', { kelas: 'no' }, i + 1),
      el('td', {}, el('strong', {}, k.nama)),
      el('td', {}, jenisSel),
      el('td', { kelas: 'no' }, `${nombor(k.bilKosong)} (${pKosong.toFixed(1)}%)`),
      el('td', { kelas: 'no' }, (k.unikTepat ? '' : '> ') + nombor(k.bilUnik)),
      el('td', { kelas: 'bungkus' }, k.contoh.length ? k.contoh.join('  |  ') : el('span', { kelas: 'teks-lembut' }, '(tiada)')),
      el('td', {}, (k.amaran || []).length ? el('span', { kelas: 'lencana kuning' }, `${k.amaran.length} amaran`) : el('span', { kelas: 'lencana hijau' }, 'OK')),
    );
  });
  isiSemula(document.getElementById('jadual-kolum'), el('table', { kelas: 'jadual' },
    el('thead', {}, el('tr', {}, ['#', 'Nama kolum', 'Jenis data', 'Kosong', 'Nilai unik', 'Contoh nilai', 'Status'].map(h => el('th', {}, h)))),
    el('tbody', {}, baris)));

  // Preview
  const kepala = el('tr', {}, el('th', {}, '#'), r.kolum.map(k => el('th', {}, k.nama)));
  const badan = r.preview.map((row, i) => el('tr', {},
    el('td', { kelas: 'no' }, i + 1),
    row.map(v => v === '' ? el('td', { kelas: 'kosong' }, '(kosong)') : el('td', {}, v))));
  isiSemula(document.getElementById('jadual-preview'), el('table', { kelas: 'jadual' }, el('thead', {}, kepala), el('tbody', {}, badan)));

  document.getElementById('panel-hasil').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function kadStat(label, nilai, nota, warna = '') {
  return el('div', { kelas: 'kad-stat ' + warna },
    el('div', { kelas: 'label' }, label),
    el('div', { kelas: 'nilai' }, nilai),
    nota ? el('div', { kelas: 'nota' }, nota) : null);
}
