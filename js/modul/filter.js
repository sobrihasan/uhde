// UHDE - modul/filter.js  (Fasa 4)
// Modul Smart Filter: bina tapisan tanpa kod. Kumpulan syarat digabung dengan DAN atau ATAU.
// Kiraan rekod sepadan dikemas kini secara langsung. Tapisan boleh disimpan dan digunakan semula.
// Pengiraan sebenar dibuat oleh pekerja data.

import { el, isiSemula, nombor, ralat, toast, sahkan, tarikhMasa } from '../teras/mesej.js?v=1.1';
import { arahan } from '../teras/pekerja.js?v=1.1';

const LABEL_JENIS = { teks: 'Teks', nombor: 'Nombor', tarikh: 'Tarikh', ic: 'No. IC', kategori: 'Kategori', kosong: 'Kosong' };

export const LABEL_OP = {
  sama: 'sama dengan', tidak_sama: 'tidak sama dengan', mengandungi: 'mengandungi', tidak_mengandungi: 'tidak mengandungi',
  bermula: 'bermula dengan', berakhir: 'berakhir dengan', salah_satu: 'salah satu daripada', bukan_salah_satu: 'bukan daripada',
  kosong: 'kosong', tidak_kosong: 'tidak kosong',
  nom_sama: 'sama dengan (=)', nom_tidak_sama: 'tidak sama dengan (\u2260)', lebih: 'lebih daripada (>)', lebih_sama: 'sekurang-kurangnya (\u2265)',
  kurang: 'kurang daripada (<)', kurang_sama: 'tidak lebih daripada (\u2264)', antara: 'antara (termasuk)',
  pada: 'pada tarikh', sebelum: 'sebelum', selepas: 'selepas', antara_tarikh: 'antara (termasuk)',
};

export const OP_IKUT_JENIS = {
  nombor: ['lebih', 'lebih_sama', 'kurang', 'kurang_sama', 'antara', 'nom_sama', 'nom_tidak_sama', 'salah_satu', 'bukan_salah_satu', 'kosong', 'tidak_kosong'],
  tarikh: ['antara_tarikh', 'pada', 'sebelum', 'selepas', 'mengandungi', 'kosong', 'tidak_kosong'],
  kategori: ['salah_satu', 'bukan_salah_satu', 'sama', 'tidak_sama', 'mengandungi', 'tidak_mengandungi', 'kosong', 'tidak_kosong'],
  teks: ['mengandungi', 'tidak_mengandungi', 'sama', 'tidak_sama', 'bermula', 'berakhir', 'salah_satu', 'bukan_salah_satu', 'kosong', 'tidak_kosong'],
  ic: ['mengandungi', 'sama', 'tidak_sama', 'bermula', 'berakhir', 'salah_satu', 'bukan_salah_satu', 'kosong', 'tidak_kosong'],
};
OP_IKUT_JENIS.kosong = OP_IKUT_JENIS.teks;

let alat = { pergiKe: () => {} };
let set = null;                 // { meta, kolum, jenis }
const draf = new Map();         // id set data -> definisi tapisan yang sedang dibina
let pemasaKira = null;
let permintaanKira = 0;
const cacheNilai = new Map();   // `${idSet}|${kolum}` -> { nilai, jumlahUnik, bilKosong }

const defAsal = () => ({ gabung: 'dan', kumpulan: [kumpulanBaru()] });
function kumpulanBaru() { return { gabung: 'dan', syarat: [syaratBaru()] }; }
function syaratBaru(kolum) {
  const k = kolum ?? set.kolum[0];
  return { kolum: k, op: opAsal(jenisKolum(k)), nilai: '', nilai2: '', senarai: [] };
}
const jenisKolum = (nama) => set.jenis[set.kolum.indexOf(nama)] || 'teks';
const opAsal = (jenis) => ({ nombor: 'lebih', tarikh: 'antara_tarikh', kategori: 'salah_satu' }[jenis] || 'mengandungi');
const def = () => draf.get(set.meta.id);

export function mula(alatan) {
  alat = alatan;
  document.getElementById('ft-tambah-kumpulan').addEventListener('click', () => {
    def().kumpulan.push(kumpulanBaru());
    paparPembina(); kiraNanti();
  });
  document.getElementById('ft-gabung').addEventListener('change', (e) => {
    def().gabung = e.target.value; paparPembina(); kiraNanti();
  });
  document.getElementById('ft-kosongkan').addEventListener('click', () => {
    draf.set(set.meta.id, defAsal()); paparPembina(); kiraNanti();
  });
  document.getElementById('ft-guna').addEventListener('click', guna);
  document.getElementById('ft-buang').addEventListener('click', buangAktif);
  document.getElementById('ft-simpan').addEventListener('click', simpan);
  document.getElementById('exp-tapisan-buang').addEventListener('click', async () => {
    try { await arahan('buangTapisan'); toast('Tapisan dibuang. Semua rekod dipaparkan.'); } catch (e) { ralat(e.message); }
    alat.muatSemulaExplorer();
  });
}

/** Dipanggil setiap kali pengguna membuka skrin Smart Filter. */
export async function masuk() {
  let aktif = null;
  try { aktif = await arahan('setAktif'); } catch (e) { ralat(e.message); }
  if (!aktif) {
    set = null;
    document.getElementById('ft-tiada').classList.remove('tersembunyi');
    document.getElementById('ft-utama').classList.add('tersembunyi');
    return;
  }
  set = aktif;
  document.getElementById('ft-tiada').classList.add('tersembunyi');
  document.getElementById('ft-utama').classList.remove('tersembunyi');
  document.getElementById('ft-nama-set').textContent = `${set.meta.nama} \u00b7 ${nombor(set.meta.bilRekod)} rekod`;

  let tapisanAktif = null;
  try { tapisanAktif = await arahan('tapisanAktif'); } catch { /* abaikan */ }
  document.getElementById('ft-buang').classList.toggle('tersembunyi', !tapisanAktif);
  if (!draf.has(set.meta.id)) draf.set(set.meta.id, tapisanAktif ? salin(tapisanAktif.def) : defAsal());
  paparPembina();
  kiraSekarang();
  paparTersimpan();
}

const salin = (o) => JSON.parse(JSON.stringify(o));

// ======================= PEMBINA =======================

function paparPembina() {
  const d = def();
  document.getElementById('ft-gabung-atas').classList.toggle('tersembunyi', d.kumpulan.length < 2);
  document.getElementById('ft-gabung').value = d.gabung;
  const bahagian = [];
  d.kumpulan.forEach((kp, gi) => {
    if (gi > 0) bahagian.push(el('div', { kelas: 'ft-penyambung' }, d.gabung === 'atau' ? 'ATAU' : 'DAN'));
    bahagian.push(paparKumpulan(kp, gi));
  });
  isiSemula(document.getElementById('ft-kumpulan'), bahagian);
}

function paparKumpulan(kp, gi) {
  const d = def();
  const pilihGabung = el('select', { 'aria-label': `Cara menggabungkan syarat dalam kumpulan ${gi + 1}` },
    el('option', { value: 'dan', selected: kp.gabung === 'dan' }, 'SEMUA syarat benar (DAN)'),
    el('option', { value: 'atau', selected: kp.gabung === 'atau' }, 'MANA-MANA syarat benar (ATAU)'));
  pilihGabung.addEventListener('change', () => { kp.gabung = pilihGabung.value; paparPembina(); kiraNanti(); });

  const baris = [];
  kp.syarat.forEach((sy, si) => {
    if (si > 0) baris.push(el('div', { kelas: 'ft-sambung-syarat' }, kp.gabung === 'atau' ? 'ATAU' : 'DAN'));
    baris.push(paparSyarat(kp, sy, gi, si));
  });

  return el('div', { kelas: 'ft-kumpulan' },
    el('div', { kelas: 'ft-kumpulan-kepala' },
      `Kumpulan ${gi + 1}:`, kp.syarat.length > 1 ? [el('span', {}, 'padankan'), pilihGabung] : null,
      el('div', { kelas: 'kanan' },
        d.kumpulan.length > 1 ? el('button', { kelas: 'butang kecil kedua', onclick: () => { d.kumpulan.splice(gi, 1); paparPembina(); kiraNanti(); } }, 'Buang kumpulan') : null)),
    baris,
    el('button', { kelas: 'butang kecil kedua', onclick: () => {
      const akhir = kp.syarat[kp.syarat.length - 1];
      kp.syarat.push(syaratBaru(akhir ? akhir.kolum : undefined));
      paparPembina(); kiraNanti();
    } }, '+ Tambah syarat'));
}

function paparSyarat(kp, sy, gi, si) {
  const pilihKolum = el('select', { 'aria-label': `Kolum untuk syarat ${si + 1}` },
    set.kolum.map((k, j) => el('option', { value: k, selected: k === sy.kolum }, `${k} (${LABEL_JENIS[set.jenis[j]] || ''})`)));
  if (!set.kolum.includes(sy.kolum)) pilihKolum.prepend(el('option', { value: sy.kolum, selected: true }, `${sy.kolum} (tiada dalam set data)`));
  pilihKolum.addEventListener('change', () => {
    sy.kolum = pilihKolum.value;
    sy.op = opAsal(jenisKolum(sy.kolum)); // syarat paling sesuai untuk jenis kolum baharu
    sy.nilai = ''; sy.nilai2 = ''; sy.senarai = [];
    paparPembina(); kiraNanti();
  });

  const senaraiOp = OP_IKUT_JENIS[jenisKolum(sy.kolum)] || OP_IKUT_JENIS.teks;
  const pilihOp = el('select', { 'aria-label': `Jenis syarat ${si + 1}` },
    senaraiOp.map(o => el('option', { value: o, selected: o === sy.op }, LABEL_OP[o])));
  pilihOp.addEventListener('change', () => {
    const lama = sy.op;
    sy.op = pilihOp.value;
    const kumpulanSenarai = (o) => o === 'salah_satu' || o === 'bukan_salah_satu';
    if (kumpulanSenarai(lama) !== kumpulanSenarai(sy.op)) { sy.nilai = ''; sy.nilai2 = ''; sy.senarai = []; }
    paparPembina(); kiraNanti();
  });

  const buang = el('button', {
    kelas: 'butang kecil kedua', 'aria-label': `Buang syarat ${si + 1}`, title: 'Buang syarat ini',
    onclick: () => {
      kp.syarat.splice(si, 1);
      if (!kp.syarat.length) def().kumpulan.splice(gi, 1);
      if (!def().kumpulan.length) def().kumpulan.push(kumpulanBaru());
      paparPembina(); kiraNanti();
    },
  }, '\u2715');

  return el('div', { kelas: 'ft-syarat' },
    el('div', { kelas: 'no' }, `${si + 1}.`), pilihKolum, pilihOp, kotakNilai(sy), buang);
}

function kotakNilai(sy) {
  const op = sy.op;
  if (op === 'kosong' || op === 'tidak_kosong') return el('div', { kelas: 'teks-lembut kecil' }, '(tiada nilai diperlukan)');
  if (op === 'salah_satu' || op === 'bukan_salah_satu') return kotakSenarai(sy);

  const jenisInput = (op === 'pada' || op === 'sebelum' || op === 'selepas' || op === 'antara_tarikh') ? 'date' : 'text';
  const nombor_ = ['nom_sama', 'nom_tidak_sama', 'lebih', 'lebih_sama', 'kurang', 'kurang_sama', 'antara'].includes(op);
  const input = (kunci, label) => {
    const i = el('input', {
      type: jenisInput, value: sy[kunci] || '', 'aria-label': label,
      inputmode: nombor_ ? 'decimal' : null,
      placeholder: nombor_ ? 'nombor' : (jenisInput === 'text' ? 'nilai' : null),
    });
    i.addEventListener('input', () => { sy[kunci] = i.value; kiraNanti(); });
    return i;
  };
  if (op === 'antara' || op === 'antara_tarikh') {
    return el('div', { kelas: 'ft-dua' }, input('nilai', 'Nilai pertama'), el('span', {}, 'dan'), input('nilai2', 'Nilai kedua'));
  }
  return input('nilai', 'Nilai');
}

/** Senarai nilai sebenar dalam kolum, dengan kotak pilihan dan carian kecil. */
function kotakSenarai(sy) {
  const bekas = el('div', { kelas: 'ft-senarai' }, el('div', { kelas: 'teks-lembut kecil' }, 'Memuatkan senarai nilai...'));
  const kunci = `${set.meta.id}|${sy.kolum}`;
  const papar = (data) => {
    const dipilih = new Set(sy.senarai);
    const cari = el('input', { type: 'text', placeholder: 'Cari nilai...', 'aria-label': 'Cari nilai dalam senarai' });
    const pilihan = el('div', { kelas: 'ft-senarai-pilihan' });
    const kaki = el('span', {});
    const kemaskiniKaki = () => { kaki.textContent = `${nombor(dipilih.size)} dipilih`; };
    const lukis = () => {
      const t = cari.value.trim().toLowerCase();
      const tapis = data.nilai.filter(x => !t || x.v.toLowerCase().includes(t));
      isiSemula(pilihan, tapis.length ? tapis.slice(0, 300).map(x => {
        const kotak = el('input', { type: 'checkbox', checked: dipilih.has(x.v) });
        kotak.addEventListener('change', () => {
          if (kotak.checked) dipilih.add(x.v); else dipilih.delete(x.v);
          sy.senarai = [...dipilih];
          kemaskiniKaki(); kiraNanti();
        });
        return el('label', {}, kotak, el('span', {}, x.v), el('span', { kelas: 'bil' }, nombor(x.n)));
      }) : el('div', { kelas: 'teks-lembut kecil' }, 'Tiada nilai sepadan.'));
    };
    cari.addEventListener('input', lukis);
    const pilihSemua = el('button', { kelas: 'butang kecil kedua', onclick: () => {
      const t = cari.value.trim().toLowerCase();
      for (const x of data.nilai) if (!t || x.v.toLowerCase().includes(t)) dipilih.add(x.v);
      sy.senarai = [...dipilih]; lukis(); kemaskiniKaki(); kiraNanti();
    } }, 'Pilih semua yang dipapar');
    const kosong = el('button', { kelas: 'butang kecil kedua', onclick: () => {
      dipilih.clear(); sy.senarai = []; lukis(); kemaskiniKaki(); kiraNanti();
    } }, 'Kosongkan');
    lukis(); kemaskiniKaki();
    const nota = data.jumlahUnik > data.nilai.length
      ? el('div', { kelas: 'kecil teks-lembut' }, `${nombor(data.nilai.length)} nilai paling kerap dipaparkan daripada ${nombor(data.jumlahUnik)}. Untuk nilai lain, guna "mengandungi".`)
      : null;
    isiSemula(bekas, cari, pilihan, el('div', { kelas: 'ft-senarai-kaki' }, kaki, el('div', { kelas: 'kanan' }, pilihSemua, kosong)), nota);
  };
  if (cacheNilai.has(kunci)) papar(cacheNilai.get(kunci));
  else {
    arahan('nilaiUnik', { kolum: sy.kolum })
      .then(d => { cacheNilai.set(kunci, d); papar(d); })
      .catch(e => isiSemula(bekas, el('div', { kelas: 'ralat-borang' }, e.message)));
  }
  return bekas;
}

// ======================= KIRAAN LANGSUNG =======================

function kiraNanti() {
  clearTimeout(pemasaKira);
  pemasaKira = setTimeout(kiraSekarang, 350);
}

async function kiraSekarang() {
  if (!set) return;
  const n = ++permintaanKira;
  const nom = document.getElementById('ft-kiraan-nombor');
  const teks = document.getElementById('ft-kiraan-teks');
  const ringkas = document.getElementById('ft-ringkasan');
  const petunjuk = document.getElementById('ft-petunjuk');
  try {
    const h = await arahan('kiraTapisan', { def: def() });
    if (n !== permintaanKira) return;
    nom.textContent = nombor(h.jumlah);
    const peratus = h.jumlahAsal ? (h.jumlah / h.jumlahAsal * 100).toFixed(1) : '0';
    teks.textContent = `daripada ${nombor(h.jumlahAsal)} rekod sepadan (${peratus}%)`;
    ringkas.textContent = h.ringkasan;
    petunjuk.textContent = '';
    document.getElementById('ft-guna').disabled = false;
  } catch (e) {
    if (n !== permintaanKira) return;
    nom.textContent = '-';
    teks.textContent = '';
    ringkas.textContent = '';
    const d = def();
    const belumMula = d.kumpulan.length === 1 && d.kumpulan[0].syarat.length === 1 &&
      !d.kumpulan[0].syarat[0].nilai && !(d.kumpulan[0].syarat[0].senarai || []).length;
    petunjuk.textContent = belumMula ? 'Pilih kolum, jenis syarat dan nilai untuk mula menapis.' : 'Lengkapkan syarat: ' + e.message;
    document.getElementById('ft-guna').disabled = true;
  }
}

// ======================= GUNA, SIMPAN, TERSIMPAN =======================

async function guna() {
  try {
    const h = await arahan('gunaTapisan', { def: def() });
    toast(`Tapisan digunakan: ${nombor(h.jumlah)} daripada ${nombor(h.jumlahAsal)} rekod.`);
    alat.pergiKe('explorer');
  } catch (e) {
    ralat(e.message);
  }
}

async function buangAktif() {
  try {
    await arahan('buangTapisan');
    document.getElementById('ft-buang').classList.add('tersembunyi');
    toast('Tapisan aktif dibuang. Semua rekod akan dipaparkan dalam Explorer.');
  } catch (e) {
    ralat(e.message);
  }
}

async function simpan() {
  const input = document.getElementById('ft-nama-tapisan');
  const nama = input.value.trim();
  if (!nama) { ralat('Sila beri nama tapisan.'); input.focus(); return; }
  try {
    const h = await arahan('simpanTapisan', { nama, def: def() });
    toast(h.diganti ? `Tapisan "${nama}" dikemas kini.` : `Tapisan "${nama}" disimpan.`);
    input.value = '';
    paparTersimpan();
  } catch (e) {
    ralat(e.message);
  }
}

async function paparTersimpan() {
  const bekas = document.getElementById('ft-tersimpan');
  let senarai = [];
  try { senarai = await arahan('senaraiTapisan'); } catch (e) { ralat(e.message); }
  if (!senarai.length) {
    isiSemula(bekas, el('p', { kelas: 'teks-lembut' }, 'Belum ada tapisan tersimpan. Bina tapisan di atas, beri nama, dan klik "Simpan tapisan".'));
    return;
  }
  const muat = (t) => { draf.set(set.meta.id, salin(t.def)); paparPembina(); kiraSekarang(); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  isiSemula(bekas, el('div', { kelas: 'bekas-jadual' }, el('table', { kelas: 'jadual' },
    el('thead', {}, el('tr', {}, ['Nama', 'Syarat', 'Disimpan', 'Tindakan'].map(h => el('th', {}, h)))),
    el('tbody', {}, senarai.map(t => el('tr', {},
      el('td', {}, el('strong', {}, t.nama)),
      el('td', { kelas: 'bungkus' }, t.ringkasan,
        t.kolumHilang.length ? el('div', { kelas: 'lencana kuning' }, `Kolum tiada: ${t.kolumHilang.join(', ')}`) : null),
      el('td', {}, tarikhMasa(t.dikemaskini || t.dicipta)),
      el('td', {},
        el('button', { kelas: 'butang kecil', onclick: async () => { muat(t); await guna(); } }, 'Guna'), ' ',
        el('button', { kelas: 'butang kecil kedua', onclick: () => muat(t) }, 'Ubah'), ' ',
        el('button', { kelas: 'butang kecil bahaya', onclick: async () => {
          const ya = await sahkan({ tajuk: 'Padam tapisan?', mesej: `Tapisan "${t.nama}" akan dipadam. Data tidak terjejas.`, labelOk: 'Padam', bahaya: true });
          if (!ya) return;
          try { await arahan('padamTapisan', { id: t.id }); toast('Tapisan dipadam.'); paparTersimpan(); } catch (e) { ralat(e.message); }
        } }, 'Padam')),
    )))))); 
}
