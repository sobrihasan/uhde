// UHDE - teras/stor.js
// Simpan dan baca set data. Kerja sebenar (penyulitan dan IndexedDB)
// dibuat oleh pekerja data supaya skrin tidak membeku.

import { arahan } from './pekerja.js?v=0.6';

export const senaraiSetData = () => arahan('senaraiSetData');
export const simpanSetData = (nama, kemajuan) => arahan('simpanSetData', { nama }, kemajuan);
export const bukaSetData = (id, kemajuan) => arahan('bukaSetData', { id }, kemajuan);
export const padamSetData = (id) => arahan('padamSetData', { id });

/** Anggaran ruang storan browser yang digunakan dan yang ada. */
export async function anggaranStoran() {
  if (!navigator.storage?.estimate) return null;
  try {
    const { usage, quota } = await navigator.storage.estimate();
    return { digunakan: usage, kuota: quota };
  } catch {
    return null;
  }
}

/** Minta browser supaya tidak memadam data UHDE secara automatik apabila ruang cakera rendah. */
export async function mintaStoranKekal() {
  try {
    if (navigator.storage?.persist) return await navigator.storage.persist();
  } catch { /* abaikan */ }
  return false;
}
