// UHDE - modul/cleaning.js  (Fasa 5)
// Modul Data Cleaning: kesan pendua, sel kosong, format tarikh tidak seragam, IC tidak lengkap,
// ruang berlebihan dan huruf tidak seragam. Tiada perubahan berlaku tanpa preview dan kelulusan pengguna.
// Data asal disimpan; setiap perubahan boleh dibatalkan.

import { el, isiSemula, nombor, ralat, toast, sahkan, tarikhMasa, tunjukLoading, kemaskiniLoading, tutupLoading } from '../teras/mesej.js?v=0.7';
import { arahan } from '../teras/pekerja.js?v=0.7';
import { tetap } from '../teras/keadaan.js?v=0.7';

let set = null;
const diabaikan = new Map(); // id set data -> Set(kunci cadangan) diabaikan untuk sesi ini

export function mula() {
  document.getElementById('cl-imbas').addEventListener('click', imbas);
  document.getElementById('cl-batal-akhir').addEventListener('click', () => batal(false));
  document.getElementById('cl-batal-semua').addEventListener('click', () => batal(true));
}

export async function masuk() {
  let aktif = null;
  try { aktif = await arahan('setAktif'); } catch (e) { ralat(e.message); }
  if (!aktif) {
    set = null;
    document.getElementById('cl-tiada').classList.remove('tersembunyi');
    document.getElementById('cl-utama').classList.add('tersembunyi');
    return;
  }
  set = aktif;
  if (!diabaikan.has(set.meta.id)) diabaikan.set(set.meta.id, new Set());
  document.getElementById('cl-tiada').classList.add('tersembunyi');
  document.getElementById('cl-utama').classList.remove('tersembunyi');
  document.getElementById('cl-nama-set').textContent = set.meta.nama;
  await imbas();
}

const kunciCadangan = (op) => JSON.stringify([op.jenis, op.kolum]);

async function imbas() {
  tunjukLoading('Menyemak kualiti data...', true);
  try {
    const h = await arahan('imbasCleaning', {}, kemaskiniLoading);
    papar(h);
  } catch (e) {
    ralat(e.message);
  } finally {
    tutupLoading();
  }
}

function papar(h) {
  const abai = diabaikan.get(set.meta.id);
  const cadangan = h.cadangan.filter(c => !abai.has(kunciCadangan(c.op)));

  isiSemula(document.getElementById('cl-statistik'),
    kad('Rekod semasa', nombor(h.bilRekod), h.bilRekod !== h.bilRekodAsal ? `data asal: ${nombor(h.bilRekodAsal)} rekod` : 'sama dengan data asal'),
    kad('Cadangan pembersihan', nombor(cadangan.length), abai.size ? `${abai.size} diabaikan` : null, cadangan.length ? 'kuning' : ''),
    kad('Perubahan diluluskan', nombor(h.langkah.length), null, 'navy'),
    kad('Kolum dengan IC bermasalah', nombor(h.ic.length), null, h.ic.length ? 'kuning' : 'navy'));

  // Langkah yang telah diluluskan
  document.getElementById('cl-batal-akhir').disabled = !h.langkah.length;
  document.getElementById('cl-batal-semua').disabled = !h.langkah.length;
  isiSemula(document.getElementById('cl-langkah'), h.langkah.length
    ? el('ol', { kelas: 'cl-langkah' }, h.langkah.map(l => el('li', {},
      el('span', {}, l.keterangan), el('span', { kelas: 'lencana hijau' }, `${nombor(l.bil)} rekod`),
      el('span', { kelas: 'kanan' }, tarikhMasa(l.masa)))))
    : el('p', { kelas: 'teks-lembut' }, 'Belum ada perubahan. Data semasa sama dengan data asal.'));

  // Cadangan
  isiSemula(document.getElementById('cl-cadangan'), cadangan.length
    ? cadangan.map(paparCadangan)
    : el('ul', { kelas: 'senarai-amaran' }, el('li', { kelas: 'hijau' }, 'Tiada cadangan pembersihan. Data kelihatan seragam.')));

  // IC
  isiSemula(document.getElementById('cl-ic'), h.ic.length
    ? el('ul', { kelas: 'senarai-amaran' }, h.ic.map(x => [
      x.saintifik ? el('li', { kelas: 'merah' }, `Kolum "${x.kolum}": ${nombor(x.saintifik)} IC dalam format saintifik (contoh 9.01E+11). Digit sebenar telah hilang dalam fail asal dan tidak boleh dipulihkan. Semak rekod sumber.`) : null,
      x.lain ? el('li', {}, `Kolum "${x.kolum}": ${nombor(x.lain)} nilai lain yang bukan IC 12 digit yang sah (mungkin pasport, nombor tentera atau salah taip).`) : null,
      el('li', { kelas: 'info' }, `Contoh baris untuk disemak dalam Data Explorer: ${x.contohBaris.map(nombor).join(', ')}.`),
    ]))
    : el('p', { kelas: 'teks-lembut' }, 'Tiada IC bermasalah yang memerlukan semakan manual.'));

  // Kosong
  const adaKosong = h.kosong.filter(k => k.bil > 0);
  isiSemula(document.getElementById('cl-kosong'), adaKosong.length
    ? el('div', { kelas: 'bekas-jadual' }, el('table', { kelas: 'jadual' },
      el('thead', {}, el('tr', {}, ['Kolum', 'Sel kosong', 'Peratus'].map(t => el('th', {}, t)))),
      el('tbody', {}, h.kosong.map(k => {
        const bar = el('span', {});
        bar.style.width = Math.min(100, k.peratus).toFixed(1) + '%';
        return el('tr', {},
          el('td', {}, k.kolum),
          el('td', { kelas: 'no' }, nombor(k.bil)),
          el('td', {}, el('span', { kelas: 'bar-mini' }, bar), `${k.peratus.toFixed(1)}%`));
      }))))
    : el('p', { kelas: 'teks-lembut' }, 'Tiada sel kosong.'));
}

function kad(label, nilai, nota, warna = '') {
  return el('div', { kelas: 'kad-stat ' + warna },
    el('div', { kelas: 'label' }, label), el('div', { kelas: 'nilai' }, nilai), nota ? el('div', { kelas: 'nota' }, nota) : null);
}

function paparCadangan(c) {
  const op = { ...c.op };
  const lencana = el('span', { kelas: 'lencana kuning' }, labelBil(c.op, c.bil, c.bilKumpulan));
  const kawasanPreview = el('div', { kelas: 'cl-preview tersembunyi' });
  const butLulus = el('button', { kelas: 'butang kecil', disabled: true, title: 'Lihat preview dahulu' }, 'Luluskan');
  const butPreview = el('button', { kelas: 'butang kecil kedua' }, 'Lihat preview');
  const butAbai = el('button', { kelas: 'butang kecil kedua' }, 'Abaikan');
  let pilih = null;

  const muatPreview = async () => {
    butPreview.disabled = true;
    try {
      const pv = await arahan('previewCleaning', { op });
      lencana.textContent = labelBil(op, pv.bil, pv.bilKumpulan);
      isiSemula(kawasanPreview, jadualPreview(op, pv));
      kawasanPreview.classList.remove('tersembunyi');
      butPreview.textContent = 'Sembunyikan preview';
      butLulus.disabled = pv.bil === 0;
      butLulus.title = '';
    } catch (e) {
      ralat(e.message);
    } finally {
      butPreview.disabled = false;
    }
  };

  butPreview.addEventListener('click', () => {
    if (!kawasanPreview.classList.contains('tersembunyi')) {
      kawasanPreview.classList.add('tersembunyi');
      butPreview.textContent = 'Lihat preview';
      return;
    }
    muatPreview();
  });

  if (c.pilihan) {
    pilih = el('select', { 'aria-label': 'Pilihan pembersihan' },
      c.pilihan.nilai.map(([v, label]) => el('option', { value: v, selected: op[c.pilihan.kunci] === v }, label)));
    pilih.addEventListener('change', () => {
      op[c.pilihan.kunci] = pilih.value;
      butLulus.disabled = true;
      muatPreview();
    });
  }

  butAbai.addEventListener('click', () => {
    diabaikan.get(set.meta.id).add(kunciCadangan(c.op));
    imbas();
  });

  butLulus.addEventListener('click', async () => {
    const buangRekod = op.jenis === 'pendua';
    const ya = await sahkan({
      tajuk: 'Luluskan perubahan ini?',
      mesej: buangRekod
        ? `Rekod pendua akan dikeluarkan daripada data semasa. Data asal masih disimpan, dan anda boleh membatalkan perubahan ini kemudian.`
        : 'Nilai yang ditunjukkan dalam preview akan ditukar dalam data semasa. Data asal masih disimpan, dan anda boleh membatalkan perubahan ini kemudian.',
      labelOk: 'Luluskan', bahaya: buangRekod,
    });
    if (!ya) return;
    tunjukLoading('Menggunakan perubahan...', true);
    try {
      const h = await arahan('lulusCleaning', { op }, kemaskiniLoading);
      tetap('setDataAktif', h.meta);
      toast(`${h.keterangan}: ${nombor(h.bil)} rekod.` + (h.tapisanDikira ? ' Tapisan aktif dikira semula.' : ''));
    } catch (e) {
      ralat(e.message);
    } finally {
      tutupLoading();
    }
    imbas();
  });

  return el('div', { kelas: 'cl-cadangan' },
    el('div', { kelas: 'cl-cadangan-kepala' },
      el('h3', {}, c.tajuk), lencana,
      el('div', { kelas: 'kanan' }, pilih, butPreview, butLulus, butAbai)),
    el('p', { kelas: 'nota' }, c.nota),
    kawasanPreview);
}

function labelBil(op, bil, bilKumpulan) {
  if (op.jenis === 'pendua') {
    return `${nombor(bil)} rekod pendua` + (bilKumpulan ? ` dalam ${nombor(bilKumpulan)} kumpulan` : '');
  }
  return `${nombor(bil)} sel akan diubah`;
}

/** Tunjuk ruang kosong supaya boleh dilihat: setiap ruang di hujung atau berganda ditanda. */
function tunjukRuang(v) {
  const bahagian = [];
  const re = /^\s+|\s{2,}|\s+$/g;
  let akhir = 0, m;
  while ((m = re.exec(v))) {
    if (m.index > akhir) bahagian.push(v.slice(akhir, m.index));
    bahagian.push(el('span', { kelas: 'ruang-tunjuk', title: `${m[0].length} ruang` }, '\u2423'.repeat(m[0].length)));
    akhir = m.index + m[0].length;
    if (m[0].length === 0) re.lastIndex++;
  }
  if (akhir < v.length) bahagian.push(v.slice(akhir));
  return bahagian;
}

function jadualPreview(op, pv) {
  if (op.jenis === 'pendua') {
    return [
      el('p', { kelas: 'kecil' }, `Contoh ${pv.contoh.length} daripada ${nombor(pv.bilKumpulan || 0)} kumpulan pendua. Nombor baris ikut Data Explorer.`),
      el('div', { kelas: 'bekas-jadual' }, el('table', { kelas: 'jadual' },
        el('thead', {}, el('tr', {}, ['Nilai', 'Rekod disimpan (baris)', 'Rekod dibuang (baris)'].map(t => el('th', {}, t)))),
        el('tbody', {}, pv.contoh.map(x => el('tr', {},
          el('td', { kelas: 'bungkus' }, x.nilai),
          el('td', { kelas: 'selepas' }, nombor(x.simpan)),
          el('td', { kelas: 'sebelum' }, x.buang.map(nombor).join(', ') + (x.lebih ? ` dan ${nombor(x.lebih)} lagi` : ''))))))),
    ];
  }
  const tunjuk = (v) => tunjukRuang(v);
  const bahagian = [];
  if (pv.ringkas && pv.ringkas.length) {
    bahagian.push(el('p', { kelas: 'kecil' }, 'Ringkasan nilai yang akan ditukar:'));
    bahagian.push(el('div', { kelas: 'bekas-jadual' }, el('table', { kelas: 'jadual' },
      el('thead', {}, el('tr', {}, ['Sebelum', 'Selepas', 'Bilangan sel'].map(t => el('th', {}, t)))),
      el('tbody', {}, pv.ringkas.map(x => el('tr', {},
        el('td', { kelas: 'sebelum' }, tunjuk(x.sebelum)), el('td', { kelas: 'selepas' }, x.selepas), el('td', { kelas: 'no' }, nombor(x.bil))))))));
  }
  bahagian.push(el('p', { kelas: 'kecil' }, `Contoh ${pv.contoh.length} daripada ${nombor(pv.bil)} perubahan. Nombor baris ikut Data Explorer.` + ' Simbol \u2423 menunjukkan ruang kosong yang berlebihan.'));
  bahagian.push(el('div', { kelas: 'bekas-jadual' }, el('table', { kelas: 'jadual' },
    el('thead', {}, el('tr', {}, ['Baris', 'Sebelum', 'Selepas'].map(t => el('th', {}, t)))),
    el('tbody', {}, pv.contoh.map(x => el('tr', {},
      el('td', { kelas: 'no' }, nombor(x.baris)),
      el('td', { kelas: 'sebelum' }, tunjuk(x.sebelum)),
      el('td', { kelas: 'selepas' }, x.selepas)))))));
  return bahagian;
}

async function batal(semua) {
  const ya = await sahkan(semua
    ? { tajuk: 'Kembalikan data asal?', mesej: 'Semua perubahan pembersihan akan dibatalkan. Data akan kembali sama seperti semasa diimport.', labelOk: 'Kembalikan', bahaya: true }
    : { tajuk: 'Batalkan perubahan terakhir?', mesej: 'Perubahan terakhir dalam senarai akan dibatalkan.', labelOk: 'Batalkan' });
  if (!ya) return;
  tunjukLoading('Membina semula data...', true);
  try {
    const h = await arahan('batalCleaning', { semua }, kemaskiniLoading);
    tetap('setDataAktif', h.meta);
    toast(semua ? 'Data dikembalikan kepada data asal.' : 'Perubahan terakhir dibatalkan.');
  } catch (e) {
    ralat(e.message);
  } finally {
    tutupLoading();
  }
  imbas();
}
