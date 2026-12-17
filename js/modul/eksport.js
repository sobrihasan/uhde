// UHDE - modul/eksport.js  (Fasa 8)
// Modul Data Export: muat turun data (semua / ditapis / kolum terpilih) ke Excel, CSV atau PDF,
// laporan statistik (Excel/PDF) dan hasil perbandingan (Excel/CSV/PDF).
// Fail dibina oleh pekerja data dalam browser; tiada data dihantar ke server.

import { el, isiSemula, nombor, ralat, toast, tunjukLoading, kemaskiniLoading, tutupLoading } from '../teras/mesej.js?v=1.1';
import { arahan } from '../teras/pekerja.js?v=1.1';
import { tetap } from '../teras/keadaan.js?v=1.1';
import * as stor from '../teras/stor.js?v=1.1';
import { keadaanLaporan } from './analytics.js?v=1.1';

const $ = (id) => document.getElementById(id);
const LABEL_JENIS = { teks: 'teks', nombor: 'nombor', tarikh: 'tarikh', ic: 'No KP', kategori: 'kategori', kosong: 'kosong' };
let konteks = null;
let idKolumDipapar = null;

export function mula() {
  $('ek-tab').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tab]');
    if (!b) return;
    for (const x of $('ek-tab').querySelectorAll('button')) x.classList.toggle('aktif', x === b);
    for (const t of ['data', 'laporan', 'banding']) $(`ek-panel-${t}`).classList.toggle('tersembunyi', t !== b.dataset.tab);
  });
  $('ek-buka').addEventListener('click', bukaSet);
  $('ek-kolum-semua').addEventListener('click', () => tandaKolum(true));
  $('ek-kolum-tiada').addEventListener('click', () => tandaKolum(false));
  $('ek-kolum').addEventListener('change', kiraKolum);
  for (const r of document.querySelectorAll('input[name="ek-format"]')) r.addEventListener('change', paparPilihanFormat);
  for (const r of document.querySelectorAll('input[name="ek-b-format"]')) r.addEventListener('change', paparPilihanFormat);
  $('ek-muat-data').addEventListener('click', muatData);
  $('ek-muat-laporan').addEventListener('click', muatLaporan);
  $('ek-muat-banding').addEventListener('click', muatBanding);
}

export async function masuk() {
  try {
    konteks = await arahan('eksportKonteks');
  } catch (e) {
    ralat(e.message);
    return;
  }
  const s = konteks.set;
  $('ek-nama-set').textContent = s ? `${s.meta.nama} (${nombor(s.bilRekod)} rekod)` : 'Tiada set data dibuka';
  $('ek-tiada-set').classList.toggle('tersembunyi', !!s);
  if (!s) await isiPilihanSet();
  for (const t of ['data', 'laporan']) {
    $(`ek-${t}-tiada`).classList.toggle('tersembunyi', !!s);
    $(`ek-${t}-borang`).classList.toggle('tersembunyi', !s);
  }
  if (s) {
    const t = konteks.tapisan;
    $('ek-label-semua').textContent = `Semua rekod (${nombor(s.bilRekod)})`;
    $('ek-sumber-tapisan').disabled = !t;
    $('ek-l-sumber-tapisan').disabled = !t;
    $('ek-label-tapisan').textContent = t ? `Rekod tapisan aktif sahaja (${nombor(t.bil)}): ${t.ringkasan}` : 'Rekod tapisan aktif (tiada tapisan aktif; guna Smart Filter dahulu)';
    $('ek-l-label-tapisan').textContent = t ? `Rekod tapisan aktif sahaja (${nombor(t.bil)})` : 'Rekod tapisan aktif (tiada tapisan aktif)';
    if (!t) {
      document.querySelector('input[name="ek-sumber"][value="semua"]').checked = true;
      document.querySelector('input[name="ek-l-sumber"][value="semua"]').checked = true;
    }
    // Senarai kolum: dibina semula hanya jika set data bertukar (pilihan pengguna dikekalkan)
    const kunciSet = s.meta.id + '|' + s.kolum.join('\u0001');
    if (idKolumDipapar !== kunciSet) {
      idKolumDipapar = kunciSet;
      isiSemula($('ek-kolum'), s.kolum.map((k, j) => el('label', {},
        el('input', { type: 'checkbox', value: k, checked: true }), el('span', {}, k),
        el('span', { kelas: 'teks-lembut kecil' }, ` ${LABEL_JENIS[s.jenis[j]] || s.jenis[j]}`))));
      $('ek-nama-fail').value = s.meta.nama;
      $('ek-l-nama-fail').value = `Laporan ${s.meta.nama}`;
    }
    kiraKolum();
    paparAnalitik();
  }
  // Perbandingan
  const b = konteks.banding;
  $('ek-banding-tiada').classList.toggle('tersembunyi', !!b);
  $('ek-banding-borang').classList.toggle('tersembunyi', !b);
  if (b) {
    $('ek-b-ringkasan').textContent = `A: ${b.a.meta.nama} · B: ${b.b.meta.nama} · kunci ${b.kolumKunci.join(' + ')}. Sama ${nombor(b.bil.sama)}, berubah ${nombor(b.bil.berubah)}, hanya dalam B ${nombor(b.bil.hanyaB)}, hanya dalam A ${nombor(b.bil.hanyaA)}, kunci pendua ${nombor(b.bil.penduaA + b.bil.penduaB)}, tiada kunci ${nombor(b.bil.kosongA + b.bil.kosongB)}.`;
    if (!$('ek-b-nama-fail').value) $('ek-b-nama-fail').value = `Perbandingan ${b.a.meta.nama} vs ${b.b.meta.nama}`;
  }
  paparPilihanFormat();
}

async function isiPilihanSet() {
  let senarai = [];
  try { senarai = await stor.senaraiSetData(); } catch { /* abaikan */ }
  isiSemula($('ek-pilih-set'), senarai.length
    ? senarai.map(s => el('option', { value: s.id }, `${s.nama} (${nombor(s.bilRekod)} rekod)`))
    : el('option', { value: '' }, 'Belum ada set data tersimpan'));
  $('ek-buka').disabled = !senarai.length;
}

async function bukaSet() {
  const id = $('ek-pilih-set').value;
  if (!id) return;
  tunjukLoading('Membuka dan menyahsulit set data...', true);
  try {
    const hasil = await stor.bukaSetData(id, kemaskiniLoading);
    tetap('setDataAktif', hasil.meta);
  } catch (e) {
    ralat(e.message);
  } finally {
    tutupLoading();
  }
  await masuk();
}

function tandaKolum(ya) {
  for (const i of $('ek-kolum').querySelectorAll('input')) i.checked = ya;
  kiraKolum();
}
const kolumDipilih = () => [...$('ek-kolum').querySelectorAll('input:checked')].map(i => i.value);
function kiraKolum() {
  const n = kolumDipilih().length;
  const jumlah = $('ek-kolum').querySelectorAll('input').length;
  $('ek-bil-kolum').textContent = `${n} daripada ${jumlah} kolum dipilih`;
}

const nilaiRadio = (nama) => document.querySelector(`input[name="${nama}"]:checked`)?.value;

function paparPilihanFormat() {
  $('ek-pilihan-csv').classList.toggle('tersembunyi', nilaiRadio('ek-format') !== 'csv');
  $('ek-b-pilih-kategori').classList.toggle('tersembunyi', nilaiRadio('ek-b-format') === 'xlsx');
}

function paparAnalitik() {
  const a = keadaanLaporan();
  const sama = a.idSet && konteks.set && a.idSet === konteks.set.meta.id;
  const item = [];
  if (sama && a.kad.length > 1) item.push(el('li', { kelas: 'hijau' }, `${a.kad.length} kad ringkasan`));
  if (sama && a.kumpulan) item.push(el('li', { kelas: 'hijau' }, `Kumpulan: ${a.kumpulan.ukuran.label} mengikut ${a.kumpulan.kolum} (${a.kumpulan.baris.length} baris${a.carta.some(c => c.nama === 'kumpulan') ? ', dengan carta' : ''})`));
  if (sama && a.silang) item.push(el('li', { kelas: 'hijau' }, `Jadual silang: ${a.silang.kolumBaris} mengikut ${a.silang.kolumLajur}${a.carta.some(c => c.nama === 'silang') ? ', dengan carta' : ''}`));
  if (!item.length) item.push(el('li', { kelas: 'info' }, 'Belum ada hasil Data Analytics untuk set data ini. Laporan akan mengandungi maklumat set data dan profil kolum sahaja. Untuk menambah jadual dan carta, jana dahulu di skrin Data Analytics.'));
  else item.push(el('li', { kelas: 'info' }, 'Hasil Analytics dimasukkan seperti yang dipaparkan kali terakhir di skrin Data Analytics (termasuk pilihan tapisan di skrin itu).'));
  isiSemula($('ek-l-analitik'), item);
}

// ======================= MUAT TURUN =======================

function simpanFail({ bait, nama, mime }) {
  const blob = new Blob([bait], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: nama });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function jalankan(mesej, jenis, data) {
  tunjukLoading(mesej, true);
  try {
    const h = await arahan(jenis, data, kemaskiniLoading);
    simpanFail(h);
    toast(`Fail "${h.nama}" dimuat turun${h.bilRekod !== undefined ? ` (${nombor(h.bilRekod)} rekod)` : ''}. Semak folder Downloads.`);
    if (h.nota) toast(h.nota, 'amaran', 9000);
    return h;
  } catch (e) {
    ralat(e.message);
    return null;
  } finally {
    tutupLoading();
  }
}

async function muatData() {
  const kolum = kolumDipilih();
  if (!kolum.length) { ralat('Pilih sekurang-kurangnya satu kolum.'); return; }
  const format = nilaiRadio('ek-format');
  // Fasa 10: amaran masa untuk Excel besar (ujian: 300,000 rekod mengambil kira-kira 20 saat)
  const bil = nilaiRadio('ek-sumber') === 'tapisan' && konteks.tapisan ? konteks.tapisan.bil : (konteks.set?.bilRekod || 0);
  const mesej = format === 'xlsx' && bil > 150000
    ? `Menyediakan fail Excel besar (${nombor(bil)} rekod). Ini mungkin mengambil masa hingga 30 saat. Untuk data sangat besar, format CSV lebih pantas dan ringan.`
    : 'Menyediakan fail data...';
  await jalankan(mesej, 'eksportData', {
    sumber: nilaiRadio('ek-sumber'), kolum, format,
    namaAsas: $('ek-nama-fail').value,
    pilihanCsv: { pemisah: $('ek-pemisah').value, icExcel: $('ek-ic-excel').checked, lindungFormula: $('ek-lindung').checked },
  });
}

async function muatLaporan() {
  const a = keadaanLaporan();
  const sama = a.idSet && konteks.set && a.idSet === konteks.set.meta.id;
  await jalankan('Menyediakan laporan statistik...', 'eksportLaporan', {
    format: nilaiRadio('ek-l-format'),
    gunaTapisan: nilaiRadio('ek-l-sumber') === 'tapisan',
    namaAsas: $('ek-l-nama-fail').value,
    analitik: sama ? { kad: a.kad.length > 1 ? a.kad : [], kumpulan: a.kumpulan, silang: a.silang } : {},
    carta: sama ? a.carta : [],
  });
}

async function muatBanding() {
  await jalankan('Menyediakan hasil perbandingan...', 'eksportBanding', {
    format: nilaiRadio('ek-b-format'),
    kategori: $('ek-b-kategori').value,
    namaAsas: $('ek-b-nama-fail').value,
  });
}
