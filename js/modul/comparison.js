// UHDE - modul/comparison.js  (Fasa 7)
// Modul Data Comparison: banding dua set data tersimpan menggunakan kolum kunci padanan.
// Hasil: rekod sama, rekod berubah (dengan nilai lama dan baharu), hanya dalam A, hanya dalam B (rekod baharu),
// rekod dengan kunci pendua dan rekod tanpa kunci. Pengiraan sebenar dibuat oleh pekerja data.

import { el, isiSemula, nombor, ralat, tunjukLoading, kemaskiniLoading, tutupLoading } from '../teras/mesej.js?v=0.9';
import { arahan } from '../teras/pekerja.js?v=0.9';
import * as stor from '../teras/stor.js?v=0.9';

const $ = (id) => document.getElementById(id);
const LABEL_JENIS = { teks: 'teks', nombor: 'nombor', tarikh: 'tarikh', ic: 'No KP', kategori: 'kategori', kosong: 'kosong' };

const KATEGORI = {
  berubah: {
    tajuk: 'Rekod berubah',
    terang: 'Satu baris bagi setiap nilai yang berbeza antara A dan B, bagi rekod dengan kunci yang sama. Pilih kolum di kanan untuk melihat perubahan satu kolum sahaja.',
  },
  hanyaB: {
    tajuk: 'Hanya dalam B (rekod baharu)',
    terang: 'Rekod dalam set B yang kuncinya tiada dalam set A. Jika A ialah data lama, ini ialah rekod baharu.',
  },
  hanyaA: {
    tajuk: 'Hanya dalam A (tiada dalam B)',
    terang: 'Rekod dalam set A yang kuncinya tiada dalam set B. Jika B ialah data baharu, rekod ini telah dikeluarkan atau tertinggal.',
  },
  sama: {
    tajuk: 'Rekod sama',
    terang: 'Rekod dengan kunci yang sama dalam A dan B, dan semua kolum yang dibandingkan adalah sama. Nilai yang dipaparkan ialah daripada set B.',
  },
  pendua: {
    tajuk: 'Kunci pendua (perlu semakan)',
    terang: 'Kunci yang muncul lebih daripada sekali dalam A atau B. UHDE tidak dapat menentukan rekod mana yang sepatutnya dipadankan, jadi rekod ini TIDAK dibandingkan. Semak dan bersihkan pendua (Data Cleaning), atau tambah kolum kunci kedua.',
  },
  kosong: {
    tajuk: 'Tiada kunci',
    terang: 'Rekod yang kolum kuncinya kosong. Rekod ini tidak boleh dipadankan.',
  },
};

let senaraiSet = [];
let infoKolum = null;   // hasil bandingKolum
let ringkasan = null;   // hasil bandingJalan
const paparan = { kategori: 'berubah', halaman: 1, bilHalaman: 1, kolum: '' };
let tetapanTerakhir = null;    // tetapan perbandingan terakhir (Fasa 9: disimpan dalam Projek)
let tetapanMenunggu = null;    // tetapan daripada projek, digunakan semasa memilih set dan kolum

export function dapatKeadaan() { return tetapanTerakhir ? { ...tetapanTerakhir } : null; }
export function tetapKeadaan(t) { tetapanMenunggu = t || null; tetapanTerakhir = t || null; }

// ======================= MULA & MASUK =======================

export function mula() {
  $('cp-semak').addEventListener('click', semakKolum);
  $('cp-tukar').addEventListener('click', () => {
    const a = $('cp-set-a').value;
    $('cp-set-a').value = $('cp-set-b').value;
    $('cp-set-b').value = a;
    setBerubah();
  });
  $('cp-set-a').addEventListener('change', setBerubah);
  $('cp-set-b').addEventListener('change', setBerubah);
  $('cp-jalan').addEventListener('click', jalan);
  $('cp-pilih-semua').addEventListener('click', () => tandaSemua(true));
  $('cp-pilih-tiada').addEventListener('click', () => tandaSemua(false));
  $('cp-kunci').addEventListener('change', segerakKunci);
  $('cp-tapis-kolum').addEventListener('change', () => { paparan.kolum = $('cp-tapis-kolum').value; paparan.halaman = 1; muatHalaman(); });
  $('cp-pager').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-hal]');
    if (!b) return;
    const h = { pertama: 1, sebelum: paparan.halaman - 1, seterus: paparan.halaman + 1, akhir: paparan.bilHalaman }[b.dataset.hal];
    if (h >= 1 && h <= paparan.bilHalaman && h !== paparan.halaman) { paparan.halaman = h; muatHalaman(); }
  });
}

export async function masuk() {
  try { senaraiSet = await stor.senaraiSetData(); } catch (e) { ralat(e.message); senaraiSet = []; }
  let pilihA = $('cp-set-a').value, pilihB = $('cp-set-b').value;
  const pilihan = (pilih) => senaraiSet.map(s => el('option', { value: s.id, selected: s.id === pilih }, `${s.nama} (${nombor(s.bilRekod)} rekod)`));
  // Lalai: A = set kedua terbaru (lebih lama), B = set terbaru
  const lalaiB = senaraiSet[0]?.id, lalaiA = senaraiSet[1]?.id;
  const ada = (id) => senaraiSet.some(s => s.id === id);
  const tm = tetapanMenunggu && ada(tetapanMenunggu.idA) && ada(tetapanMenunggu.idB) ? tetapanMenunggu : null;
  const kekal = !tm && ada(pilihA) && ada(pilihB) && pilihA !== pilihB;
  if (tm) { pilihA = tm.idA; pilihB = tm.idB; }
  isiSemula($('cp-set-a'), pilihan(kekal || tm ? pilihA : lalaiA));
  isiSemula($('cp-set-b'), pilihan(kekal || tm ? pilihB : lalaiB));
  const cukup = senaraiSet.length >= 2;
  $('cp-tiada-set').classList.toggle('tersembunyi', cukup);
  $('cp-semak').disabled = !cukup;
  // Jika hasil sebelum ini masih ada dalam pekerja (contoh selepas bertukar skrin), papar semula
  if (!ringkasan) {
    try {
      const r = await arahan('bandingRingkasan');
      if (r) { ringkasan = r; paparHasil(); }
    } catch { /* abaikan */ }
  }
  if (ringkasan && (!ada(ringkasan.a.meta.id) || !ada(ringkasan.b.meta.id))) {
    ringkasan = null; infoKolum = null;
    $('cp-kad-hasil').classList.add('tersembunyi');
    $('cp-kad-tetapan').classList.add('tersembunyi');
  }
}

function setBerubah() {
  infoKolum = null;
  $('cp-kad-tetapan').classList.add('tersembunyi');
}

// ======================= LANGKAH 2: KOLUM =======================

async function semakKolum() {
  const idA = $('cp-set-a').value, idB = $('cp-set-b').value;
  if (idA === idB) { ralat('Pilih dua set data yang berbeza untuk A dan B.'); return; }
  tunjukLoading('Membaca kedua-dua set data...', true);
  try {
    infoKolum = await arahan('bandingKolum', { idA, idB }, kemaskiniLoading);
  } catch (e) {
    ralat(e.message);
    return;
  } finally {
    tutupLoading();
  }
  paparTetapan();
}

function paparTetapan() {
  const k = infoKolum;
  const amaran = [];
  amaran.push(el('li', { kelas: 'info' }, `A: ${k.a.meta.nama} (${nombor(k.a.bilRekod)} rekod, ${k.a.bilKolum} kolum). B: ${k.b.meta.nama} (${nombor(k.b.bilRekod)} rekod, ${k.b.bilKolum} kolum). ${k.sepunya.length} kolum sepunya.`));
  if (k.hanyaA.length) amaran.push(el('li', {}, `Kolum hanya dalam A (tidak dibandingkan): ${k.hanyaA.join(', ')}`));
  if (k.hanyaB.length) amaran.push(el('li', {}, `Kolum hanya dalam B (tidak dibandingkan): ${k.hanyaB.join(', ')}`));
  if (!k.sepunya.length) amaran.push(el('li', { kelas: 'merah' }, 'Tiada kolum dengan nama yang sama. Pastikan tajuk kolum dalam kedua-dua fail dieja sama.'));
  isiSemula($('cp-info-kolum'), el('ul', { kelas: 'senarai-amaran' }, amaran));

  const kunci = new Set(k.cadanganKunci);
  isiSemula($('cp-kunci'), k.sepunya.map(c => el('label', {},
    el('input', { type: 'checkbox', value: c.nama, checked: kunci.has(c.nama) }),
    el('span', {}, c.nama),
    el('span', { kelas: 'teks-lembut kecil' }, ` ${LABEL_JENIS[c.jenisA] || c.jenisA} · unik ${c.unikA.toFixed(1)}% (A), ${c.unikB.toFixed(1)}% (B)`))));
  isiSemula($('cp-banding'), k.sepunya.map(c => el('label', {},
    el('input', { type: 'checkbox', value: c.nama, checked: !kunci.has(c.nama) && !/^(bil|no\.?|bil\.?|#)$/i.test(c.nama.trim()) }),
    el('span', {}, c.nama))));
  segerakKunci();
  // Tetapan daripada projek: tanda semula kunci, kolum dan pilihan
  const tm = tetapanMenunggu;
  if (tm && tm.idA === k.a.meta.id && tm.idB === k.b.meta.id) {
    const kunciTm = new Set(tm.kunci || []), bandingTm = new Set(tm.kolumBanding || []);
    for (const i of $('cp-kunci').querySelectorAll('input')) i.checked = kunciTm.has(i.value);
    segerakKunci();
    for (const i of $('cp-banding').querySelectorAll('input')) if (!i.disabled) i.checked = bandingTm.has(i.value);
    $('cp-abai-sengkang').checked = tm.abaikanSengkangIc !== false;
    $('cp-abai-format').checked = tm.abaikanFormat !== false;
    $('cp-abai-huruf').checked = !!tm.abaikanHuruf;
    tetapanMenunggu = null;
  }
  $('cp-kad-tetapan').classList.remove('tersembunyi');
  $('cp-kad-tetapan').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

const ditanda = (id) => [...$(id).querySelectorAll('input[type=checkbox]:checked')].map(i => i.value);

/** Kolum kunci tidak perlu dibanding: lumpuhkan kotaknya dalam senarai kolum dibanding. */
function segerakKunci() {
  const kunci = new Set(ditanda('cp-kunci'));
  for (const i of $('cp-banding').querySelectorAll('input')) {
    i.disabled = kunci.has(i.value);
    if (i.disabled) i.checked = false;
    i.parentElement.classList.toggle('dilumpuh', i.disabled);
  }
}

function tandaSemua(ya) {
  for (const i of $('cp-banding').querySelectorAll('input')) if (!i.disabled) i.checked = ya;
}

// ======================= LANGKAH 3: JALAN & HASIL =======================

async function jalan() {
  const kunci = ditanda('cp-kunci');
  if (!kunci.length) { ralat('Pilih sekurang-kurangnya satu kolum kunci padanan.'); return; }
  const kolumBanding = ditanda('cp-banding');
  tunjukLoading('Membandingkan dua set data...', true);
  try {
    const tetapan = {
      idA: infoKolum.a.meta.id, idB: infoKolum.b.meta.id, kunci, kolumBanding,
      abaikanSengkangIc: $('cp-abai-sengkang').checked,
      abaikanFormat: $('cp-abai-format').checked,
      abaikanHuruf: $('cp-abai-huruf').checked,
    };
    ringkasan = await arahan('bandingJalan', tetapan, kemaskiniLoading);
    tetapanTerakhir = tetapan;
  } catch (e) {
    ralat(e.message);
    return;
  } finally {
    tutupLoading();
  }
  paparan.kategori = ringkasan.bil.berubah ? 'berubah' : (ringkasan.bil.hanyaB ? 'hanyaB' : 'hanyaA');
  paparan.halaman = 1; paparan.kolum = '';
  paparHasil();
  $('cp-kad-hasil').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function paparHasil() {
  const r = ringkasan, b = r.bil;
  $('cp-kad-hasil').classList.remove('tersembunyi');
  $('cp-label-hasil').textContent = `A: ${r.a.meta.nama} · B: ${r.b.meta.nama}`;
  $('cp-ringkasan').textContent = `Kunci: ${r.kolumKunci.join(' + ')}. ${r.kolumBanding.length} kolum dibandingkan. A ada ${nombor(r.a.bilRekod)} rekod, B ada ${nombor(r.b.bilRekod)} rekod; ${nombor(b.padan)} rekod dipadankan.`;
  const kad = (kat, label, nilai, nota, warna = '') => {
    const c = el('button', { kelas: `kad-stat cp-pilih ${warna}${paparan.kategori === kat ? ' aktif' : ''}`, type: 'button', dataset: { kategori: kat } },
      el('div', { kelas: 'label' }, label), el('div', { kelas: 'nilai' }, nombor(nilai)), nota ? el('div', { kelas: 'nota' }, nota) : null);
    c.addEventListener('click', () => { paparan.kategori = kat; paparan.halaman = 1; paparan.kolum = ''; paparHasil(); });
    return c;
  };
  isiSemula($('cp-statistik'),
    kad('sama', 'Rekod sama', b.sama, 'kunci sama, nilai sama', 'navy'),
    kad('berubah', 'Rekod berubah', b.berubah, `${nombor(b.sel)} nilai berbeza`, b.berubah ? 'kuning' : ''),
    kad('hanyaB', 'Hanya dalam B (baharu)', b.hanyaB, 'tiada dalam A'),
    kad('hanyaA', 'Hanya dalam A', b.hanyaA, 'tiada dalam B'),
    kad('pendua', 'Kunci pendua', b.penduaA + b.penduaB, `${nombor(b.kunciPendua)} kunci: ${nombor(b.penduaA)} rekod A, ${nombor(b.penduaB)} rekod B`, b.kunciPendua ? 'kuning' : ''),
    kad('kosong', 'Tiada kunci', b.kosongA + b.kosongB, `${nombor(b.kosongA)} dalam A, ${nombor(b.kosongB)} dalam B`));

  isiSemula($('cp-ubah-kolum'), r.ubahKolum.length
    ? [el('h3', {}, 'Bilangan perubahan mengikut kolum'),
      el('div', { kelas: 'bekas-jadual' }, el('table', { kelas: 'jadual an-jadual' },
        el('thead', {}, el('tr', {}, el('th', {}, 'Kolum'), el('th', { kelas: 'angka' }, 'Nilai berubah'), el('th', { kelas: 'angka' }, '% daripada rekod dipadankan'))),
        el('tbody', {}, r.ubahKolum.map(x => el('tr', {}, el('td', {}, x.kolum), el('td', { kelas: 'angka' }, nombor(x.bil)),
          el('td', { kelas: 'angka' }, b.padan ? ((x.bil / b.padan) * 100).toFixed(1) + '%' : '-'))))))]
    : el('p', { kelas: 'teks-lembut' }, b.padan ? 'Tiada nilai berubah dalam kolum yang dibandingkan.' : ''));

  const kat = KATEGORI[paparan.kategori];
  $('cp-tajuk-senarai').textContent = kat.tajuk;
  $('cp-terang-senarai').textContent = kat.terang;
  const tapis = paparan.kategori === 'berubah' && r.ubahKolum.length > 0;
  $('cp-label-kolum').classList.toggle('tersembunyi', !tapis);
  if (tapis) {
    isiSemula($('cp-tapis-kolum'), el('option', { value: '' }, 'Semua kolum'),
      r.ubahKolum.map(x => el('option', { value: x.kolum, selected: x.kolum === paparan.kolum }, `${x.kolum} (${nombor(x.bil)})`)));
  }
  muatHalaman();
}

async function muatHalaman() {
  let h;
  try {
    h = await arahan('bandingHalaman', { kategori: paparan.kategori, halaman: paparan.halaman, saiz: 100, kolum: paparan.kolum || null });
  } catch (e) {
    ralat(e.message);
    return;
  }
  paparan.halaman = h.halaman; paparan.bilHalaman = h.bilHalaman;
  const berubah = paparan.kategori === 'berubah';
  isiSemula($('cp-jadual'), h.jumlah
    ? el('table', { kelas: 'jadual' },
      el('thead', {}, el('tr', {}, h.kepala.map(t => el('th', {}, t)))),
      el('tbody', {}, h.baris.map(baris => el('tr', {}, baris.map((v, i) => {
        const kelas = [];
        if (v === '') kelas.push('kosong');
        if (berubah && i === 4) kelas.push('cp-lama');
        if (berubah && i === 5) kelas.push('cp-baru');
        if (/^Baris/.test(h.kepala[i])) kelas.push('no');
        return el('td', { kelas: kelas.join(' ') || null }, v === '' ? '(kosong)' : v);
      })))))
    : el('p', { kelas: 'teks-lembut' }, 'Tiada rekod dalam kategori ini.'));
  $('cp-info-halaman').textContent = h.jumlah
    ? `${nombor((h.halaman - 1) * h.saiz + 1)} hingga ${nombor(Math.min(h.halaman * h.saiz, h.jumlah))} daripada ${nombor(h.jumlah)} · halaman ${nombor(h.halaman)} / ${nombor(h.bilHalaman)}`
    : '';
  $('cp-pager').classList.toggle('tersembunyi', h.bilHalaman <= 1);
}
