// UHDE - modul/explorer.js  (Fasa 3)
// Modul Data Explorer: jadual interaktif dengan carian, susunan, pagination,
// pilih/sembunyi/susun kolum dan butiran rekod.
// Semua carian dan susunan dibuat oleh pekerja data. Skrin hanya menerima satu halaman.

import { el, isiSemula, nombor, ralat, toast, tunjukLoading, kemaskiniLoading, tutupLoading } from '../teras/mesej.js?v=1.0';
import { arahan } from '../teras/pekerja.js?v=1.0';
import { tetap } from '../teras/keadaan.js?v=1.0';
import * as stor from '../teras/stor.js?v=1.0';

const LABEL_JENIS = { teks: 'Teks', nombor: 'Nombor', tarikh: 'Tarikh', ic: 'No. IC', kategori: 'Kategori', kosong: 'Kosong' };

let alat = { pergiKe: () => {}, paparRingkasan: () => {} };
let set = null;          // { meta, kolum, jenis }
const pilihan = new Map(); // id set data -> pilihan paparan (diingat selagi UHDE tidak dikunci)
const kolumPilihan = new Map(); // id set data -> nama kolum (untuk menyimpan pilihan ikut nama dalam Projek)
const menunggu = new Map(); // id set data -> pilihan daripada projek, digunakan apabila set data dibuka
let permintaanTerkini = 0;
let hasilTerkini = null;
let pemasaCari = null;
let kedudukanRekod = 0;

function p() {
  return pilihan.get(set.meta.id);
}

// ---------- Fasa 9: simpan & pulihkan pilihan kolum melalui Projek (ikut NAMA kolum, bukan nombor) ----------
export function dapatKeadaan(id) {
  const pp = pilihan.get(id), kolum = kolumPilihan.get(id);
  if (!pp || !kolum) return menunggu.get(id) || null;
  return {
    saizHalaman: pp.saizHalaman,
    susunan: pp.susunan.map(j => kolum[j]),
    tersembunyi: [...pp.tersembunyi].map(j => kolum[j]),
    susunKolum: pp.susunKolum >= 0 ? kolum[pp.susunKolum] : null,
    susunArah: pp.susunArah,
  };
}

export function tetapKeadaan(id, k) {
  pilihan.delete(id);
  if (k) menunggu.set(id, k); else menunggu.delete(id);
}

function dariSimpanan(k) {
  const asal = pilihanAsal();
  const indeks = new Map(set.kolum.map((n, j) => [n, j]));
  const susunan = (k.susunan || []).map(n => indeks.get(n)).filter(j => j !== undefined);
  for (let j = 0; j < set.kolum.length; j++) if (!susunan.includes(j)) susunan.push(j); // kolum baharu di hujung
  const tersembunyi = new Set((k.tersembunyi || []).map(n => indeks.get(n)).filter(j => j !== undefined));
  if (tersembunyi.size >= set.kolum.length) tersembunyi.clear();
  const sk = k.susunKolum != null && indeks.has(k.susunKolum) ? indeks.get(k.susunKolum) : -1;
  return { ...asal, saizHalaman: [25, 50, 100, 200].includes(k.saizHalaman) ? k.saizHalaman : asal.saizHalaman, susunan, tersembunyi, susunKolum: sk, susunArah: k.susunArah === 'turun' ? 'turun' : 'naik' };
}

function pilihanAsal() {
  return {
    carian: '', kolumCarian: -1, susunKolum: -1, susunArah: 'naik', halaman: 1, saizHalaman: 50,
    susunan: set.kolum.map((_, j) => j), tersembunyi: new Set(),
  };
}

const kolumDipapar = () => p().susunan.filter(j => !p().tersembunyi.has(j));

export function mula(alatan) {
  alat = alatan;

  document.getElementById('exp-buka-kosong').addEventListener('click', () => {
    const id = document.getElementById('exp-pilih-set-kosong').value;
    if (id) bukaSetLain(id);
  });
  document.getElementById('exp-pilih-set').addEventListener('change', (e) => bukaSetLain(e.target.value));

  const cari = document.getElementById('exp-cari');
  cari.addEventListener('input', () => {
    clearTimeout(pemasaCari);
    pemasaCari = setTimeout(() => { p().carian = cari.value; p().halaman = 1; muat(); }, 300);
  });
  cari.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { clearTimeout(pemasaCari); p().carian = cari.value; p().halaman = 1; muat(); }
  });
  document.getElementById('exp-cari-dalam').addEventListener('change', (e) => {
    p().kolumCarian = parseInt(e.target.value, 10); p().halaman = 1; muat();
  });
  document.getElementById('exp-saiz').addEventListener('change', (e) => {
    p().saizHalaman = parseInt(e.target.value, 10); p().halaman = 1; muat();
  });

  // Pagination
  document.getElementById('exp-pager').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-hal]');
    if (!b || !hasilTerkini) return;
    const h = hasilTerkini.halaman, n = hasilTerkini.bilHalaman;
    const sasaran = { pertama: 1, sebelum: h - 1, seterus: h + 1, akhir: n }[b.dataset.hal];
    pergiHalaman(sasaran);
  });
  document.getElementById('exp-halaman').addEventListener('change', (e) => pergiHalaman(parseInt(e.target.value, 10)));

  // Panel kolum
  const butKolum = document.getElementById('exp-butang-kolum');
  butKolum.addEventListener('click', () => {
    const panel = document.getElementById('exp-panel-kolum');
    const buka = panel.classList.toggle('tersembunyi') === false;
    butKolum.setAttribute('aria-expanded', String(buka));
    if (buka) paparSenaraiKolum();
  });
  document.getElementById('exp-kolum-tutup').addEventListener('click', () => {
    document.getElementById('exp-panel-kolum').classList.add('tersembunyi');
    butKolum.setAttribute('aria-expanded', 'false');
  });
  document.getElementById('exp-kolum-semua').addEventListener('click', () => {
    p().tersembunyi.clear(); paparSenaraiKolum(); muat();
  });
  document.getElementById('exp-kolum-asal').addEventListener('click', () => {
    p().susunan = set.kolum.map((_, j) => j); p().tersembunyi.clear(); paparSenaraiKolum(); muat();
  });

  document.getElementById('exp-butang-ringkasan').addEventListener('click', async () => {
    try {
      const hasil = await arahan('ringkasanAktif');
      alat.paparRingkasan(hasil);
    } catch (e) { ralat(e.message); }
  });

  // Dialog rekod
  document.getElementById('rekod-tutup').addEventListener('click', () => document.getElementById('dialog-rekod').close());
  document.getElementById('rekod-sebelum').addEventListener('click', () => bukaRekod(kedudukanRekod - 1));
  document.getElementById('rekod-seterus').addEventListener('click', () => bukaRekod(kedudukanRekod + 1));
  document.getElementById('dialog-rekod').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') bukaRekod(kedudukanRekod - 1);
    if (e.key === 'ArrowRight') bukaRekod(kedudukanRekod + 1);
  });
}

/** Dipanggil setiap kali pengguna membuka skrin Data Explorer. */
export async function masuk() {
  let aktif = null, senarai = [];
  try {
    [aktif, senarai] = await Promise.all([arahan('setAktif'), stor.senaraiSetData()]);
  } catch (e) {
    ralat(e.message);
  }
  isiPilihanSet(senarai, aktif?.meta?.id);
  if (!aktif) {
    set = null;
    document.getElementById('exp-tiada').classList.remove('tersembunyi');
    document.getElementById('exp-utama').classList.add('tersembunyi');
    document.getElementById('exp-buka-kosong').disabled = !senarai.length;
    return;
  }
  sediaSet(aktif);
  await muat();
}

function isiPilihanSet(senarai, idAktif) {
  const pilihanSet = senarai.map(s => el('option', { value: s.id, selected: s.id === idAktif }, `${s.nama} (${nombor(s.bilRekod)} rekod)`));
  isiSemula(document.getElementById('exp-pilih-set'), pilihanSet);
  const kosong = senarai.length
    ? senarai.map(s => el('option', { value: s.id }, `${s.nama} (${nombor(s.bilRekod)} rekod)`))
    : [el('option', { value: '' }, 'Belum ada set data tersimpan')];
  isiSemula(document.getElementById('exp-pilih-set-kosong'), kosong);
}

function sediaSet(aktif) {
  set = aktif;
  if (!pilihan.has(set.meta.id)) pilihan.set(set.meta.id, menunggu.has(set.meta.id) ? dariSimpanan(menunggu.get(set.meta.id)) : pilihanAsal());
  menunggu.delete(set.meta.id);
  kolumPilihan.set(set.meta.id, set.kolum);
  document.getElementById('exp-tiada').classList.add('tersembunyi');
  document.getElementById('exp-utama').classList.remove('tersembunyi');
  document.getElementById('exp-cari').value = p().carian;
  document.getElementById('exp-saiz').value = String(p().saizHalaman);
  isiSemula(document.getElementById('exp-cari-dalam'),
    el('option', { value: '-1' }, 'Semua kolum'),
    set.kolum.map((k, j) => el('option', { value: String(j), selected: j === p().kolumCarian }, k)));
  if (!document.getElementById('exp-panel-kolum').classList.contains('tersembunyi')) paparSenaraiKolum();
}

async function bukaSetLain(id) {
  tunjukLoading('Membuka dan menyahsulit set data...', true);
  try {
    const hasil = await stor.bukaSetData(id, kemaskiniLoading);
    tetap('setDataAktif', hasil.meta);
    toast(`Set data "${hasil.meta.nama}" dibuka.`);
  } catch (e) {
    ralat(e.message);
  } finally {
    tutupLoading();
  }
  await masuk();
}

function pergiHalaman(n) {
  if (!hasilTerkini || !Number.isFinite(n)) return;
  const h = Math.min(Math.max(1, n), hasilTerkini.bilHalaman);
  if (h === hasilTerkini.halaman) { document.getElementById('exp-halaman').value = h; return; }
  p().halaman = h;
  muat();
}

/** Minta satu halaman daripada pekerja data dan paparkan. */
async function muat() {
  if (!set) return;
  const n = ++permintaanTerkini;
  const status = document.getElementById('exp-status');
  const pemasa = setTimeout(() => { status.textContent = 'Sedang memproses...'; }, 150);
  try {
    const pp = p();
    const hasil = await arahan('explorerHalaman', {
      carian: pp.carian, kolumCarian: pp.kolumCarian, susunKolum: pp.susunKolum, susunArah: pp.susunArah,
      halaman: pp.halaman, saizHalaman: pp.saizHalaman, kolumDipapar: kolumDipapar(),
    });
    if (n !== permintaanTerkini) return; // jawapan lama, abaikan
    pp.halaman = hasil.halaman;
    hasilTerkini = hasil;
    paparJadual(hasil);
  } catch (e) {
    if (n === permintaanTerkini) ralat(e.message);
  } finally {
    clearTimeout(pemasa);
    if (n === permintaanTerkini) status.textContent = '';
  }
}

function paparJadual(h) {
  const pp = p();
  const kol = kolumDipapar();
  const mula = h.jumlah ? (h.halaman - 1) * h.saizHalaman + 1 : 0;
  const akhir = Math.min(h.jumlah, h.halaman * h.saizHalaman);
  const ditapis = h.jumlah !== h.jumlahAsal ? ` (ditapis daripada ${nombor(h.jumlahAsal)})` : '';
  document.getElementById('exp-info').textContent =
    `Memaparkan ${nombor(mula)} hingga ${nombor(akhir)} daripada ${nombor(h.jumlah)} rekod${ditapis}` +
    (kol.length < set.kolum.length ? ` \u00b7 ${kol.length} daripada ${set.kolum.length} kolum` : '');
  // Fasa 4: papar tapisan aktif
  document.getElementById('exp-tapisan').classList.toggle('tersembunyi', !h.ringkasanTapisan);
  document.getElementById('exp-tapisan-teks').textContent = h.ringkasanTapisan
    ? `${h.ringkasanTapisan} (${nombor(h.jumlahTapisan)} rekod)` : '';
  document.getElementById('exp-halaman').value = h.halaman;
  document.getElementById('exp-halaman').max = h.bilHalaman;
  document.getElementById('exp-bil-halaman').textContent = nombor(h.bilHalaman);
  for (const b of document.querySelectorAll('#exp-pager button')) {
    const k = b.dataset.hal;
    b.disabled = (k === 'pertama' || k === 'sebelum') ? h.halaman <= 1 : h.halaman >= h.bilHalaman;
  }

  const istilah = pp.carian.toLowerCase().split(/\s+/).filter(Boolean);
  const kepala = el('tr', {}, el('th', { title: 'Nombor rekod dalam set data' }, 'No.'),
    kol.map(j => {
      const disusun = pp.susunKolum === j;
      const panah = disusun ? (pp.susunArah === 'naik' ? '\u25B2' : '\u25BC') : '\u21C5';
      return el('th', {
        kelas: 'boleh-susun' + (disusun ? ' disusun' : ''), tabindex: '0', scope: 'col',
        'aria-sort': disusun ? (pp.susunArah === 'naik' ? 'ascending' : 'descending') : 'none',
        title: `Susun ikut ${set.kolum[j]} (${LABEL_JENIS[set.jenis[j]] || ''})`,
        onclick: () => tukarSusunan(j),
        onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tukarSusunan(j); } },
      }, set.kolum[j], el('span', { kelas: 'anak-panah', 'aria-hidden': 'true' }, panah));
    }));

  let badan;
  if (!h.baris.length) {
    badan = el('tr', {}, el('td', { colspan: String(kol.length + 1), kelas: 'kosong' },
      h.jumlahAsal ? 'Tiada rekod sepadan dengan carian.' : 'Set data ini tiada rekod.'));
  } else {
    badan = h.baris.map(b => el('tr', {
      kelas: 'boleh-klik', tabindex: '0',
      onclick: () => bukaRekod(b.kedudukan),
      onkeydown: (e) => { if (e.key === 'Enter') bukaRekod(b.kedudukan); },
    },
    el('td', { kelas: 'no' }, nombor(b.indeks + 1)),
    b.nilai.map((v, x) => {
      if (v === '') return el('td', { kelas: 'kosong' }, '(kosong)');
      const cariDiSini = istilah.length && (pp.kolumCarian === -1 || pp.kolumCarian === kol[x]);
      return el('td', { kelas: 'potong', title: v.length > 40 ? v : null }, cariDiSini ? serlah(v, istilah) : v);
    })));
  }
  const bekas = document.getElementById('exp-jadual');
  isiSemula(bekas, el('table', { kelas: 'jadual' }, el('thead', {}, kepala), el('tbody', {}, badan)));
  bekas.scrollTop = 0;
}

/** Serlahkan perkataan carian dalam teks, dengan selamat (tanpa innerHTML). */
function serlah(teks, istilah) {
  const rendah = teks.toLowerCase();
  const tanda = new Array(teks.length).fill(false);
  for (const t of istilah) {
    let i = rendah.indexOf(t);
    while (i !== -1) { for (let k = i; k < i + t.length; k++) tanda[k] = true; i = rendah.indexOf(t, i + t.length); }
  }
  const bahagian = [];
  let i = 0;
  while (i < teks.length) {
    let k = i;
    while (k < teks.length && tanda[k] === tanda[i]) k++;
    const potong = teks.slice(i, k);
    bahagian.push(tanda[i] ? el('mark', {}, potong) : potong);
    i = k;
  }
  return bahagian;
}

function tukarSusunan(j) {
  const pp = p();
  if (pp.susunKolum !== j) { pp.susunKolum = j; pp.susunArah = 'naik'; }
  else if (pp.susunArah === 'naik') pp.susunArah = 'turun';
  else { pp.susunKolum = -1; pp.susunArah = 'naik'; }
  pp.halaman = 1;
  muat();
}

function paparSenaraiKolum() {
  const pp = p();
  const senarai = pp.susunan.map((j, pos) => {
    const sembunyi = pp.tersembunyi.has(j);
    const kotak = el('input', { type: 'checkbox', checked: !sembunyi });
    kotak.addEventListener('change', () => {
      if (!kotak.checked && kolumDipapar().length <= 1) { kotak.checked = true; toast('Sekurang-kurangnya satu kolum mesti dipaparkan.', 'amaran'); return; }
      if (kotak.checked) pp.tersembunyi.delete(j); else pp.tersembunyi.add(j);
      paparSenaraiKolum();
      muat();
    });
    return el('li', { kelas: sembunyi ? 'sembunyi' : '' },
      el('label', { title: set.kolum[j] }, kotak, set.kolum[j]),
      el('button', { kelas: 'butang kecil kedua', 'aria-label': `Naikkan ${set.kolum[j]}`, disabled: pos === 0, onclick: () => alih(pos, -1) }, '\u2191'),
      el('button', { kelas: 'butang kecil kedua', 'aria-label': `Turunkan ${set.kolum[j]}`, disabled: pos === pp.susunan.length - 1, onclick: () => alih(pos, 1) }, '\u2193'));
  });
  isiSemula(document.getElementById('exp-senarai-kolum'), senarai);
}

function alih(pos, arah) {
  const s = p().susunan;
  const baru = pos + arah;
  if (baru < 0 || baru >= s.length) return;
  [s[pos], s[baru]] = [s[baru], s[pos]];
  paparSenaraiKolum();
  muat();
}

async function bukaRekod(kedudukan) {
  if (!hasilTerkini || kedudukan < 0 || kedudukan >= hasilTerkini.jumlah) return;
  try {
    const r = await arahan('explorerRekod', { kedudukan });
    kedudukanRekod = r.kedudukan;
    document.getElementById('rekod-tajuk').textContent = `Rekod No. ${nombor(r.indeks + 1)}`;
    document.getElementById('rekod-kedudukan').textContent = `${nombor(r.kedudukan + 1)} daripada ${nombor(r.jumlah)}`;
    document.getElementById('rekod-sebelum').disabled = r.kedudukan <= 0;
    document.getElementById('rekod-seterus').disabled = r.kedudukan >= r.jumlah - 1;
    isiSemula(document.getElementById('rekod-isi'), el('table', { kelas: 'jadual' }, el('tbody', {},
      r.medan.map(m => el('tr', {},
        el('td', {}, m.nama, ' ', el('span', { kelas: 'lencana' }, LABEL_JENIS[m.jenis] || m.jenis)),
        m.nilai === '' ? el('td', { kelas: 'kosong' }, '(kosong)') : el('td', {}, m.nilai))))));
    const d = document.getElementById('dialog-rekod');
    if (!d.open) d.showModal();
  } catch (e) {
    ralat(e.message);
  }
}
