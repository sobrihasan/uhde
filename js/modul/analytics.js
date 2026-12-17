// UHDE - modul/analytics.js  (Fasa 6)
// Modul Data Analytics: pengiraan (COUNT, SUM, AVERAGE, MIN, MAX, COUNTIF, COUNTIFS, peratus),
// kumpulan ikut kategori atau tarikh, jadual silang, kad ringkasan dan carta.
// Semua pengiraan dibuat oleh pekerja data atas data semasa (selepas pembersihan),
// dan atas rekod tapisan aktif jika pengguna memilihnya.
// Carta dilukis dengan Chart.js (lib/chart.umd.min.js), tanpa sambungan internet.

import { el, isiSemula, nombor, ralat, toast, tunjukLoading, kemaskiniLoading, tutupLoading } from '../teras/mesej.js?v=1.0';
import { arahan } from '../teras/pekerja.js?v=1.0';
import { tetap } from '../teras/keadaan.js?v=1.0';
import * as stor from '../teras/stor.js?v=1.0';
import { LABEL_OP, OP_IKUT_JENIS } from './filter.js?v=1.0';

// Warna carta: urutan tetap (siri ke-n sentiasa warna ke-n). Lebihan digabung sebagai "Lain-lain" (kelabu).
const WARNA = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
const WARNA_LAIN = '#9aa5b4';
const WARNA_TUNGGAL = '#0f8b8d';
const HAD_HIRISAN = 8; // pai/donut: 7 terbesar + Lain-lain

const LABEL_FUNGSI = {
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
const TERANG_FUNGSI = {
  count: 'Kira berapa rekod (baris) ada dalam data yang dianalisis.',
  counta: 'Kira berapa sel dalam satu kolum yang tidak kosong.',
  unik: 'Kira berapa nilai berbeza dalam satu kolum. Contoh: bilangan fasiliti atau bilangan pesakit (No KP) berbeza.',
  sum: 'Tambah semua nombor dalam satu kolum. Nilai bukan nombor diabaikan dan dilaporkan.',
  avg: 'Purata nombor dalam satu kolum (jumlah dibahagi bilangan nilai). Sel kosong tidak dikira.',
  min: 'Nilai paling kecil dalam kolum nombor, atau tarikh paling awal dalam kolum tarikh.',
  max: 'Nilai paling besar dalam kolum nombor, atau tarikh paling lewat dalam kolum tarikh.',
  countif: 'Kira rekod yang memenuhi SATU syarat. Contoh: Status sama dengan "Aktif".',
  countifs: 'Kira rekod yang memenuhi SEMUA syarat. Contoh: Jantina = P DAN HbA1c lebih daripada 10.',
  peratus: 'Peratus rekod yang memenuhi SEMUA syarat, berbanding semua rekod yang dianalisis.',
};
const PERLU_KOLUM = new Set(['counta', 'unik', 'sum', 'avg', 'min', 'max']);
const PERLU_SYARAT = new Set(['countif', 'countifs', 'peratus']);
const OP_TANPA_NILAI = new Set(['kosong', 'tidak_kosong']);
const OP_TARIKH = new Set(['pada', 'sebelum', 'selepas', 'antara_tarikh']);
const OP_DUA = new Set(['antara', 'antara_tarikh']);

let set = null;          // { meta, kolum, jenis }
let konteks = null;      // hasil analitikKonteks terakhir
const keadaanSet = new Map(); // id set -> { gunaTapisan, kad: [spesifikasi], syarat: [] }
const carta = { kumpulan: null, silang: null };
const imejCarta = { kumpulan: null, silang: null };
let kadTerakhir = []; // nilai kad ringkasan yang terakhir dipaparkan
let tabAktif = 'kira';
let kiraanTerakhir = null;
let bilDatalist = 0;

const k = () => keadaanSet.get(set.meta.id);
const $ = (id) => document.getElementById(id);

// ======================= MULA & MASUK =======================

export function mula() {
  if (window.Chart) {
    window.Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
    window.Chart.defaults.color = '#5b6678';
    window.Chart.defaults.borderColor = '#e6ecf5';
    window.Chart.defaults.animation = false; // lukis terus: lebih pantas untuk data besar
  }
  $('an-tab').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tab]');
    if (b) tukarTab(b.dataset.tab);
  });
  $('an-guna-tapisan').addEventListener('change', async (e) => {
    k().gunaTapisan = e.target.checked;
    await muatKonteks();
    kosongkanHasil();
  });
  $('an-buka').addEventListener('click', bukaDariKosong);

  // Pengiraan
  $('an-fungsi').addEventListener('change', paparBorangKira);
  $('an-tambah-syarat').addEventListener('click', () => { k().syarat.push(syaratBaru()); paparSyarat(); });
  $('an-kira').addEventListener('click', kira);

  // Kumpulan
  $('an-k-kolum').addEventListener('change', paparPilihanKumpulan);
  $('an-k-fungsi').addEventListener('change', paparPilihanKumpulan);
  $('an-k-jana').addEventListener('click', janaKumpulan);
  $('an-k-carta').addEventListener('change', () => { if (hasilKumpulan) lukisKumpulan(hasilKumpulan); });

  // Jadual silang
  $('an-s-baris').addEventListener('change', paparPilihanSilang);
  $('an-s-lajur').addEventListener('change', paparPilihanSilang);
  $('an-s-jana').addEventListener('click', janaSilang);
  $('an-s-papar').addEventListener('change', () => { if (hasilSilang) paparSilang(hasilSilang); });
  $('an-s-carta').addEventListener('change', () => { if (hasilSilang) paparSilang(hasilSilang); });
}

/** Dipanggil setiap kali pengguna membuka skrin Data Analytics. */
export async function masuk() {
  let aktif = null;
  try { aktif = await arahan('setAktif'); } catch (e) { ralat(e.message); }
  if (!aktif) {
    set = null;
    $('an-tiada').classList.remove('tersembunyi');
    $('an-utama').classList.add('tersembunyi');
    await isiPilihanKosong();
    return;
  }
  const setBerubah = !set || set.meta.id !== aktif.meta.id || set.kolum.join('\u0001') !== aktif.kolum.join('\u0001');
  set = aktif;
  if (!keadaanSet.has(set.meta.id)) keadaanSet.set(set.meta.id, { gunaTapisan: true, kad: [], syarat: [syaratBaru()] });
  $('an-tiada').classList.add('tersembunyi');
  $('an-utama').classList.remove('tersembunyi');
  $('an-nama-set').textContent = set.meta.nama;
  if (setBerubah) {
    isiPilihanKolum();
    k().syarat = k().syarat.filter(s => set.kolum.includes(s.kolum));
    if (!k().syarat.length) k().syarat.push(syaratBaru());
    paparBorangKira();
    paparPilihanKumpulan();
    paparPilihanSilang();
  }
  kosongkanHasil();
  await muatKonteks();
}

async function isiPilihanKosong() {
  let senarai = [];
  try { senarai = await stor.senaraiSetData(); } catch { /* abaikan */ }
  isiSemula($('an-pilih-set'), senarai.length
    ? senarai.map(s => el('option', { value: s.id }, `${s.nama} (${nombor(s.bilRekod)} rekod)`))
    : el('option', { value: '' }, 'Belum ada set data tersimpan'));
  $('an-buka').disabled = !senarai.length;
}

async function bukaDariKosong() {
  const id = $('an-pilih-set').value;
  if (!id) return;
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

function tukarTab(tab) {
  tabAktif = tab;
  for (const b of $('an-tab').querySelectorAll('button')) b.classList.toggle('aktif', b.dataset.tab === tab);
  for (const t of ['kira', 'kumpulan', 'silang']) $(`an-panel-${t}`).classList.toggle('tersembunyi', t !== tab);
}

// ======================= KONTEKS & KAD RINGKASAN =======================

async function muatKonteks() {
  try {
    konteks = await arahan('analitikKonteks', { gunaTapisan: k().gunaTapisan });
  } catch (e) {
    ralat(e.message);
    return;
  }
  const kotak = $('an-tapisan-kotak');
  kotak.classList.toggle('tersembunyi', !konteks.adaTapisan);
  $('an-guna-tapisan').checked = k().gunaTapisan;
  $('an-tapisan-teks').textContent = konteks.adaTapisan ? `${konteks.tapisan} (${nombor(konteks.bilTapisan)} rekod)` : '';
  const bahagian = [`${nombor(konteks.bilRekod)} rekod dianalisis`];
  if (konteks.adaTapisan && k().gunaTapisan) bahagian.push(`daripada ${nombor(konteks.bilSemua)} rekod (tapisan aktif digunakan)`);
  else if (konteks.adaTapisan) bahagian.push('(semua rekod; tapisan aktif tidak digunakan)');
  if (konteks.bilLangkahCleaning) bahagian.push(`· data selepas ${konteks.bilLangkahCleaning} langkah pembersihan`);
  $('an-asas').textContent = bahagian.join(' ');
  await paparKad();
}

async function paparKad() {
  const nilaiKad = [{ tajuk: 'Rekod dianalisis', papar: nombor(konteks.bilRekod), nota: konteks.adaTapisan && k().gunaTapisan ? 'ikut tapisan aktif' : 'semua rekod' }];
  const kad = [kadStat('Rekod dianalisis', nombor(konteks.bilRekod),
    konteks.adaTapisan && k().gunaTapisan ? 'ikut tapisan aktif' : 'semua rekod', 'navy')];
  for (let i = 0; i < k().kad.length; i++) {
    const spek = k().kad[i];
    let h = null, salah = null;
    try { h = await arahan('analitikKira', { ...spek, gunaTapisan: k().gunaTapisan }); } catch (e) { salah = e.message; }
    const buang = el('button', { kelas: 'an-kad-buang', title: 'Buang kad ini', 'aria-label': 'Buang kad ini' }, '\u00d7');
    buang.addEventListener('click', () => { k().kad.splice(i, 1); paparKad(); });
    const c = kadStat(spek.tajuk, h ? h.papar : '-', salah || (h && h.nota) || '', salah ? 'kuning' : '');
    nilaiKad.push({ tajuk: spek.tajuk, papar: h ? h.papar : '-', nota: salah || (h && h.nota) || '' });
    c.classList.add('an-kad');
    c.appendChild(buang);
    kad.push(c);
  }
  kadTerakhir = nilaiKad;
  isiSemula($('an-kad'), kad);
}

function kadStat(label, nilai, nota, warna = '') {
  return el('div', { kelas: 'kad-stat ' + warna },
    el('div', { kelas: 'label' }, label), el('div', { kelas: 'nilai' }, nilai), nota ? el('div', { kelas: 'nota' }, nota) : null);
}

function kosongkanHasil() {
  kiraanTerakhir = null;
  isiSemula($('an-hasil-kira'));
  hasilKumpulan = null; hasilSilang = null;
  musnahCarta('kumpulan'); musnahCarta('silang');
  isiSemula($('an-k-hasil'));
  isiSemula($('an-s-hasil'));
}

// ======================= PILIHAN KOLUM =======================

const jenisKolum = (nama) => set.jenis[set.kolum.indexOf(nama)] || 'teks';
const kolumNombor = () => set.kolum.filter((_, j) => set.jenis[j] === 'nombor');

function pilihanKolum(senarai, pilih) {
  return senarai.map(nama => el('option', { value: nama, selected: nama === pilih }, `${nama} (${labelJenis(jenisKolum(nama))})`));
}
const labelJenis = (j) => ({ teks: 'teks', nombor: 'nombor', tarikh: 'tarikh', ic: 'No KP', kategori: 'kategori', kosong: 'kosong' }[j] || j);

/** Kolum yang sesuai untuk dikumpul: kategori dahulu, kemudian tarikh, nombor dan lain-lain. */
function kolumUntukKumpulan() {
  const keutamaan = { kategori: 0, tarikh: 1, nombor: 2, teks: 3, ic: 4, kosong: 5 };
  return set.kolum.map((nama, j) => ({ nama, p: keutamaan[set.jenis[j]] ?? 9, j })).sort((a, b) => a.p - b.p || a.j - b.j).map(x => x.nama);
}

function isiPilihanKolum() {
  isiSemula($('an-kolum'), pilihanKolum(set.kolum, set.kolum[0]));
  const kk = kolumUntukKumpulan();
  isiSemula($('an-k-kolum'), pilihanKolum(kk, kk[0]));
  isiSemula($('an-s-baris'), pilihanKolum(kk, kk[0]));
  isiSemula($('an-s-lajur'), pilihanKolum(kk, kk[1] || kk[0]));
  const nom = kolumNombor();
  isiSemula($('an-k-ukur'), nom.length ? nom.map(n => el('option', { value: n }, n)) : el('option', { value: '' }, 'Tiada kolum nombor'));
}

// ======================= TAB 1: PENGIRAAN =======================

function syaratBaru(kolum) {
  const nama = kolum ?? (set ? set.kolum[0] : '');
  return { kolum: nama, op: set ? opAsalAnalitik(jenisKolum(nama)) : 'sama', nilai: '', nilai2: '' };
}
const opAsalAnalitik = (jenis) => ({ nombor: 'lebih', tarikh: 'antara_tarikh' }[jenis] || 'sama');
/** Operator yang dibenarkan dalam Analytics: sama seperti Smart Filter, kecuali senarai nilai. */
const opUntuk = (jenis) => (OP_IKUT_JENIS[jenis] || OP_IKUT_JENIS.teks).filter(o => o !== 'salah_satu' && o !== 'bukan_salah_satu');

function paparBorangKira() {
  const f = $('an-fungsi').value;
  $('an-fungsi-terang').textContent = TERANG_FUNGSI[f] || '';
  $('an-label-kolum').classList.toggle('tersembunyi', !PERLU_KOLUM.has(f));
  $('an-syarat-bekas').classList.toggle('tersembunyi', !PERLU_SYARAT.has(f));
  if (f === 'countif' && k().syarat.length > 1) k().syarat = k().syarat.slice(0, 1);
  $('an-tambah-syarat').classList.toggle('tersembunyi', f === 'countif');
  if (PERLU_SYARAT.has(f)) paparSyarat();
}

function paparSyarat() {
  const senarai = k().syarat;
  isiSemula($('an-syarat'), senarai.map((sy, i) => barisSyarat(sy, i, senarai.length)));
}

function barisSyarat(sy, i, jumlah) {
  const jenis = jenisKolum(sy.kolum);
  if (!opUntuk(jenis).includes(sy.op)) sy.op = opAsalAnalitik(jenis);

  const pilihKolum = el('select', { 'aria-label': `Kolum syarat ${i + 1}` }, pilihanKolum(set.kolum, sy.kolum));
  pilihKolum.addEventListener('change', () => {
    sy.kolum = pilihKolum.value; sy.op = opAsalAnalitik(jenisKolum(sy.kolum)); sy.nilai = ''; sy.nilai2 = '';
    paparSyarat();
  });
  const pilihOp = el('select', { 'aria-label': `Jenis syarat ${i + 1}` }, opUntuk(jenis).map(o => el('option', { value: o, selected: o === sy.op }, LABEL_OP[o] || o)));
  pilihOp.addEventListener('change', () => { sy.op = pilihOp.value; paparSyarat(); });

  let nilai = el('span', { kelas: 'teks-lembut kecil' }, '(tiada nilai diperlukan)');
  if (!OP_TANPA_NILAI.has(sy.op)) {
    const jenisInput = OP_TARIKH.has(sy.op) ? 'date' : 'text';
    const masukan = (kunci, label) => {
      const inp = el('input', { type: jenisInput, value: sy[kunci] || '', 'aria-label': label, placeholder: jenis === 'nombor' ? 'nombor' : 'nilai' });
      inp.addEventListener('input', () => { sy[kunci] = inp.value; });
      return inp;
    };
    const a = masukan('nilai', `Nilai syarat ${i + 1}`);
    if (jenis === 'kategori' && (sy.op === 'sama' || sy.op === 'tidak_sama')) tambahCadanganNilai(a, sy.kolum);
    nilai = OP_DUA.has(sy.op)
      ? el('div', { kelas: 'ft-dua' }, a, el('span', {}, 'hingga'), masukan('nilai2', `Nilai kedua syarat ${i + 1}`))
      : a;
  }
  const buang = el('button', { kelas: 'butang kedua kecil', title: 'Buang syarat', 'aria-label': 'Buang syarat' }, '\u00d7');
  buang.disabled = jumlah <= 1;
  buang.addEventListener('click', () => { k().syarat.splice(i, 1); paparSyarat(); });
  return el('div', {},
    i > 0 ? el('div', { kelas: 'ft-sambung-syarat' }, 'DAN') : null,
    el('div', { kelas: 'ft-syarat' }, el('div', { kelas: 'no' }, `${i + 1}.`), pilihKolum, pilihOp, nilai, buang));
}

/** Senarai cadangan nilai (datalist) untuk kolum kategori, supaya pengguna tidak salah eja. */
async function tambahCadanganNilai(input, kolum) {
  try {
    const h = await arahan('nilaiUnik', { kolum });
    const id = `an-dl-${++bilDatalist}`;
    const dl = el('datalist', { id }, h.nilai.map(x => el('option', { value: x.v })));
    input.setAttribute('list', id);
    input.after(dl);
  } catch { /* cadangan tidak penting */ }
}

async function kira() {
  const fungsi = $('an-fungsi').value;
  const spek = { fungsi };
  if (PERLU_KOLUM.has(fungsi)) spek.kolum = $('an-kolum').value;
  if (PERLU_SYARAT.has(fungsi)) spek.syarat = k().syarat.map(s => ({ ...s }));
  $('an-kira').disabled = true;
  try {
    const h = await arahan('analitikKira', { ...spek, gunaTapisan: k().gunaTapisan });
    spek.tajuk = tajukKad(spek, h);
    kiraanTerakhir = { spek, h };
    paparHasilKira();
  } catch (e) {
    kiraanTerakhir = null;
    isiSemula($('an-hasil-kira'), el('ul', { kelas: 'senarai-amaran' }, el('li', { kelas: 'merah' }, e.message)));
    ralat(e.message);
  } finally {
    $('an-kira').disabled = false;
  }
}

function tajukKad(spek, h) {
  const nama = { count: 'Bilangan rekod', counta: 'Sel berisi', unik: 'Nilai unik', sum: 'Jumlah', avg: 'Purata', min: 'Minimum', max: 'Maksimum' }[spek.fungsi];
  if (nama && spek.kolum) return `${nama}: ${spek.kolum}`;
  if (nama) return nama;
  const pendek = h.syarat && h.syarat.length > 70 ? h.syarat.slice(0, 67) + '...' : h.syarat;
  return spek.fungsi === 'peratus' ? `% ${pendek}` : `Bilangan: ${pendek}`;
}

function paparHasilKira() {
  const { spek, h } = kiraanTerakhir;
  const tambah = el('button', { kelas: 'butang kedua kecil' }, '+ Tambah ke kad ringkasan');
  tambah.addEventListener('click', () => {
    k().kad.push(spek);
    paparKad();
    toast('Kad ditambah ke bahagian atas skrin.');
  });
  isiSemula($('an-hasil-kira'), el('div', { kelas: 'an-hasil' },
    el('div', { kelas: 'label' }, LABEL_FUNGSI[spek.fungsi] + (spek.kolum ? ` · ${spek.kolum}` : '')),
    el('div', { kelas: 'an-hasil-nombor' }, h.papar),
    h.syarat ? el('div', { kelas: 'an-hasil-syarat' }, 'Syarat: ', h.syarat) : null,
    h.nota ? el('div', { kelas: 'teks-lembut kecil' }, h.nota) : null,
    el('div', { kelas: 'teks-lembut kecil' }, `Dikira atas ${nombor(h.asas)} rekod` + (konteks.adaTapisan && k().gunaTapisan ? ' (tapisan aktif).' : '.')),
    el('div', { kelas: 'baris-borang' }, tambah)));
}

// ======================= TAB 2: KUMPULAN & CARTA =======================

let hasilKumpulan = null;

function paparPilihanKumpulan() {
  if (!set) return;
  const jenis = jenisKolum($('an-k-kolum').value);
  $('an-k-label-tempoh').classList.toggle('tersembunyi', jenis !== 'tarikh');
  $('an-k-label-julat').classList.toggle('tersembunyi', jenis !== 'nombor');
  $('an-k-label-ukur').classList.toggle('tersembunyi', $('an-k-fungsi').value === 'count');
  const ikutMasa = jenis === 'tarikh';
  $('an-k-label-susun').classList.toggle('tersembunyi', ikutMasa);
  $('an-k-label-had').classList.toggle('tersembunyi', ikutMasa);
  const pilihCarta = $('an-k-carta');
  if (ikutMasa && pilihCarta.value === 'bar_mendatar') pilihCarta.value = 'garis';
}

async function janaKumpulan() {
  const kolum = $('an-k-kolum').value;
  const fungsi = $('an-k-fungsi').value;
  if (fungsi !== 'count' && !kolumNombor().length) { ralat('Tiada kolum nombor dalam set data ini. Pilih "Bilangan rekod".'); return; }
  const jenis = jenisKolum(kolum);
  const tetapan = {
    kumpulan: { kolum, tempoh: $('an-k-tempoh').value, julat: jenis === 'nombor' ? Number($('an-k-julat').value) || 0 : 0 },
    ukuran: { fungsi, kolum: $('an-k-ukur').value },
    susun: $('an-k-susun').value,
    had: Number($('an-k-had').value),
    gunaTapisan: k().gunaTapisan,
  };
  tunjukLoading('Mengira kumpulan...', true);
  try {
    hasilKumpulan = await arahan('analitikKumpulan', tetapan, kemaskiniLoading);
  } catch (e) {
    ralat(e.message);
    return;
  } finally {
    tutupLoading();
  }
  lukisKumpulan(hasilKumpulan);
}

function lukisKumpulan(h) {
  const adaUkur = h.ukuran.fungsi !== 'count';
  let jenisCarta = $('an-k-carta').value;
  let notaCarta = null;
  if ((jenisCarta === 'pai' || jenisCarta === 'donut') && adaUkur && h.ukuran.fungsi !== 'sum') {
    jenisCarta = 'bar';
    notaCarta = 'Carta pai/donut hanya sesuai untuk bilangan rekod atau jumlah (SUM), kerana setiap hirisan ialah sebahagian daripada keseluruhan. Carta bar digunakan.';
  }
  if (jenisCarta === 'garis' && !h.masa) notaCarta = 'Carta garis paling sesuai untuk kolum tarikh (perubahan mengikut masa).';
  const perpuluhan = h.ukuran.fungsi === 'avg' ? 2 : 2;
  const nilaiBaris = (b) => (adaUkur ? b.nilai : b.bil);

  // ---- Jadual (sentiasa ada: cara membaca angka tepat) ----
  const kepala = ['#', h.kolum + (h.tempoh ? ` (${labelTempoh(h.tempoh)})` : ''), 'Bilangan rekod', 'Peratus'];
  if (adaUkur) kepala.push(h.ukuran.label);
  const barisJadual = h.baris.map((b, i) => el('tr', { kelas: b.istimewa ? 'istimewa' : null },
    el('td', { kelas: 'no' }, i + 1), el('td', {}, b.label), el('td', { kelas: 'angka' }, nombor(b.bil)),
    el('td', { kelas: 'angka' }, peratus(b.peratus)),
    adaUkur ? el('td', { kelas: 'angka' }, angka(b.nilai, perpuluhan)) : null));
  if (h.lain) {
    barisJadual.push(el('tr', { kelas: 'istimewa' }, el('td', {}, ''), el('td', {}, h.lain.label), el('td', { kelas: 'angka' }, nombor(h.lain.bil)),
      el('td', { kelas: 'angka' }, peratus(h.lain.peratus)), adaUkur ? el('td', { kelas: 'angka' }, angka(h.lain.nilai, perpuluhan)) : null));
  }
  const kaki = el('tr', { kelas: 'jumlah' }, el('td', {}, ''), el('td', {}, 'Jumlah'), el('td', { kelas: 'angka' }, nombor(h.asas)),
    el('td', { kelas: 'angka' }, h.asas ? '100.0%' : '-'), adaUkur ? el('td', { kelas: 'angka' }, angka(h.ukurSemua, perpuluhan)) : null);

  const bekasCarta = el('div', { kelas: 'an-carta' });
  const kanvas = el('canvas', { role: 'img', 'aria-label': `Carta ${h.ukuran.label} mengikut ${h.kolum}` });
  bekasCarta.appendChild(kanvas);

  const nota = [];
  nota.push(`${nombor(h.bilKumpulan)} kumpulan berbeza dalam ${nombor(h.asas)} rekod.`);
  if (h.lain) nota.push(`Hanya ${nombor(h.baris.length)} teratas dipaparkan; selebihnya digabung sebagai "Lain-lain".`);
  if (h.terpotong) nota.push('Terlalu banyak tempoh: hanya 1,000 yang pertama dipaparkan. Pilih tempoh yang lebih besar (contoh bulan atau tahun).');
  if (adaUkur) nota.push(`${h.ukuran.label}: nilai kosong atau bukan nombor tidak dikira.`);
  if (notaCarta) nota.push(notaCarta);

  isiSemula($('an-k-hasil'),
    el('h3', {}, `${h.ukuran.label} mengikut ${h.kolum}`),
    el('p', { kelas: 'teks-lembut kecil' }, nota.join(' ')),
    bekasCarta,
    el('div', { kelas: 'bekas-jadual' }, el('table', { kelas: 'jadual an-jadual' },
      el('thead', {}, el('tr', {}, kepala.map(t => el('th', {}, t)))),
      el('tbody', {}, barisJadual), el('tfoot', {}, kaki))));

  // ---- Carta ----
  let data = h.baris.filter(b => nilaiBaris(b) !== null);
  if (h.masa && jenisCarta === 'garis') data = data.filter(b => !b.istimewa);
  let label = data.map(b => b.label);
  let nilai = data.map(nilaiBaris);
  let warna;
  const bulat = jenisCarta === 'pai' || jenisCarta === 'donut';
  if (bulat) {
    // Pai/donut: maksimum 7 hirisan + Lain-lain, supaya warna kekal boleh dibezakan
    let lainBil = h.lain && !adaUkur ? h.lain.bil : 0;
    if (label.length > HAD_HIRISAN - 1 || lainBil) {
      const simpan = HAD_HIRISAN - 1;
      lainBil += nilai.slice(simpan).reduce((s, x) => s + x, 0);
      label = label.slice(0, simpan); nilai = nilai.slice(0, simpan);
      if (lainBil) { label.push('Lain-lain'); nilai.push(lainBil); }
    }
    warna = label.map((l, i) => (l === 'Lain-lain' ? WARNA_LAIN : WARNA[i % WARNA.length]));
  } else {
    if (h.lain && !h.masa) { label.push('Lain-lain'); nilai.push(adaUkur ? h.lain.nilai : h.lain.bil); }
    warna = label.map(l => (l === 'Lain-lain' || l.startsWith('(') ? WARNA_LAIN : WARNA_TUNGGAL));
  }

  const mendatar = jenisCarta === 'bar_mendatar';
  if (mendatar) bekasCarta.style.height = Math.max(280, label.length * 26 + 60) + 'px';
  const jumlahBulat = nilai.reduce((s, x) => s + (x || 0), 0);
  const config = {
    type: { bar: 'bar', bar_mendatar: 'bar', pai: 'pie', donut: 'doughnut', garis: 'line' }[jenisCarta],
    data: {
      labels: label,
      datasets: [{
        label: h.ukuran.label,
        data: nilai,
        backgroundColor: jenisCarta === 'garis' ? WARNA_TUNGGAL : warna,
        borderColor: jenisCarta === 'garis' ? WARNA_TUNGGAL : '#ffffff',
        borderWidth: jenisCarta === 'garis' ? 2 : (bulat ? 2 : 0),
        borderRadius: bulat || jenisCarta === 'garis' ? 0 : 4,
        pointRadius: jenisCarta === 'garis' ? (label.length > 60 ? 0 : 3) : undefined,
        pointHoverRadius: 6,
        tension: 0,
        maxBarThickness: 48,
      }],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      indexAxis: mendatar ? 'y' : 'x',
      interaction: jenisCarta === 'garis' ? { mode: 'index', intersect: false } : { mode: 'nearest', intersect: true },
      plugins: {
        legend: { display: bulat, position: 'right' },
        tooltip: {
          callbacks: {
            label: (c) => {
              const v = c.parsed && typeof c.parsed === 'object' ? (mendatar ? c.parsed.x : c.parsed.y) : c.parsed;
              const teks = adaUkur ? angka(v, perpuluhan) : nombor(v);
              return bulat && jumlahBulat ? `${c.label}: ${teks} (${peratus((v / jumlahBulat) * 100)})` : `${h.ukuran.label}: ${teks}`;
            },
          },
        },
      },
      scales: bulat ? {} : {
        [mendatar ? 'x' : 'y']: { beginAtZero: true, ticks: { callback: (v) => angka(v, 2) }, title: { display: true, text: h.ukuran.label } },
        [mendatar ? 'y' : 'x']: { grid: { display: false }, ticks: { autoSkip: !mendatar, maxRotation: 60 } },
      },
    },
  };
  lukis('kumpulan', kanvas, config);
}

// ======================= TAB 3: JADUAL SILANG =======================

let hasilSilang = null;

function paparPilihanSilang() {
  if (!set) return;
  for (const s of ['baris', 'lajur']) {
    const jenis = jenisKolum($(`an-s-${s}`).value);
    $(`an-s-label-tempoh-${s}`).classList.toggle('tersembunyi', jenis !== 'tarikh');
    $(`an-s-label-julat-${s}`).classList.toggle('tersembunyi', jenis !== 'nombor');
  }
}

async function janaSilang() {
  const bina = (s) => {
    const kolum = $(`an-s-${s}`).value;
    return { kolum, tempoh: $(`an-s-tempoh-${s}`).value, julat: jenisKolum(kolum) === 'nombor' ? Number($(`an-s-julat-${s}`).value) || 0 : 0 };
  };
  tunjukLoading('Mengira jadual silang...', true);
  try {
    hasilSilang = await arahan('analitikSilang', {
      baris: bina('baris'), lajur: bina('lajur'),
      hadBaris: Number($('an-s-had').value), hadLajur: 7,
      gunaTapisan: k().gunaTapisan,
    }, kemaskiniLoading);
  } catch (e) {
    ralat(e.message);
    return;
  } finally {
    tutupLoading();
  }
  paparSilang(hasilSilang);
}

function paparSilang(h) {
  const mod = $('an-s-papar').value; // bil | baris | lajur | jumlah
  const nilaiPeratus = (v, b, c) => {
    if (mod === 'baris') return b.jumlah ? (v / b.jumlah) * 100 : 0;
    if (mod === 'lajur') return h.jumlahLajur[c] ? (v / h.jumlahLajur[c]) * 100 : 0;
    return h.jumlah ? (v / h.jumlah) * 100 : 0;
  };
  const sel = (v, b, c) => {
    if (mod === 'bil') return nombor(v);
    return `${nombor(v)} (${peratus(nilaiPeratus(v, b, c))})`;
  };
  const kepala = el('tr', {}, el('th', {}, `${h.kolumBaris} \u2193 / ${h.kolumLajur} \u2192`), h.labelLajur.map(l => el('th', { kelas: 'angka' }, l)), el('th', { kelas: 'angka' }, 'Jumlah'));
  const badan = h.baris.map(b => el('tr', { kelas: b.lain ? 'istimewa' : null },
    el('td', {}, b.label),
    b.isi.map((v, c) => el('td', { kelas: 'angka' + (v === 0 ? ' sifar' : '') }, sel(v, b, c))),
    el('td', { kelas: 'angka tebal' }, mod === 'bil' || mod === 'lajur' ? nombor(b.jumlah) : `${nombor(b.jumlah)} (${peratus(mod === 'baris' ? 100 : (b.jumlah / h.jumlah) * 100)})`)));
  const kaki = el('tr', { kelas: 'jumlah' }, el('td', {}, 'Jumlah'),
    h.jumlahLajur.map((v, c) => el('td', { kelas: 'angka' }, mod === 'bil' || mod === 'baris' ? nombor(v) : `${nombor(v)} (${peratus(mod === 'lajur' ? 100 : (v / h.jumlah) * 100)})`)),
    el('td', { kelas: 'angka' }, nombor(h.jumlah)));

  const nota = [`${nombor(h.jumlah)} rekod. ${h.kolumBaris}: ${nombor(h.bilNilaiBaris)} nilai berbeza. ${h.kolumLajur}: ${nombor(h.bilNilaiLajur)} nilai berbeza.`];
  if (h.adaLajurLain) nota.push('Lajur dihadkan kepada 7 nilai terbesar; selebihnya digabung sebagai "Lain-lain" supaya warna carta boleh dibezakan.');
  if (h.baris.some(b => b.lain)) nota.push('Baris selebihnya digabung sebagai "Lain-lain".');
  if (mod !== 'bil') nota.push({ baris: 'Peratus dikira dalam setiap baris (setiap baris berjumlah 100%).', lajur: 'Peratus dikira dalam setiap lajur (setiap lajur berjumlah 100%).', jumlah: 'Peratus dikira daripada jumlah keseluruhan rekod.' }[mod]);

  const bekasCarta = el('div', { kelas: 'an-carta' });
  const kanvas = el('canvas', { role: 'img', 'aria-label': `Carta ${h.kolumBaris} mengikut ${h.kolumLajur}` });
  bekasCarta.appendChild(kanvas);
  const barisCarta = h.baris;
  const mendatar = barisCarta.length > 12;
  if (mendatar) bekasCarta.style.height = Math.max(300, barisCarta.length * 26 + 80) + 'px';

  isiSemula($('an-s-hasil'),
    el('h3', {}, `${h.kolumBaris} mengikut ${h.kolumLajur}`),
    el('p', { kelas: 'teks-lembut kecil' }, nota.join(' ')),
    bekasCarta,
    el('div', { kelas: 'bekas-jadual' }, el('table', { kelas: 'jadual an-jadual' },
      el('thead', {}, kepala), el('tbody', {}, badan), el('tfoot', {}, kaki))));

  const jenisCarta = $('an-s-carta').value; // bertindan | bertindan100 | berkumpulan
  const seratus = jenisCarta === 'bertindan100';
  const datasets = h.labelLajur.map((l, c) => ({
    label: l,
    data: barisCarta.map(b => (seratus ? (b.jumlah ? (b.isi[c] / b.jumlah) * 100 : 0) : b.isi[c])),
    backgroundColor: l.startsWith('Lain-lain') ? WARNA_LAIN : WARNA[c % WARNA.length],
    borderColor: '#ffffff',
    borderWidth: jenisCarta === 'berkumpulan' ? 0 : { top: 0, bottom: 0, left: 0, right: 0, [mendatar ? 'right' : 'top']: 2 },
    borderRadius: 2,
    maxBarThickness: 56,
  }));
  const paksiNilai = mendatar ? 'x' : 'y';
  lukis('silang', kanvas, {
    type: 'bar',
    data: { labels: barisCarta.map(b => b.label), datasets },
    options: {
      responsive: true, maintainAspectRatio: false, indexAxis: mendatar ? 'y' : 'x',
      interaction: { mode: 'nearest', intersect: true },
      plugins: {
        legend: { position: 'top', align: 'start' },
        tooltip: {
          callbacks: {
            label: (c) => {
              const b = barisCarta[c.dataIndex];
              const v = b.isi[c.datasetIndex];
              return `${c.dataset.label}: ${nombor(v)} (${peratus(b.jumlah ? (v / b.jumlah) * 100 : 0)} daripada baris)`;
            },
          },
        },
      },
      scales: {
        [paksiNilai]: {
          stacked: jenisCarta !== 'berkumpulan', beginAtZero: true, max: seratus ? 100 : undefined,
          ticks: { callback: (v) => (seratus ? v + '%' : angka(v, 2)) },
          title: { display: true, text: seratus ? 'Peratus dalam baris' : 'Bilangan rekod' },
        },
        [mendatar ? 'y' : 'x']: { stacked: jenisCarta !== 'berkumpulan', grid: { display: false }, ticks: { autoSkip: false, maxRotation: 60 } },
      },
    },
  });
}

// ======================= ALAT CARTA & FORMAT =======================

function lukis(nama, kanvas, config) {
  musnahCarta(nama);
  if (!window.Chart) {
    isiSemula(kanvas.parentElement, el('p', { kelas: 'teks-lembut' }, 'Pustaka carta tidak dimuatkan. Jadual di bawah masih boleh digunakan.'));
    return;
  }
  carta[nama] = new window.Chart(kanvas, config);
  // Simpan gambar carta (untuk laporan PDF dalam Data Export)
  try { imejCarta[nama] = { nama, dataUrl: carta[nama].toBase64Image('image/png', 1), lebar: kanvas.width, tinggi: kanvas.height }; } catch { imejCarta[nama] = null; }
}

function musnahCarta(nama) {
  if (carta[nama]) { carta[nama].destroy(); carta[nama] = null; }
  imejCarta[nama] = null;
}

/** Fasa 9: keadaan Analytics untuk disimpan dalam Projek (kad ringkasan dan pilihan tapisan). */
export function dapatKeadaan(id) {
  const x = keadaanSet.get(id);
  return x ? { gunaTapisan: x.gunaTapisan, kad: x.kad.map(sp => ({ ...sp })) } : null;
}

export function tetapKeadaan(id, x) {
  if (!x) { keadaanSet.delete(id); return; }
  keadaanSet.set(id, { gunaTapisan: x.gunaTapisan !== false, kad: Array.isArray(x.kad) ? x.kad : [], syarat: [] });
  if (set && set.meta.id === id) set = null; // paksa skrin dibina semula apabila dibuka
}

/** Untuk Data Export: hasil Analytics yang terakhir dipaparkan bagi set data aktif. */
export function keadaanLaporan() {
  if (!set) return { idSet: null, kad: [], kumpulan: null, silang: null, carta: [] };
  return {
    idSet: set.meta.id,
    gunaTapisan: keadaanSet.get(set.meta.id)?.gunaTapisan ?? true,
    kad: kadTerakhir,
    kumpulan: hasilKumpulan,
    silang: hasilSilang,
    carta: Object.values(imejCarta).filter(Boolean),
  };
}

function angka(x, perpuluhan = 2) {
  if (x === null || x === undefined || !Number.isFinite(Number(x))) return '-';
  const n = Number(x);
  const bulat = Math.abs(n - Math.round(n)) < 1e-9;
  return n.toLocaleString('en-MY', { minimumFractionDigits: bulat ? 0 : Math.min(perpuluhan, 2), maximumFractionDigits: bulat ? 0 : perpuluhan });
}
const peratus = (p) => (Number.isFinite(p) ? p.toFixed(1) + '%' : '-');
const labelTempoh = (t) => ({ hari: 'harian', bulan: 'bulanan', suku: 'suku tahun', tahun: 'tahunan' }[t] || t);
