// UHDE - teras/keselamatan.js
// Kata laluan, kunci automatik, dan padam semua data.
// Kata laluan dihantar terus kepada pekerja data yang menjana kunci penyulitan.
// Kata laluan itu sendiri tidak pernah disimpan.

import { arahan } from './pekerja.js?v=0.7';

export const MINIT_KUNCI_AUTO = 15;

export const statusKunci = () => arahan('statusKunci');
export const tetapKataLaluan = (kataLaluan) => arahan('sediaKunci', { kataLaluan });
export const bukaKunci = (kataLaluan) => arahan('bukaKunci', { kataLaluan });

/** Kunci UHDE: pekerja melupakan kunci dan data, kemudian halaman dimuat semula. */
export async function kunciSekarang() {
  try { await arahan('kunci'); } catch { /* tetap muat semula */ }
  location.reload();
}

/** Padam pangkalan data UHDE dalam browser ini sepenuhnya. */
export async function padamSemuaData() {
  await arahan('padamSemua');
  location.reload();
}

/** Mula pemerhati aktiviti. Jika tiada aktiviti selama MINIT_KUNCI_AUTO, UHDE dikunci. */
export function mulaKunciAuto() {
  let akhir = Date.now();
  const kemaskini = () => { akhir = Date.now(); };
  for (const ev of ['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart']) {
    window.addEventListener(ev, kemaskini, { passive: true });
  }
  setInterval(() => {
    if (Date.now() - akhir > MINIT_KUNCI_AUTO * 60 * 1000) kunciSekarang();
  }, 20 * 1000);
}

/** Semak sama ada browser mempunyai ciri yang diperlukan. Pulangkan mesej masalah atau null. */
export function semakSokongan() {
  if (location.protocol === 'file:') {
    return 'UHDE tidak boleh dibuka terus dari fail (alamat bermula file://). Sila buka melalui alamat web, contohnya alamat GitHub Pages anda.';
  }
  if (!window.isSecureContext) {
    return 'UHDE mesti dibuka melalui alamat https (atau localhost) supaya penyulitan boleh berfungsi.';
  }
  if (!window.Worker || !window.indexedDB || !window.crypto?.subtle) {
    return 'Browser ini terlalu lama. Sila gunakan Google Chrome atau Microsoft Edge versi terkini.';
  }
  return null;
}
