// UHDE - teras/pekerja.js
// Penghubung antara skrin dan "pekerja data" (Web Worker).
// Skrin menghantar arahan, pekerja membuat kerja berat dan memulangkan hasil.

let pekerja = null;
let idSeterusnya = 1;
const menunggu = new Map(); // id -> { selesai, gagal, kemajuan }

function mula() {
  if (pekerja) return pekerja;
  pekerja = new Worker('js/pekerja/pekerja-data.js?v=0.6');
  pekerja.onmessage = (e) => {
    const m = e.data || {};
    const tugas = menunggu.get(m.id);
    if (!tugas) return;
    if (m.kemajuan) {
      if (tugas.kemajuan) tugas.kemajuan(m.kemajuan);
      return;
    }
    menunggu.delete(m.id);
    if (m.ok) tugas.selesai(m.hasil);
    else tugas.gagal(Object.assign(new Error(m.ralat?.mesej || 'Ralat tidak diketahui.'), { kod: m.ralat?.kod }));
  };
  pekerja.onerror = (e) => {
    e.preventDefault();
    // Jangan papar butiran teknikal yang mungkin mengandungi data.
    for (const [, tugas] of menunggu) {
      tugas.gagal(Object.assign(new Error('Pekerja data mengalami masalah. Sila muat semula halaman (tekan F5).'), { kod: 'PEKERJA_ROSAK' }));
    }
    menunggu.clear();
  };
  return pekerja;
}

/**
 * Hantar arahan kepada pekerja data.
 * @param {string} jenis   nama arahan, contoh 'bacaFail'
 * @param {object} data    maklumat untuk arahan itu
 * @param {function} kemajuan  dipanggil dengan {peratus, mesej} semasa kerja berjalan
 */
export function arahan(jenis, data = {}, kemajuan = null) {
  const p = mula();
  const id = idSeterusnya++;
  return new Promise((selesai, gagal) => {
    menunggu.set(id, { selesai, gagal, kemajuan });
    p.postMessage({ id, jenis, data });
  });
}
