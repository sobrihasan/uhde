// UHDE - teras/mesej.js
// Paparan loading, bar kemajuan, mesej ringkas (toast), dialog pengesahan,
// dan alat kecil untuk membina elemen skrin dengan selamat.
//
// Keselamatan: semua teks data dimasukkan dengan textContent, bukan innerHTML,
// supaya isi data tidak boleh menjadi kod yang berjalan dalam browser.

/** Bina elemen HTML dengan selamat. anak boleh jadi teks, elemen atau senarai. */
export function el(tag, atribut = {}, ...anak) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(atribut || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'kelas') e.className = v;
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(e.dataset, v);
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  tambahAnak(e, anak);
  return e;
}

function tambahAnak(e, anak) {
  for (const a of anak) {
    if (a === null || a === undefined || a === false) continue;
    if (Array.isArray(a)) tambahAnak(e, a);
    else if (a instanceof Node) e.appendChild(a);
    else e.appendChild(document.createTextNode(String(a)));
  }
}

/** Kosongkan elemen dan isi dengan anak baharu. */
export function isiSemula(e, ...anak) {
  e.replaceChildren();
  tambahAnak(e, anak);
}

/** Format nombor ikut gaya Malaysia: 100,000 */
export function nombor(n) {
  return Number(n || 0).toLocaleString('en-MY');
}

export function saizFail(bait) {
  if (!bait && bait !== 0) return '-';
  if (bait < 1024) return bait + ' B';
  if (bait < 1024 * 1024) return (bait / 1024).toFixed(1) + ' KB';
  if (bait < 1024 * 1024 * 1024) return (bait / 1024 / 1024).toFixed(1) + ' MB';
  return (bait / 1024 / 1024 / 1024).toFixed(2) + ' GB';
}

export function tarikhMasa(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  const pad = n => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// ---------------- Loading ----------------
const loading = () => document.getElementById('loading');

export function tunjukLoading(mesej = 'Sedang memproses...', adaPeratus = false) {
  isiSemula(document.getElementById('loading-mesej'), el('strong', {}, mesej));
  document.getElementById('loading-bar-bekas').classList.toggle('tersembunyi', !adaPeratus);
  document.getElementById('loading-bar').style.width = '0%';
  document.getElementById('loading-peratus').textContent = '';
  loading().classList.remove('tersembunyi');
}

export function kemaskiniLoading({ peratus, mesej } = {}) {
  if (mesej) isiSemula(document.getElementById('loading-mesej'), el('strong', {}, mesej));
  if (typeof peratus === 'number') {
    const p = Math.max(0, Math.min(100, peratus));
    document.getElementById('loading-bar-bekas').classList.remove('tersembunyi');
    document.getElementById('loading-bar').style.width = p.toFixed(0) + '%';
    document.getElementById('loading-peratus').textContent = p.toFixed(0) + '%';
  }
}

export function tutupLoading() {
  loading().classList.add('tersembunyi');
}

// ---------------- Toast ----------------
export function toast(mesej, jenis = 'info', masa = 5000) {
  const t = el('div', { kelas: 'toast ' + (jenis === 'info' ? '' : jenis), role: 'status' }, mesej);
  document.getElementById('bekas-toast').appendChild(t);
  setTimeout(() => t.remove(), jenis === 'ralat' ? Math.max(masa, 9000) : masa);
}

export function ralat(mesej) {
  toast(mesej, 'ralat');
}

// ---------------- Dialog ----------------
/**
 * Paparkan dialog pengesahan. Pulangkan true jika pengguna tekan OK.
 * perkataan: jika diberi, pengguna mesti taip perkataan itu dahulu (untuk tindakan berbahaya).
 */
export function sahkan({ tajuk, mesej, labelOk = 'OK', bahaya = false, perkataan = null }) {
  const d = document.getElementById('dialog');
  const ok = document.getElementById('dialog-ok');
  const input = document.getElementById('dialog-input');
  document.getElementById('dialog-tajuk').textContent = tajuk;
  document.getElementById('dialog-mesej').textContent = mesej;
  ok.textContent = labelOk;
  ok.className = 'butang' + (bahaya ? ' bahaya' : '');
  const kotakSah = document.getElementById('dialog-pengesahan');
  kotakSah.classList.toggle('tersembunyi', !perkataan);
  input.value = '';
  if (perkataan) {
    document.getElementById('dialog-perkataan').textContent = perkataan;
    ok.disabled = true;
    input.oninput = () => { ok.disabled = input.value.trim().toUpperCase() !== perkataan; };
  } else {
    ok.disabled = false;
    input.oninput = null;
  }
  return new Promise(selesai => {
    d.onclose = () => selesai(d.returnValue === 'ok');
    d.returnValue = 'batal';
    d.showModal();
    if (perkataan) input.focus(); else document.getElementById('dialog-batal').focus();
  });
}
