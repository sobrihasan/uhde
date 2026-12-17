// UHDE - modul/projek.js  (Fasa 9)
// Pengurusan Projek: simpan, namakan, buka semula dan padam projek.
// Projek = satu atau lebih set data + keadaan kerja: pilihan kolum (Explorer), tapisan aktif (Smart Filter),
// kad ringkasan (Analytics) dan tetapan perbandingan (Comparison). Disimpan disulitkan oleh pekerja data.
// Memadam projek tidak memadam set data.

import { el, isiSemula, nombor, tarikhMasa, ralat, toast, sahkan, tunjukLoading, kemaskiniLoading, tutupLoading } from '../teras/mesej.js?v=1.1';
import { arahan } from '../teras/pekerja.js?v=1.1';
import { dapat, tetap } from '../teras/keadaan.js?v=1.1';
import * as stor from '../teras/stor.js?v=1.1';
import * as explorer from './explorer.js?v=1.1';
import * as analytics from './analytics.js?v=1.1';
import * as comparison from './comparison.js?v=1.1';

const $ = (id) => document.getElementById(id);
let alat = { pergiKe: () => {} };
let senaraiSet = [];
let namaSedangDiubah = null; // id projek yang sedang dinamakan semula

export function mula(alatan) {
  alat = alatan;
  $('pj-simpan-baru').addEventListener('click', simpanBaru);
  $('pj-simpan-aktif').addEventListener('click', simpanAktif);
  $('pj-tutup').addEventListener('click', () => {
    tetap('projekAktif', null);
    toast('Projek ditutup. Set data dan data anda tidak berubah.');
    masuk();
  });
}

export async function masuk() {
  try { senaraiSet = await stor.senaraiSetData(); } catch (e) { ralat(e.message); senaraiSet = []; }
  const aktif = dapat('setDataAktif');
  const projek = dapat('projekAktif');
  // Pilihan set data untuk projek baharu: set aktif ditanda secara lalai
  const ditanda = new Set([...$('pj-pilih-set').querySelectorAll('input:checked')].map(i => i.value));
  if (!ditanda.size && aktif) ditanda.add(aktif.id);
  isiSemula($('pj-pilih-set'), senaraiSet.length
    ? senaraiSet.map(s => el('label', {}, el('input', { type: 'checkbox', value: s.id, checked: ditanda.has(s.id) }),
      el('span', {}, s.nama), el('span', { kelas: 'teks-lembut kecil' }, ` ${nombor(s.bilRekod)} rekod`)))
    : el('p', { kelas: 'teks-lembut' }, 'Belum ada set data tersimpan. Import dan simpan set data dahulu.'));
  $('pj-simpan-baru').disabled = !senaraiSet.length;
  paparAktif(projek);
  await paparSenarai();
}

const adaSet = (id) => senaraiSet.find(s => s.id === id);

function paparAktif(projek) {
  $('pj-kad-aktif').classList.toggle('tersembunyi', !projek);
  if (!projek) return;
  const aktif = dapat('setDataAktif');
  $('pj-nama-aktif').textContent = projek.nama;
  $('pj-keterangan-aktif').textContent = projek.keterangan || '';
  isiSemula($('pj-set-aktif'), el('div', { kelas: 'bekas-jadual' }, el('table', { kelas: 'jadual' },
    el('thead', {}, el('tr', {}, ['Set data', 'Rekod', 'Status', ''].map(t => el('th', {}, t)))),
    el('tbody', {}, projek.setData.map(id => {
      const s = adaSet(id);
      const tapisan = projek.keadaan?.[id]?.tapisan;
      if (!s) return el('tr', {}, el('td', {}, '(set data telah dipadam)'), el('td', {}, '-'), el('td', {}, el('span', { kelas: 'lencana merah' }, 'Tiada')), el('td', {}, ''));
      const ini = aktif && aktif.id === id;
      const butang = el('button', { kelas: 'butang kedua kecil', disabled: ini }, ini ? 'Sedang dibuka' : 'Jadikan aktif');
      butang.addEventListener('click', () => aktifkanDalamProjek(id));
      return el('tr', {},
        el('td', {}, s.nama, tapisan ? el('div', { kelas: 'teks-lembut kecil' }, 'Ada tapisan tersimpan') : null),
        el('td', { kelas: 'no' }, nombor(s.bilRekod)),
        el('td', {}, ini ? el('span', { kelas: 'lencana hijau' }, 'Aktif sekarang') : el('span', { kelas: 'lencana' }, 'Tersedia')),
        el('td', {}, butang));
    })))));
}

async function paparSenarai() {
  let senarai = [];
  try { senarai = await arahan('senaraiProjek'); } catch (e) { ralat(e.message); }
  const aktif = dapat('projekAktif');
  if (!senarai.length) {
    isiSemula($('pj-senarai'), el('p', { kelas: 'teks-lembut' }, 'Belum ada projek. Simpan projek pertama anda di atas.'));
    return;
  }
  isiSemula($('pj-senarai'), el('div', { kelas: 'bekas-jadual' }, el('table', { kelas: 'jadual' },
    el('thead', {}, el('tr', {}, ['Projek', 'Set data', 'Dikemas kini', 'Tindakan'].map(t => el('th', {}, t)))),
    el('tbody', {}, senarai.map(p => {
      const bilAda = p.setData.filter(adaSet).length;
      const namaSel = namaSedangDiubah === p.id ? selNamaBaharu(p) : el('td', { kelas: 'bungkus' },
        el('strong', {}, p.nama), aktif && aktif.id === p.id ? [' ', el('span', { kelas: 'lencana teal' }, 'Dibuka')] : null,
        p.keterangan ? el('div', { kelas: 'teks-lembut kecil' }, p.keterangan) : null);
      const buka = el('button', { kelas: 'butang kecil', disabled: !bilAda }, 'Buka');
      buka.addEventListener('click', () => bukaProjek(p.id));
      const nama = el('button', { kelas: 'butang kedua kecil' }, 'Namakan semula');
      nama.addEventListener('click', () => { namaSedangDiubah = p.id; paparSenarai(); });
      const padam = el('button', { kelas: 'butang bahaya kecil' }, 'Padam');
      padam.addEventListener('click', () => padamProjek(p));
      return el('tr', {}, namaSel,
        el('td', { kelas: 'bungkus' }, p.setData.map(id => adaSet(id)?.nama || '(dipadam)').join(', '),
          bilAda < p.setData.length ? el('div', { kelas: 'teks-lembut kecil' }, `${p.setData.length - bilAda} set data telah dipadam`) : null),
        el('td', {}, tarikhMasa(p.dikemaskini)),
        el('td', {}, el('div', { kelas: 'pj-tindakan' }, buka, nama, padam)));
    })))));
}

function selNamaBaharu(p) {
  const input = el('input', { type: 'text', value: p.nama, maxlength: '80', 'aria-label': 'Nama baharu projek' });
  const simpan = el('button', { kelas: 'butang kecil' }, 'Simpan');
  const batal = el('button', { kelas: 'butang kedua kecil' }, 'Batal');
  batal.addEventListener('click', () => { namaSedangDiubah = null; paparSenarai(); });
  const jalan = async () => {
    try {
      const rekod = await arahan('bacaProjek', { id: p.id });
      const baru = await arahan('simpanProjek', { projek: { ...rekod, nama: input.value } });
      namaSedangDiubah = null;
      if (dapat('projekAktif')?.id === p.id) tetap('projekAktif', baru);
      toast('Nama projek dikemas kini.');
      masuk();
    } catch (e) { ralat(e.message); }
  };
  simpan.addEventListener('click', jalan);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') jalan(); if (e.key === 'Escape') batal.click(); });
  setTimeout(() => input.focus(), 0);
  return el('td', {}, el('div', { kelas: 'pj-tindakan' }, input, simpan, batal));
}

// ======================= SIMPAN =======================

/** Kumpul keadaan kerja semasa bagi setiap set data dalam projek. */
async function kumpulKeadaan(setData, lama = {}) {
  const aktif = dapat('setDataAktif');
  let tapisanAktif = null;
  try { tapisanAktif = await arahan('tapisanDef'); } catch { /* tiada set aktif */ }
  const keadaan = {};
  for (const id of setData) {
    const sedia = lama.keadaan?.[id] || {};
    keadaan[id] = {
      explorer: explorer.dapatKeadaan(id) || sedia.explorer || null,
      analytics: analytics.dapatKeadaan(id) || sedia.analytics || null,
      tapisan: aktif && aktif.id === id ? tapisanAktif : (sedia.tapisan || null),
    };
  }
  const banding = comparison.dapatKeadaan();
  return {
    keadaan,
    banding: banding && setData.includes(banding.idA) && setData.includes(banding.idB) ? banding : (lama.banding || null),
    setUtama: aktif && setData.includes(aktif.id) ? aktif.id : (lama.setUtama || setData[0]),
  };
}

async function simpanBaru() {
  const setData = [...$('pj-pilih-set').querySelectorAll('input:checked')].map(i => i.value);
  if (!$('pj-nama').value.trim()) { ralat('Sila beri nama projek.'); $('pj-nama').focus(); return; }
  if (!setData.length) { ralat('Pilih sekurang-kurangnya satu set data.'); return; }
  try {
    const k = await kumpulKeadaan(setData);
    const rekod = await arahan('simpanProjek', { projek: { nama: $('pj-nama').value, keterangan: $('pj-keterangan').value, setData, ...k } });
    tetap('projekAktif', rekod);
    $('pj-nama').value = ''; $('pj-keterangan').value = '';
    toast(`Projek "${rekod.nama}" disimpan dan kini aktif.`);
    masuk();
  } catch (e) {
    ralat(e.message);
  }
}

async function simpanAktif() {
  const projek = dapat('projekAktif');
  if (!projek) return;
  try {
    const k = await kumpulKeadaan(projek.setData, projek);
    const rekod = await arahan('simpanProjek', { projek: { ...projek, ...k } });
    tetap('projekAktif', rekod);
    toast(`Perubahan projek "${rekod.nama}" disimpan.`);
    masuk();
  } catch (e) {
    ralat(e.message);
  }
}

// ======================= BUKA =======================

/** Buka satu set data dan gunakan tapisan yang tersimpan untuknya dalam projek. */
async function bukaSet(id, projek) {
  tunjukLoading('Membuka dan menyahsulit set data...', true);
  try {
    const hasil = await stor.bukaSetData(id, kemaskiniLoading);
    tetap('setDataAktif', hasil.meta);
  } finally {
    tutupLoading();
  }
  const def = projek.keadaan?.[id]?.tapisan;
  if (def) {
    try {
      const t = await arahan('gunaTapisan', { def });
      toast(`Tapisan projek digunakan: ${nombor(t.jumlah)} daripada ${nombor(t.jumlahAsal)} rekod.`);
    } catch (e) {
      toast(`Tapisan yang disimpan tidak dapat digunakan (${e.message}). Semua rekod dipaparkan.`, 'amaran', 9000);
    }
  }
}

async function bukaProjek(id) {
  let rekod;
  try { rekod = await arahan('bacaProjek', { id }); } catch (e) { ralat(e.message); return; }
  const ada = rekod.setData.filter(adaSet);
  if (!ada.length) { ralat('Semua set data dalam projek ini telah dipadam.'); return; }
  // Pulihkan keadaan modul bagi setiap set data
  for (const idSet of rekod.setData) {
    const k = rekod.keadaan?.[idSet] || {};
    explorer.tetapKeadaan(idSet, k.explorer || null);
    analytics.tetapKeadaan(idSet, k.analytics || null);
  }
  comparison.tetapKeadaan(rekod.banding && ada.includes(rekod.banding.idA) && ada.includes(rekod.banding.idB) ? rekod.banding : null);
  const utama = ada.includes(rekod.setUtama) ? rekod.setUtama : ada[0];
  try {
    await bukaSet(utama, rekod);
  } catch (e) {
    ralat(e.message);
    return;
  }
  tetap('projekAktif', rekod);
  toast(`Projek "${rekod.nama}" dibuka.` + (ada.length < rekod.setData.length ? ` ${rekod.setData.length - ada.length} set data telah dipadam dan diabaikan.` : ''));
  alat.pergiKe('explorer');
}

async function aktifkanDalamProjek(id) {
  const projek = dapat('projekAktif');
  if (!projek) return;
  // Ingat tapisan set data yang sedang dibuka (dalam memori; disimpan kekal apabila "Simpan perubahan projek")
  const aktif = dapat('setDataAktif');
  if (aktif && projek.setData.includes(aktif.id)) {
    let def = null;
    try { def = await arahan('tapisanDef'); } catch { /* abaikan */ }
    projek.keadaan = projek.keadaan || {};
    projek.keadaan[aktif.id] = { ...(projek.keadaan[aktif.id] || {}), tapisan: def };
  }
  try {
    await bukaSet(id, projek);
  } catch (e) {
    ralat(e.message);
    return;
  }
  tetap('projekAktif', projek);
  alat.pergiKe('explorer');
}

// ======================= PADAM =======================

async function padamProjek(p) {
  const ya = await sahkan({
    tajuk: `Padam projek "${p.nama}"?`,
    mesej: 'Hanya maklumat projek (pilihan kolum, tapisan, kad dan tetapan perbandingan) akan dipadam. Set data dalam projek ini TIDAK dipadam dan masih boleh dibuka di Dashboard.',
    labelOk: 'Padam projek', bahaya: true,
  });
  if (!ya) return;
  try {
    await arahan('padamProjek', { id: p.id });
    if (dapat('projekAktif')?.id === p.id) tetap('projekAktif', null);
    toast(`Projek "${p.nama}" dipadam.`);
    masuk();
  } catch (e) {
    ralat(e.message);
  }
}
