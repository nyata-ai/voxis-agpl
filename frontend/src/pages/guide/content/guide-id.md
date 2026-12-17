## {#welcome} Selamat datang di Voxis

Voxis mengubah audio menjadi transkrip yang dapat dicari dan ringkasan AI. Anda juga dapat mengekspor hasil kerja dan menghubungkan alat lain melalui API atau MCP.

Voxis menggunakan lisensi AGPL-3.0-only. Pilih **Unduh kode sumber** di halaman awal untuk mendapatkan kode sumber versi yang Anda gunakan. Buka **Ketentuan dan lisensi** untuk membaca lisensinya.

Organisasi Anda menjalankan Voxis di servernya sendiri. Untuk membuat transkrip, server mengirim audio Anda ke Speechmatics, layanan transkripsi berbasis cloud, memakai akun Speechmatics milik organisasi Anda. Audio dikirim dengan nama file umum, bukan nama file asli Anda. Setelah itu, Voxis meminta Speechmatics menghapus salinan pekerjaan tersebut.

Administrator Anda dapat memilih layanan transkripsi lain sebagai gantinya. Dengan kontainer lokal Speechmatics, audio Anda tetap berada di server milik organisasi Anda sendiri. Dengan Microsoft MAI-Transcribe, audio Anda dikirim ke layanan Microsoft. Tanyakan kepada administrator layanan mana yang dipakai instalasi ini.

Ringkasan dibuat oleh model AI Gemma yang dijalankan sendiri oleh organisasi Anda. Transkrip Anda hanya dikirim ke model itu.

Voxis mengenkripsi audio, transkrip, dan ringkasan yang disimpannya. Rincian file seperti nama dan judul, serta data akun, disimpan tanpa enkripsi tersebut. Pengelola server dapat menjangkau data Anda, jadi gunakan Voxis hanya jika Anda memercayai mereka.

## {#sign-in} Masuk dan keamanan akun

Instalasi Anda memakai realm Keycloak bawaan `voxis-oss` dan klien `voxis-oss-web`. Proses masuk membutuhkan HTTPS atau localhost karena memakai PKCE dengan S256.

- Minta administrator membuatkan akun dan memberinya akses ke Voxis.
- Jika Anda berhasil masuk tetapi melihat pesan yang meminta Anda menghubungi administrator, akun Anda belum memiliki akses. Administrator dapat memperbaikinya di Keycloak.
- Ubah kata sandi dan autentikasi multifaktor di konsol akun Keycloak.
- Voxis tidak menyediakan pendaftaran mandiri, login sosial, verifikasi email, atau penghapusan akun. Hubungi administrator Anda.

## {#upload} Unggah audio

Pilih **Unggah** di **Beranda**, atau tekan **Transkrip baru** di menu kiri. Seret file audio ke jendela yang terbuka, atau cari file itu di komputer Anda. Voxis menerima format audio umum: .mp3, .wav, .m4a, .ogg, .flac, .webm, .aac, dan .opus.

Selama file diunggah, barisnya menampilkan deretan tahap kecil dan menyebut tahap yang sedang berjalan: **Mengunggah**, **Mengenkripsi**, **Memindai malware**, lalu **Siap**. Jika organisasi Anda tidak memakai pemindaian malware, tahap itu tidak ditampilkan.

Setelah file siap, buka halamannya lalu tekan **Transkripsikan**.

1. Pilih bahasa yang Anda perkirakan terdengar di rekaman itu, atau biarkan otomatis. Pilihan otomatis aman dipakai — hasil transkrip tetap mengikuti apa yang benar-benar diucapkan dalam audio.
2. Gunakan **Pisahkan pembicara** untuk memilih apakah Voxis memberi label pada setiap pembicara.
3. Jika Anda tahu berapa orang yang berbicara dalam rekaman itu, isi **Jumlah pembicara**. Ini paling membantu jika hanya ada satu atau dua orang yang berbicara. Biarkan pada **Deteksi otomatis** jika Anda tidak yakin. Angka yang salah justru memperburuk pemisahan pembicara.
4. Jika tersedia, aktifkan **Jernihkan audio** untuk membersihkan suara latar sebelum ditranskripsi.

Setelah ada transkrip yang selesai, Beranda menampilkan **Sesi terbaru**, yaitu sesi terbaru yang sudah selesai di organisasi Anda, lengkap dengan judul, durasi, jumlah pembicara, dan ringkasan yang sudah siap. Tekan **Buka** untuk membukanya.

Di pustaka, Anda dapat mengubah rincian file, membuka pembaca, mencari audio dan transkrip, serta menghapus media milik Anda. Saat mencari isi transkrip, Voxis memeriksa transkrip yang sudah selesai per halaman terbatas. Gunakan **Muat lebih banyak kecocokan transkrip** saat tombol itu muncul untuk melanjutkan ke transkrip lama yang sudah selesai.

Untuk mencari dari halaman mana saja, tekan Ctrl+K (⌘K di Mac). Hasilnya menampilkan judul dan file yang cocok lebih dulu, lalu kata yang ditemukan di transkrip terbaru. Jika tidak ada hasil, pilih **Cari di Pustaka saja** untuk mencari juga di transkrip yang lebih lama.

Menghapus file bersifat permanen. Audio, transkrip, ringkasan, serta nama, judul, dan deskripsi file dihapus dari server. Tindakan ini tidak dapat dibatalkan. Salinan dalam cadangan organisasi yang sudah ada tetap tersimpan sampai cadangan itu dihapus.

Kamus kustom dan paket kosakata tidak tersedia di Voxis.

[[screenshot:dashboard-capture|Beranda Voxis dengan pilihan untuk merekam atau mengunggah]]

[[screenshot:library-search|Pencarian pustaka Voxis dengan kecocokan isi transkrip dan tombol untuk melanjutkan]]

## {#record} Rekam dan pulihkan

Untuk merekam percakapan langsung, tekan **Rekam** di **Beranda**. Tombol ini membuka halaman perekaman. Halaman itu memenuhi seluruh layar agar Anda dapat fokus dan tidak terganggu saat merekam. **Batal**, di kanan atas, membawa Anda kembali ke halaman sebelumnya.

1. Di **Sumber rekaman**, pilih apa yang ingin direkam: **Mikrofon** untuk mikrofon Anda saja, atau **Audio rapat** untuk mikrofon Anda ditambah suara dari rapat daring. **Audio rapat** hanya berfungsi di Chrome atau Edge pada komputer. Di Firefox, Safari, dan ponsel, pilihan ini tampil pudar dan Voxis hanya merekam mikrofon Anda.
2. Di **Mikrofon**, periksa mikrofon yang tertera. Jika Anda punya lebih dari satu, pilih yang tepat dari daftar.
3. Untuk memastikan suara Anda tertangkap, tekan **Uji mikrofon** lalu berbicaralah. Anda akan melihat **Suara Anda terdengar** atau **Belum ada suara. Periksa mikrofon Anda.** Langkah ini boleh dilewati, dan tidak ada yang direkam selama pengujian.
4. Tekan **Mulai merekam**.
5. Jika Anda memilih audio rapat, Voxis lebih dahulu meminta Anda memastikan bahwa persetujuan sudah ada. Setelah itu, browser menanyakan apa yang ingin dibagikan. Pastikan semua orang di rapat tahu bahwa rapat sedang direkam.

Untuk merekam rapat daring, gunakan Chrome atau Edge di komputer. Di Firefox, Safari, dan ponsel, Voxis hanya dapat merekam mikrofon Anda.

- Jika rapat berjalan di browser (Teams, Zoom, atau Google Meet versi web), bagikan tab rapat tersebut dan biarkan opsi berbagi audio tab tetap aktif.
- Jika Anda memakai aplikasi Zoom atau Teams, bagikan seluruh layar dan aktifkan opsi berbagi audio sistem. Opsi ini tetap mati sampai Anda mengaktifkannya. Di Mac, fitur ini memerlukan macOS 14.2 atau yang lebih baru, dan Mac akan meminta izin sekali untuk merekam audio sistem.
- Putar suara rapat melalui speaker atau headset default komputer Anda. Voxis tidak dapat mendengar suara yang dikirim aplikasi rapat ke perangkat lain.
- Sebaiknya gunakan headphone. Jika Anda memakai pengeras suara, mikrofon Anda ikut menangkap suara peserta lain untuk kedua kalinya.
- Jika selama satu menit tidak ada suara dari rapat, Voxis memberi peringatan di halaman perekaman dan di judul tab browser. Jika mikrofon Anda terputus, misalnya saat headset Bluetooth lepas, Voxis beralih ke mikrofon lain dan terus merekam.
- Jika Anda menghentikan berbagi layar di browser, rekaman berakhir dan disimpan. Jika internet terputus, Voxis tetap merekam dan mengirim audionya setelah koneksi pulih.

Anda bisa menekan **Jeda** kapan saja, lalu **Lanjutkan** ketika siap melanjutkan. Tekan **Hentikan**, tombol utama, setelah selesai. Tombol **Hentikan** baru bisa ditekan beberapa detik setelah Anda mulai merekam.

Jika komputer Anda mati mendadak atau tab browser tertutup saat sedang merekam, audio yang sudah tersimpan tetap dapat dipulihkan. Saat membuka kembali halaman perekaman, Voxis menawarkan dua pilihan: **Pulihkan**, untuk mengembalikan audio yang tersimpan, atau **Buang**, untuk menghapusnya.

Sebelum terunggah, potongan rekaman Anda disimpan di browser ini. Potongan itu dienkripsi, tetapi kuncinya disimpan di browser yang sama, sehingga perlindungannya hanya mencegah intipan sekilas. Saat Anda keluar, Voxis menghapusnya. Jika masih ada potongan yang belum terunggah, Voxis memperingatkan Anda terlebih dahulu. Potongan itu juga dihapus saat orang lain masuk di browser ini. Di komputer bersama, tunggu hingga unggahan selesai, lalu keluar.

Jika administrator menetapkan retensi rekaman, audio rekaman browser dihapus permanen setelah jangka waktu itu. Transkrip dan ringkasannya tetap ada.

Jika transkripsi gagal, kartu aktivitasnya menampilkan kategori kegagalan yang aman. Buka item tersebut, periksa pengaturan penyedia bila perlu, lalu coba lagi.

Gambar di bawah adalah contoh terkendali dengan data sintetis. Gambar ini menunjukkan kartu kegagalan, bukan kejadian layanan yang sebenarnya.

[[screenshot:activity-failure|Kartu aktivitas Voxis terkendali yang menampilkan pesan kegagalan transkripsi yang aman]]

[[screenshot:record|Halaman perekaman sebelum mulai, dengan sumber rekaman, mikrofon, dan tombol mulai]]

## {#summaries} Baca ringkasan dan ekspor

Pembaca menampilkan transkrip, para pembicara, dan ringkasan Anda. Di layar lebar, ringkasan Anda berada di samping transkrip, di bawah judul **Ringkasan**. Di layar yang lebih kecil atau di ponsel, buka tab **Ringkasan**. Ada empat ringkasan, masing-masing dengan satu tombol:

- **Ringkasan umum** — tentang apa percakapan itu.
- **Poin penting** — fakta-fakta penting.
- **Tindak lanjut** — siapa harus melakukan apa.
- **Tanya jawab** — pertanyaan yang muncul dan bagaimana pertanyaan itu dijawab.

Tidak ada yang dibuat sebelum Anda meminta. Model Gemma lokal menulis setiap ringkasan berdasarkan kumpulan prompt publik yang dikonfigurasi administrator Anda.

Tombol yang ringkasannya sudah siap tidak punya tanda apa pun. Tombol lainnya punya tanda kecil: lingkaran kosong untuk **Belum dibuat**, lingkaran berputar untuk **Sedang membuat…**, dan titik merah untuk **Gagal**. Buka ringkasan yang masih kosong dan Anda hanya akan melihat satu tombol — misalnya **Buat Ringkasan umum**. Tekan tombol itu dan hanya ringkasan tersebut yang dibuat. Untuk mengisi semua ringkasan yang masih kosong sekaligus, tekan **Buat semua**, di bagian atas ringkasan. Untuk mengganti ringkasan yang sudah ada, buka ringkasan itu lalu tekan **Buat ulang**, di deretan alat di bawah teksnya.

Anda juga bisa memberi sudut pandang profesional pada ringkasan Anda. Di bawah **Buat semua** ada **Gaya ringkasan** dengan tujuh opsi: **Umum**, **Hukum**, **Analisis investasi**, **Jurnalisme**, **Negosiasi**, **Komite keputusan**, dan **Investigasi**. Seperti tertulis di bawahnya, gaya ini berlaku untuk ringkasan berikutnya yang Anda buat — tombol mana pun yang Anda tekan, **Buat Ringkasan umum**, **Buat semua**, atau **Buat ulang**. Jika pilihan ini tidak muncul, berarti fitur ini belum diaktifkan pada akun Anda. Anda juga bisa mengatur gaya yang biasa Anda pakai di **Pengaturan**, bagian **Ringkasan & ekspor**. Ringkasan untuk pekerjaan berisiko tinggi tidak aktif kecuali administrator mengaktifkannya.

Ekspor tersedia dalam PDF, DOCX, dan JSON. Ekspor PDF belum mendukung aksara Tionghoa, Jepang, atau Korea dengan andal; gunakan DOCX atau JSON untuk aksara tersebut. Ekspor BAP bersifat opsional dan tidak aktif kecuali operator mengaktifkannya.

Untuk menyimpan salinan hasil kerja Anda, unduh audionya dan ekspor setiap transkrip serta ringkasan. Anda juga dapat memakai kunci API atau alat MCP untuk mengambil banyak item sekaligus.

[[screenshot:reader|Pembaca transkrip Voxis]]

[[screenshot:briefings|Kolom Ringkasan dengan empat tombolnya dan satu ringkasan yang terbuka]]

## {#admin} Administrasi, API, dan MCP

Administrator dapat memeriksa status operasional, mengatur retensi rekaman, dan mengedit prompt presentasi Gemma publik. Nama model, runtime, revisi, kuantisasi, dan data penggunaan yang tersedia muncul di area administrasi saat server melaporkannya. Kuota penyimpanan tidak diberlakukan dalam edisi ini.

Untuk menghubungkan alat lain, buat kunci API: buka **Pengaturan**, lalu **Kunci API**, lalu **Buat kunci API**. Beri nama kunci sesuai alat yang dihubungkan, hapus centang izin yang tidak diperlukan alat itu, lalu pilih masa berlaku kunci — 90 hari, bukan tanpa batas waktu. Voxis menampilkan kunci itu satu kali saja, lengkap dengan teks pengaturan siap pakai untuk beberapa alat. Alat yang mendukung MCP terhubung ke alamat Voxis Anda diikuti /mcp, misalnya `https://your-voxis-address/mcp`.

Kunci memerlukan izin **Baca ringkasan** untuk melihat ringkasan. Tanpa izin itu, ekspor transkrip hanya berisi transkrip, dan ekspor BAP ditolak.

Perlakukan kunci ini seperti kunci rumah. Siapa pun yang memegangnya bisa membaca transkrip Anda. Jika kunci ini hilang atau tidak sengaja dibagikan, tekan **Cabut** pada kunci itu, lalu buat kunci baru.

Kunci API dan alat MCP mengikuti aturan organisasi dan kepemilikan yang sama dengan aplikasi. Jangan letakkan kunci dalam kode browser, dan bagikan hanya ke alat yang Anda percayai. Kunci berhenti berfungsi sekitar satu menit setelah pemiliknya dinonaktifkan atau kehilangan akses.
