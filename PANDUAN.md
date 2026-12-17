# UHDE - Universal Data Extractor

One Application. Multiple Data Sources. Unlimited Possibilities.

## Cara membuka
UHDE mesti dibuka melalui alamat web (contoh GitHub Pages), bukan dengan klik dua kali pada index.html.
Gunakan Google Chrome atau Microsoft Edge versi terkini.

## Keselamatan
- Semua data diproses dan disimpan dalam browser anda sahaja, disulitkan dengan kata laluan anda.
- Tiada data dihantar kepada AI, server atau perkhidmatan luar.
- Kata laluan yang terlupa tidak boleh dipulihkan.
- JANGAN letak fail data pesakit sebenar dalam folder ini atau dalam GitHub.
- Selepas 5 kali kata laluan salah berturut-turut, perlu menunggu 30 saat (berganda setiap kali salah lagi, maksimum 15 minit).
- UHDE dikunci automatik selepas 15 minit tanpa aktiviti. Kunci di satu tab = semua tab UHDE dikunci.
- Fail yang dieksport (Excel/CSV/PDF) TIDAK disulitkan. Simpan di tempat selamat dan padam apabila tidak diperlukan.

## Senarai perubahan
### Versi 1.1 (Auto URL Data Detection) - 17/12/2026
- Data Import > Dari URL: masukkan alamat dashboard / laman web biasa, tekan "Kesan & baca".
- UHDE membaca halaman dan fail kod laman itu sebagai teks (tidak dijalankan), mengesan Google Sheets (ID + semua GID tab), Google Apps Script, CSV, JSON dan Excel.
- Setiap sumber dicuba terus; papar nama sumber, nama tab, bilangan rekod dan kolum, atau sebab sebenar jika gagal.
- Tiada proxy / server luar digunakan. Sekatan akses (log masuk, sheet peribadi, CORS) tidak dipintas.
- Diuji: dashboard NHSI Kedah, 2 tab Google Sheets dikesan (104,566 dan 102 rekod) dan berjaya diimport.
- Fail baharu: js/pekerja/pengesan-url.js. Modul lain tidak diubah.

### Versi 1.0 (Fasa 10) - 17/12/2026
- Ujian keselamatan, prestasi dan kestabilan penuh. Laporan dalam dokumen panduan (bahagian Fasa 10).
- Baiki: fail CSV dengan jenis baris baharu bercampur (\r\n dan \n) boleh menyebabkan dua baris tergabung. Kini diseragamkan.
- Baiki: fail binari (gambar, program, fail rosak) yang dinamakan .csv/.xlsx kini ditolak dengan mesej jelas, bukan dibaca sebagai data sampah.
- Baiki: fail Excel yang tersalah nama .csv dikesan dan pengguna diberitahu cara membetulkan.
- Baiki: medan JSON bernama "__proto__" tidak lagi hilang.
- Baharu: had cubaan kata laluan (tunggu selepas 5 kali salah).
- Baharu: kunci satu tab mengunci semua tab UHDE; padam semua data memuat semula tab lain.
- Baharu: amaran masa apabila mengeksport Excel melebihi 150,000 rekod.
- Prestasi diuji hingga 300,450 rekod tanpa skrin membeku.

### Versi 0.9 (Fasa 9) - 17/12/2026
- Skrin baharu "Projek": simpan kerja dengan nama dan keterangan, buka semula, namakan semula, padam.
- Satu projek boleh ada beberapa set data. Butang "Jadikan aktif" untuk bertukar set dalam projek.
- Yang disimpan: pilihan kolum Data Explorer (kolum tersembunyi, susunan, saiz halaman), tapisan aktif, kad ringkasan Analytics, tetapan Comparison.
- Semua tetapan projek disimpan tersulit (sama seperti data).
- Perubahan hanya disimpan apabila butang "Simpan perubahan projek" ditekan.
- Padam projek TIDAK memadam set data. Set data dipadam di Dashboard atau Tetapan.
- Nama projek mesti unik (huruf besar/kecil dikira sama).

### Versi 0.8 (Fasa 8) - 17/12/2026
- Modul Data Export: muat turun data (semua rekod atau rekod tapisan aktif, kolum terpilih) ke Excel (.xlsx), CSV atau PDF.
- Excel: No KP dan teks kekal sebagai teks (sifar di hadapan tidak hilang); kolum nombor ditulis sebagai nombor; helaian "Maklumat" merekod sumber, tapisan dan tarikh.
- CSV: UTF-8 dengan BOM, pemisah koma atau titik koma, pilihan melindungi No KP apabila dibuka dalam Excel, dan perlindungan daripada formula berbahaya.
- PDF: A4 melintang dengan nombor muka surat dan label SULIT; dihadkan kepada 5,000 rekod (guna Excel/CSV untuk data besar).
- Laporan statistik (PDF/Excel): maklumat set data, profil kolum, kad ringkasan, jadual kumpulan dan jadual silang daripada Data Analytics, berserta carta (PDF).
- Eksport hasil perbandingan: Excel (semua senarai), CSV atau PDF (satu senarai).
- Nota: PDF menyokong huruf Latin sahaja; simbol lain ditukar (contoh >= bagi simbol lebih atau sama).

### Versi 0.7 (Fasa 7) - 17/12/2026
- Modul Data Comparison: banding dua set data tersimpan (A = lama/asas, B = baharu) menggunakan satu atau lebih kolum kunci padanan (contoh No KP).
- Hasil: rekod sama, rekod berubah (nilai lama dan baharu bagi setiap sel), hanya dalam A, hanya dalam B (rekod baharu), kunci pendua (tidak dibandingkan, perlu semakan) dan rekod tanpa kunci.
- Bilangan perubahan mengikut kolum; senarai boleh ditapis ikut kolum dan dipaparkan 100 rekod setiap halaman.
- Pilihan: abaikan sengkang No KP, abaikan beza format nombor/tarikh, abaikan huruf besar/kecil. Ruang berlebihan sentiasa diabaikan.
- Data dibandingkan selepas pembersihan. Hasil perbandingan dibuang apabila UHDE dikunci.

### Versi 0.6 (Fasa 6) - 17/12/2026
- Modul Data Analytics: COUNT, COUNTA, bilangan nilai unik, SUM, AVERAGE, MIN, MAX (nombor dan tarikh), COUNTIF, COUNTIFS dan peratus rekod memenuhi syarat.
- Kumpulan ikut kategori, tarikh (harian, bulanan, suku tahun, tahunan) atau julat nombor, dengan bilangan, peratus dan pilihan SUM/AVERAGE/MIN/MAX bagi kolum nombor.
- Jadual silang (cross-tab) dengan jumlah baris/lajur dan peratus ikut baris, lajur atau jumlah.
- Carta bar (menegak/mendatar), pai, donut, garis, bar bertindan, bar bertindan 100% dan bar berkumpulan (Chart.js, tanpa internet). Jadual angka sentiasa dipaparkan di bawah carta.
- Kad ringkasan boleh ditambah daripada hasil pengiraan; dikira semula setiap kali skrin dibuka.
- Analisis menggunakan data selepas pembersihan, dan rekod tapisan aktif (boleh dimatikan).
- Tanda versi pada semua fail (?v=0.6) supaya browser tidak menggunakan fail lama selepas kemas kini.

### Versi 0.5 (Fasa 5) - 17/12/2026
- Modul Data Cleaning: kesan rekod pendua (semua kolum, atau ikut kolum IC), sel kosong, format tarikh tidak seragam, IC 11 digit, format IC campuran, IC format saintifik, ruang berlebihan, huruf besar/kecil tidak seragam.
- Setiap cadangan mesti dilihat (preview) sebelum boleh diluluskan. Data asal disimpan; perubahan disimpan sebagai langkah yang boleh dibatalkan satu demi satu atau semua sekali.
- Tapisan aktif dikira semula selepas data berubah.

### Versi 0.4 (Fasa 4) - 17/12/2026
- Modul Smart Filter: bina tapisan tanpa kod dengan kumpulan syarat, DAN/ATAU di dalam kumpulan dan antara kumpulan.
- Syarat ikut jenis kolum: teks (mengandungi, sama dengan, bermula/berakhir dengan), senarai nilai dengan bilangan, nombor (>, >=, <, <=, antara), tarikh (pada, sebelum, selepas, antara), kosong/tidak kosong.
- Kiraan rekod sepadan dikemas kini secara langsung. Tapisan tersimpan disulitkan dan dipadam bersama set data.
- Data Explorer menunjukkan tapisan aktif dan carian hanya dalam rekod yang lulus tapisan.
- Pembetulan: tarikh DD/MM/YYYY kini disusun dengan betul (sebelum ini tahun dibaca tidak lengkap semasa menyusun).

### Versi 0.3 (Fasa 3) - 17/12/2026
- Modul Data Explorer: jadual semua rekod dengan carian (semua kolum atau satu kolum, beberapa perkataan), susunan ikut jenis data (nombor, tarikh, teks; sel kosong di bawah), pagination 25/50/100/200, pilih/sembunyi/susun kolum, butiran rekod dengan butang sebelum/seterusnya.
- Selepas simpan set data atau klik Buka di Dashboard, UHDE terus ke Data Explorer.
- Pilihan kolum diingat sehingga UHDE dikunci. Simpan kekal akan ditambah dalam Fasa 9 (Projek).

### Versi 0.2 (Fasa 2) - 17/12/2026
- Teras aplikasi: sidebar, dashboard, kunci kata laluan, penyulitan AES-GCM, kunci automatik 15 minit, padam set data, padam semua data.
- Modul Data Import: Excel (.xlsx, .xls), CSV (.csv, .txt), JSON (.json), URL dan Google Sheets.
- Pengesanan jenis kolum (Teks, Nombor, Tarikh, No. IC, Kategori), kolum kosong, amaran IC rosak, format tarikh berbeza.

## Status sumber data
| Sumber | Status |
| --- | --- |
| Excel .xlsx | Diuji (100,150 rekod data palsu) |
| CSV (koma, titik koma, UTF-8, Windows-1252) | Diuji (hingga 300,450 rekod data palsu) |
| JSON (senarai rekod, bersarang) | Diuji (200 rekod data palsu) |
| Excel .xls (format lama) | Belum diuji |
| Google Sheets (dikongsi "Anyone with the link") | Diuji (sheet awam dashboard NHSI Kedah, 104,566 rekod) |
| Auto URL Data Detection (dashboard) | Diuji dengan 1 dashboard sebenar (NHSI Kedah). Dashboard lain mungkin berbeza |
| Google Sheets peribadi / perlu log masuk | Tidak disokong (sengaja, tidak dipintas) |

## Library pihak ketiga (dalam folder lib/, tidak diubah)
- SheetJS Community Edition 0.20.3 (Apache 2.0) - https://sheetjs.com
- PapaParse 5.7.2 (MIT) - https://www.papaparse.com
- Chart.js 4.6.3 (MIT) - https://www.chartjs.org
- jsPDF 4.2.1 (MIT) - https://github.com/parallax/jsPDF
- jsPDF-AutoTable 5.0.9 (MIT) - https://github.com/simonbengtsson/jsPDF-AutoTable
