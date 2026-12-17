// UHDE - app.js
// Permulaan aplikasi: skrin kunci, navigasi sidebar, dashboard dan tetapan.

import { el, isiSemula, nombor, saizFail, tarikhMasa, toast, ralat, sahkan, tunjukLoading, kemaskiniLoading, tutupLoading } from './teras/mesej.js?v=0.9';
import * as keselamatan from './teras/keselamatan.js?v=0.9';
import * as stor from './teras/stor.js?v=0.9';
import { dapat, tetap, dengar } from './teras/keadaan.js?v=0.9';
import * as modulImport from './modul/import.js?v=0.9';
import * as modulExplorer from './modul/explorer.js?v=0.9';
import * as modulFilter from './modul/filter.js?v=0.9';
import * as modulCleaning from './modul/cleaning.js?v=0.9';
import * as modulAnalytics from './modul/analytics.js?v=0.9';
import * as modulComparison from './modul/comparison.js?v=0.9';
import * as modulEksport from './modul/eksport.js?v=0.9';
import * as modulProjek from './modul/projek.js?v=0.9';

const TAJUK = {
  dashboard: 'Dashboard',
  import: 'Data Import',
  explorer: 'Data Explorer',
  filter: 'Smart Filter',
  cleaning: 'Data Cleaning',
  analytics: 'Data Analytics',
  comparison: 'Data Comparison',
  export: 'Data Export',
  projek: 'Projek',
  tetapan: 'Tetapan & Keselamatan',
};

// ======================= SKRIN KUNCI =======================

async function mulaSkrinKunci() {
  const masalah = keselamatan.semakSokongan();
  if (masalah) {
    document.getElementById('kunci-memuat').classList.add('tersembunyi');
    document.getElementById('mesej-tidak-sokong').textContent = masalah;
    document.getElementById('kunci-tidak-sokong').classList.remove('tersembunyi');
    return;
  }

  let status;
  try {
    status = await keselamatan.statusKunci();
  } catch (e) {
    document.getElementById('kunci-memuat').classList.add('tersembunyi');
    document.getElementById('mesej-tidak-sokong').textContent = e.message;
    document.getElementById('kunci-tidak-sokong').classList.remove('tersembunyi');
    return;
  }
  document.getElementById('kunci-memuat').classList.add('tersembunyi');

  const borangTetap = document.getElementById('borang-tetap');
  const borangBuka = document.getElementById('borang-buka');

  if (!status.adaKataLaluan) {
    borangTetap.classList.remove('tersembunyi');
    document.getElementById('kl-baru').focus();
    borangTetap.addEventListener('submit', async (e) => {
      e.preventDefault();
      const kl = document.getElementById('kl-baru').value;
      const kl2 = document.getElementById('kl-sahkan').value;
      const kotakRalat = document.getElementById('ralat-tetap');
      if (kl.length < 8) { kotakRalat.textContent = 'Kata laluan mesti sekurang-kurangnya 8 aksara.'; return; }
      if (kl !== kl2) { kotakRalat.textContent = 'Kedua-dua kata laluan tidak sama.'; return; }
      kotakRalat.textContent = '';
      tunjukLoading('Menyediakan kunci penyulitan...');
      try {
        await keselamatan.tetapKataLaluan(kl);
        masukAplikasi();
      } catch (err) {
        kotakRalat.textContent = err.message;
      } finally {
        tutupLoading();
      }
    });
  } else {
    borangBuka.classList.remove('tersembunyi');
    document.getElementById('kl-buka').focus();
    borangBuka.addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = document.getElementById('kl-buka');
      const kotakRalat = document.getElementById('ralat-buka');
      kotakRalat.textContent = '';
      tunjukLoading('Membuka kunci...');
      try {
        await keselamatan.bukaKunci(input.value);
        masukAplikasi();
      } catch (err) {
        kotakRalat.textContent = err.message;
        input.select();
      } finally {
        tutupLoading();
      }
    });
    document.getElementById('pautan-lupa').addEventListener('click', async (e) => {
      e.preventDefault();
      await padamSemuaDenganPengesahan();
    });
  }
}

async function masukAplikasi() {
  document.getElementById('kl-baru').value = '';
  document.getElementById('kl-sahkan').value = '';
  document.getElementById('kl-buka').value = '';
  document.getElementById('skrin-kunci').classList.add('tersembunyi');
  document.getElementById('aplikasi').classList.remove('tersembunyi');
  keselamatan.mulaKunciAuto();
  stor.mintaStoranKekal();
  modulImport.mula({ pergiKe, kemaskiniDashboard });
  modulExplorer.mula({ pergiKe, paparRingkasan });
  modulFilter.mula({ pergiKe, muatSemulaExplorer: () => modulExplorer.masuk() });
  modulCleaning.mula();
  modulAnalytics.mula();
  modulComparison.mula();
  modulEksport.mula();
  modulProjek.mula({ pergiKe });
  pergiKe('dashboard');
}

// ======================= NAVIGASI =======================

function pergiKe(skrin) {
  tetap('skrin', skrin);
  for (const b of document.querySelectorAll('#nav button')) {
    b.classList.toggle('aktif', b.dataset.skrin === skrin);
  }
  const ada = document.querySelector(`[data-skrin-isi="${skrin}"]`);
  for (const s of document.querySelectorAll('[data-skrin-isi]')) {
    s.classList.toggle('tersembunyi', s.dataset.skrinIsi !== (ada ? skrin : 'akan-datang'));
  }
  document.getElementById('tajuk-skrin').textContent = TAJUK[skrin] || 'UHDE';
  document.getElementById('sidebar').classList.remove('terbuka');
  if (skrin === 'dashboard') kemaskiniDashboard();
  if (skrin === 'tetapan') kemaskiniTetapan();
  if (skrin === 'explorer') modulExplorer.masuk();
  if (skrin === 'filter') modulFilter.masuk();
  if (skrin === 'cleaning') modulCleaning.masuk();
  if (skrin === 'analytics') modulAnalytics.masuk();
  if (skrin === 'comparison') modulComparison.masuk();
  if (skrin === 'export') modulEksport.masuk();
  if (skrin === 'projek') modulProjek.masuk();
  window.scrollTo(0, 0);
}

function sediaNavigasi() {
  document.getElementById('nav').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-skrin]');
    if (b && !b.disabled) pergiKe(b.dataset.skrin);
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pergi]');
    if (b) pergiKe(b.dataset.pergi);
  });
  document.getElementById('butang-menu').addEventListener('click', () => {
    document.getElementById('sidebar').classList.toggle('terbuka');
  });
  document.getElementById('butang-kunci').addEventListener('click', () => keselamatan.kunciSekarang());
  document.getElementById('butang-kunci-2').addEventListener('click', () => keselamatan.kunciSekarang());
  document.getElementById('butang-padam-semua').addEventListener('click', padamSemuaDenganPengesahan);

  dengar((kunci) => {
    if (kunci !== 'setDataAktif' && kunci !== 'projekAktif') return;
    const nilai = dapat('setDataAktif'), projek = dapat('projekAktif');
    const kotak = document.getElementById('set-aktif');
    const bahagianProjek = projek ? [el('span', { kelas: 'lencana teal' }, `Projek: ${projek.nama}`), ' '] : [];
    if (!nilai) isiSemula(kotak, bahagianProjek, 'Tiada set data aktif');
    else isiSemula(kotak, bahagianProjek, 'Set data aktif: ', el('strong', {}, nilai.nama), ` (${nombor(nilai.bilRekod)} rekod)`);
  });
}

// ======================= DASHBOARD =======================

async function kemaskiniDashboard() {
  const bekas = document.getElementById('senarai-set-data');
  let senarai = [];
  try {
    senarai = await stor.senaraiSetData();
  } catch (e) {
    ralat(e.message);
  }
  document.getElementById('stat-bil-set').textContent = nombor(senarai.length);
  document.getElementById('stat-jum-rekod').textContent = nombor(senarai.reduce((a, s) => a + (s.bilRekod || 0), 0));

  const storan = await stor.anggaranStoran();
  document.getElementById('stat-storan').textContent = storan ? saizFail(storan.digunakan) : '-';
  document.getElementById('stat-storan-nota').textContent = storan ? `daripada ${saizFail(storan.kuota)} yang dibenarkan browser` : '';

  if (!senarai.length) {
    isiSemula(bekas, el('div', { kelas: 'kosong-besar' },
      el('div', { kelas: 'ikon-besar' }, '\u{1F4C2}'),
      el('p', {}, 'Belum ada set data. Mulakan dengan mengimport fail Excel, CSV atau JSON.'),
      el('button', { kelas: 'butang', 'data-pergi': 'import' }, 'Import data')));
    return;
  }

  const aktif = dapat('setDataAktif');
  const badan = el('tbody', {}, senarai.map(s => el('tr', {},
    el('td', {}, el('strong', {}, s.nama), aktif?.id === s.id ? [' ', el('span', { kelas: 'lencana teal' }, 'Aktif')] : null),
    el('td', { kelas: 'no' }, nombor(s.bilRekod)),
    el('td', { kelas: 'no' }, nombor(s.bilKolum)),
    el('td', {}, s.sumber?.jenis || '-'),
    el('td', {}, tarikhMasa(s.dicipta)),
    el('td', {},
      el('button', { kelas: 'butang kecil', onclick: () => bukaSet(s) }, 'Buka'), ' ',
      el('button', { kelas: 'butang kecil bahaya', onclick: () => padamSet(s) }, 'Padam')),
  )));
  isiSemula(bekas, el('div', { kelas: 'bekas-jadual' }, el('table', { kelas: 'jadual' },
    el('thead', {}, el('tr', {}, ['Nama', 'Rekod', 'Kolum', 'Sumber', 'Diimport', 'Tindakan'].map(h => el('th', {}, h)))),
    badan)));
}

async function bukaSet(s) {
  tunjukLoading('Membuka dan menyahsulit set data...', true);
  try {
    const hasil = await stor.bukaSetData(s.id, kemaskiniLoading);
    tetap('setDataAktif', hasil.meta);
    pergiKe('explorer');
    toast(`Set data "${hasil.meta.nama}" dibuka.`);
  } catch (e) {
    ralat(e.message);
  } finally {
    tutupLoading();
  }
}

async function padamSet(s) {
  const ya = await sahkan({
    tajuk: 'Padam set data?',
    mesej: `Set data "${s.nama}" (${nombor(s.bilRekod)} rekod) akan dipadam daripada browser ini. Fail asal dalam komputer anda tidak terjejas.`,
    labelOk: 'Padam', bahaya: true,
  });
  if (!ya) return;
  try {
    await stor.padamSetData(s.id);
    if (dapat('setDataAktif')?.id === s.id) tetap('setDataAktif', null);
    toast('Set data dipadam.');
    kemaskiniDashboard();
  } catch (e) {
    ralat(e.message);
  }
}

/** Papar ringkasan kolum set data aktif (skrin Data Import, mod baca sahaja). */
function paparRingkasan(hasil) {
  pergiKe('import');
  modulImport.paparSetTersimpan(hasil);
}

// ======================= TETAPAN =======================

async function kemaskiniTetapan() {
  const storan = await stor.anggaranStoran();
  document.getElementById('tetapan-storan').textContent = storan
    ? `UHDE (dan laman ini) menggunakan kira-kira ${saizFail(storan.digunakan)} daripada ${saizFail(storan.kuota)} ruang yang dibenarkan oleh browser.`
    : 'Browser ini tidak memberi maklumat ruang storan.';
}

async function padamSemuaDenganPengesahan() {
  const ya = await sahkan({
    tajuk: 'Padam semua data UHDE?',
    mesej: 'Semua set data, tetapan dan kata laluan UHDE dalam browser ini akan dipadam. Fail asal dalam komputer anda tidak terjejas. Tindakan ini tidak boleh dibatalkan.',
    labelOk: 'Padam semua', bahaya: true, perkataan: 'PADAM',
  });
  if (!ya) return;
  tunjukLoading('Memadam semua data...');
  try {
    await keselamatan.padamSemuaData();
  } catch (e) {
    tutupLoading();
    ralat(e.message);
  }
}

// ======================= MULA =======================
sediaNavigasi();
mulaSkrinKunci();
