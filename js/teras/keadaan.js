// UHDE - teras/keadaan.js
// Mengingat apa yang sedang aktif: skrin semasa dan set data yang dibuka.
// Modul lain boleh "mendengar" perubahan melalui dengar().

const keadaan = {
  skrin: 'dashboard',
  setDataAktif: null, // { id, nama, bilRekod, bilKolum, ... }
};

const pendengar = new Set();

export function dapat(kunci) {
  return keadaan[kunci];
}

export function tetap(kunci, nilai) {
  keadaan[kunci] = nilai;
  for (const f of pendengar) {
    try { f(kunci, nilai); } catch { /* abaikan ralat pendengar */ }
  }
}

export function dengar(f) {
  pendengar.add(f);
  return () => pendengar.delete(f);
}
