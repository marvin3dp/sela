/* Sela Signal Desk — local interface translations (Indonesian source -> English). */
(function () {
  'use strict';

  const SUPPORTED = ['system', 'id', 'en'];
  const EN = {
    /* shell & navigation */
    'Ruang kerja': 'Workspace',
    Live: 'Live',
    Siaga: 'Idle',
    Aktif: 'Active',
    Kunci: 'Keys',
    Pengaturan: 'Settings',
    Tampilan: 'Appearance',
    Aplikasi: 'Application',
    Penghubung: 'Bridge',
    Tentang: 'About',
    'Ruang siaran': 'Broadcast room',
    'Cari perintah': 'Search commands',
    'Cari perintah, model, atau pengaturan...': 'Search commands, models, or settings...',
    'Buka daftar perintah': 'Open command palette',
    'Daftar perintah': 'Command list',
    'Hasil perintah': 'Command results',
    'Navigasi utama': 'Main navigation',
    'Panel navigasi': 'Navigation panel',
    'Bagian pengaturan': 'Settings sections',
    'Buka Live': 'Open Live',
    'Buka Kunci': 'Open Keys',
    'Buka Pengaturan': 'Open Settings',
    Navigasi: 'Navigation',
    'Sembunyikan sidebar': 'Hide sidebar',
    'Tampilkan sidebar': 'Show sidebar',
    'Sembunyikan sidebar · ⌘B': 'Hide sidebar · ⌘B',
    'Tampilkan sidebar · ⌘B': 'Show sidebar · ⌘B',
    'Ganti tema': 'Switch theme',
    'Ganti ke tema terang': 'Switch to light theme',
    'Ganti ke tema gelap': 'Switch to dark theme',
    Mulai: 'Start',
    Preferensi: 'Preferences',
    Akses: 'Access',
    'Penghubung aktif': 'Bridge active',
    'Penghubung berhenti': 'Bridge stopped',
    'Penghubung bermasalah': 'Bridge issue',
    'Peringatan aktif': 'Warning active',
    'Sesi LIVE aktif': 'LIVE session active',
    'Sela sedang membawa bahasa host dan penonton.':
      'Sela is bringing the host and viewers into the same language.',
    'Menunggu siaran LIVE dengan extension Sela.':
      'Waiting for a LIVE broadcast with the Sela extension.',
    'Tekan jalankan untuk membuka jembatan lokal.': 'Press start to open the local bridge.',
    'Penghubung aktif · Menunggu sesi': 'Bridge active · Waiting for session',

    /* window & titlebar */
    'Perkecil jendela': 'Minimize window',
    'Perbesar jendela': 'Maximize window',
    'Tutup jendela': 'Close window',
    'Pintasan global menjalankan atau menghentikan penghubung':
      'Global shortcut starts or stops the bridge',

    /* onboarding */
    'Bawa bahasa yang sama ke setiap LIVE': 'Bring the same language to every LIVE',
    'Tempatkan kunci': 'Add your key',
    'Kunci Gemini AI Studio disimpan di keychain sistem.':
      'The Gemini AI Studio key is stored in the system keychain.',
    'Jalankan penghubung': 'Start bridge',
    'Server lokal aktif di 127.0.0.1:43127.': 'Local server is active at 127.0.0.1:43127.',
    'Extension Sela 0.0.1 menyambung otomatis.': 'Sela Extension 0.0.1 connects automatically.',
    'Tempel satu atau beberapa kunci sekaligus. Sela akan merotasinya otomatis saat kuota menipis.':
      'Paste one or more keys at once. Sela rotates them automatically when quota runs low.',
    Lokal: 'Local',
    'Kunci API': 'API key',
    'Tempel kunci API': 'Paste API key',
    'Belum ada kunci terdeteksi': 'No keys detected yet',
    'Disimpan aman · tidak pernah ditampilkan ulang': 'Stored safely · never shown again',
    'Simpan & jalankan': 'Save & start',
    'Butuh kunci?': 'Need a key?',
    'Google AI Studio': 'Google AI Studio',
    'Buka Google AI Studio': 'Open Google AI Studio',
    'Kunci tidak pernah ditampilkan lengkap setelah disimpan.':
      'Keys are never shown in full after saving.',

    /* live hero & stats */
    'Siap dimulai': 'Ready to start',
    'Siap membawa suara host ke penonton.': 'Ready to bring the host audio to viewers.',
    'Jalankan penghubung, lalu buka siaran LIVE dengan extension Sela aktif.':
      'Start the bridge, then open a LIVE broadcast with the Sela extension active.',
    Menunggu: 'Waiting',
    'Menunggu siaran LIVE terhubung.': 'Waiting for a LIVE broadcast to connect.',
    'Buka siaran LIVE': 'Open LIVE broadcast',
    'Buka ruang LIVE di TikTok, Twitch, atau YouTube dengan extension Sela 0.0.1 aktif. Sesi tersambung otomatis.':
      'Open a LIVE room on TikTok, Twitch, or YouTube with Sela Extension 0.0.1 active. The session connects automatically.',
    'Buka ruang LIVE di TikTok, Twitch, atau YouTube dengan extension Sela aktif & caption host akan muncul di sini.':
      'Open a LIVE room on TikTok, Twitch, or YouTube with the Sela extension active & host captions will appear here.',
    'Buka LIVE': 'Open LIVE',
    TikTok: 'TikTok',
    YouTube: 'YouTube',
    Twitch: 'Twitch',
    '--': '--',
    'Buka LIVE (TikTok)': 'Open LIVE (TikTok)',
    'Buka LIVE (Twitch)': 'Open LIVE (Twitch)',
    'Buka LIVE (YouTube)': 'Open LIVE (YouTube)',
    Menyala: 'Starting',
    'Menyiapkan penghubung': 'Preparing bridge',
    'Menyiapkan penghubung.': 'Preparing the bridge.',
    'Membuka jembatan lokal dan memuat kunci Anda.':
      'Opening the local bridge and loading your keys.',
    'On air': 'On air',
    'Sedang menerjemahkan': 'Translating now',
    'Menerjemahkan komentar': 'Translating comments',
    'Membawa suara host lintas bahasa.': 'Bringing host audio across languages.',
    'Menemani percakapan penonton.': 'Joining the viewer conversation.',
    'Caption host dan komentar diterjemahkan langsung tanpa jeda berarti.':
      'Host captions and comments are translated live without a noticeable pause.',
    'Caption host diterjemahkan langsung saat ia berbicara.':
      'Host captions are translated live as they speak.',
    'Komentar penonton diterjemahkan otomatis.': 'Viewer comments are translated automatically.',
    'Mendengarkan suara host.': 'Listening to the host.',
    'Caption akan muncul begitu host mulai berbicara.':
      'Captions will appear as soon as the host starts speaking.',
    'Menunggu komentar penonton.': 'Waiting for viewer comments.',
    'Komentar baru akan diterjemahkan otomatis di sini.':
      'New comments will be translated here automatically.',
    Host: 'Host',
    Ke: 'To',
    Otomatis: 'Auto',
    Indonesia: 'Indonesian',
    'Menghentikan…': 'Stopping…',
    'Menyalakan…': 'Starting…',
    'Hentikan penghubung': 'Stop bridge',
    'Audio host': 'Host audio',
    'Monitor audio host': 'Host audio monitor',
    'Level audio dari sesi aktif': 'Audio level from the active session',
    'Latensi p50': 'p50 latency',
    'Distribusi latensi': 'Latency distribution',
    'Tampilan penuh': 'Fullscreen',
    '{label}: {n} ms': '{label}: {n} ms',
    'Belum ada sampel latensi.': 'No latency samples yet.',
    '{n} panggilan · {m} gagal': '{n} calls · {m} failed',
    dtk: 'sec',
    '0 panggilan · 0 gagal': '0 calls · 0 failed',
    'Grafik distribusi latensi P50 sampai P99': 'Latency distribution chart P50 to P99',
    P50: 'P50',
    P75: 'P75',
    P90: 'P90',
    P95: 'P95',
    P99: 'P99',
    '—': '—',
    'Persentil dari seluruh panggilan yang cocok filter.':
      'Percentiles across every call matching the filter.',
    '0 sampel': '0 samples',
    '1 sampel': '1 sample',
    '{n} sampel': '{n} samples',
    'Tampilan penuh distribusi latensi': 'Fullscreen latency distribution',
    Perbesar: 'Zoom in',
    Perkecil: 'Zoom out',
    'Reset zoom': 'Reset zoom',
    'Zoom keluar': 'Zoom out',
    'Zoom masuk': 'Zoom in',
    'Zoom gateway': 'Gateway zoom',
    'Zoom grafik distribusi latensi': 'Latency distribution zoom',
    '100%': '100%',
    Tutup: 'Close',
    Tertinggi: 'Highest',
    Terendah: 'Lowest',
    'Rata-rata': 'Average',
    'Panggilan STT': 'STT calls',
    '{n} audio': '{n} audio',
    STT: 'STT',
    'Speech-to-Text': 'Speech-to-Text',
    'Jeda rata-rata terjemahan': 'Average translation delay',
    Antrean: 'Queue',
    'Tidak ada antrean': 'No queue',
    'Sedang menunggu giliran': 'Waiting in queue',
    Batch: 'Batch',
    terlambat: 'late',
    '0 terlambat': '0 late',
    'Kunci siap': 'Keys ready',
    'Tambahkan kunci untuk memulai': 'Add a key to get started',
    'Belum ada kunci': 'No keys yet',
    'Semua kunci menunggu': 'All keys cooling down',
    'Kunci environment aktif': 'Environment keys active',
    'Semua kunci siap dipakai': 'All keys ready',
    item: 'item',
    ms: 'ms',

    /* caption & comments */
    'Caption host': 'Host caption',
    Segmen: 'Segment',
    'Segmen 0': 'Segment 0',
    'Segmen {n}': 'Segment {n}',
    'Menyusun terjemahan…': 'Composing translation…',
    'Terjemahan aktif': 'Translation live',
    Tertunda: 'Pending',
    Menerjemahkan: 'Translating',
    Mendengar: 'Listening',
    Salin: 'Copy',
    'Salin caption': 'Copy caption',
    'Tutup peringatan': 'Dismiss warning',
    'Komentar penonton': 'Viewer comments',
    Langsung: 'Live',
    'Salin komentar': 'Copy comment',
    Komentar: 'Comment',
    Draft: 'Draft',
    'Belum diterjemahkan': 'Not translated yet',
    'Ruang komentar masih tenang.': 'The comment room is quiet.',
    'Komentar yang diterjemahkan muncul di sini tanpa perlu refresh.':
      'Translated comments appear here without refreshing.',
    'Menunggu sesi LIVE.': 'Waiting for a LIVE session.',
    'Komentar penonton akan muncul di sini setelah extension Sela tersambung.':
      'Viewer comments will appear here once the Sela extension is connected.',
    'Mode suara host saja.': 'Host audio only.',
    'Komentar tidak diterjemahkan pada sesi ini. Caption host tampil di lembar sebelah.':
      'Comments are not translated in this session. Host captions appear in the panel next to it.',
    'Belum ada suara yang ditangkap.': 'No audio captured yet.',
    'Jalankan penghubung untuk mulai menangkap suara host dan komentar LIVE.':
      'Start the bridge to capture host audio and LIVE comments.',
    'Sesi ini hanya menerjemahkan komentar.': 'This session translates comments only.',
    'Caption suara host tidak aktif pada sesi ini. Komentar penonton tetap diterjemahkan di wire sebelah.':
      'Host audio captions are off in this session. Viewer comments are still translated in the feed next to it.',
    'Menunggu host mulai berbicara.': 'Waiting for the host to speak.',
    'Begitu suara host tertangkap, caption asli dan terjemahannya muncul di lembar ini.':
      'Once host audio is captured, the original caption and its translation appear in this panel.',
    'Aktivitas 60 detik': '60-second activity',
    'Level audio dan terjemahan dari sesi ini': 'Audio level and translations from this session',
    Audio: 'Audio',
    Terjemahan: 'Translation',
    'Trace 60 detik: {n} peristiwa terjemahan': '60-second trace: {n} translation events',
    'Trace 60 detik: belum ada aktivitas terjemahan':
      '60-second trace: no translation activity yet',
    'Siaran langsung': 'Live broadcast',
    'Extension Sela': 'Sela Extension',
    'Memeriksa…': 'Checking…',
    'Memeriksa extension di browser.': 'Checking the extension in your browser.',
    Terpasang: 'Installed',
    'Belum terdeteksi': 'Not detected',
    'Terdeteksi di {browser}': 'Detected in {browser}',
    'Terpasang di browser': 'Installed in your browser',
    'Belum terpasang di browser ini.': 'Not installed in this browser yet.',
    'Extension Sela aktif di {browser}. Buka siaran LIVE lalu klik ikon Sela.':
      'Sela Extension is active in {browser}. Open a LIVE broadcast and click the Sela icon.',
    'Extension Sela aktif. Buka siaran LIVE lalu klik ikon Sela.':
      'Sela Extension is active. Open a LIVE broadcast and click the Sela icon.',
    'Extension belum terdeteksi. Pasang lewat Chrome atau Chromium desktop 116+:':
      'Extension not detected yet. Install it in Chrome or Chromium desktop 116+ or newer:',
    'Periksa lagi': 'Check again',
    'Panduan pemasangan ekstensi.': 'Extension setup guide.',
    'Tekan Jalankan penghubung di kartu atas untuk mulai menangkap suara host dan komentar LIVE.':
      'Press Start bridge in the top card to start capturing host audio and LIVE comments.',
    'Jalankan penghubung lalu buka siaran LIVE dari kartu atas untuk mulai menerjemahkan komentar.':
      'Start the bridge, then open a LIVE broadcast from the top card to translate comments.',
    Caption: 'Caption',
    'Salin ID extension': 'Copy extension ID',
    'Disimpan aman di perangkat Anda': 'Stored safely on your device',
    'Keychain sistem operasi menjadi penyimpanan utama':
      'The operating system keychain is the primary storage',
    'Fallback berkas lokal dengan izin 0600': 'Local file fallback with 0600 permissions',
    'Hanya dikirim ke endpoint Google Gemini': 'Sent only to the Google Gemini endpoint',
    'Belum ada aktivitas terjemahan': 'No translation activity yet',
    'Trace 60 detik': '60-second trace',

    /* reasons & errors */
    'Dilewati saat ramai': 'Skipped while busy',
    'Tugas basis data gagal dijalankan. Coba lagi.': 'The database task failed to run. Try again.',
    'Riwayat lokal tidak dapat dibaca. Coba lagi.': 'Local history could not be read. Try again.',
    'Riwayat lokal tidak dapat ditulis. Periksa ruang disk.':
      'Local history could not be written. Check disk space.',
    'Folder data lokal tidak dapat dibuat. Periksa izin folder konfigurasi.':
      'The local data folder could not be created. Check the configuration folder permissions.',
    'Basis data lokal tidak dapat dibuka. Periksa izin folder konfigurasi.':
      'The local database could not be opened. Check the configuration folder permissions.',
    'Skema basis data lokal tidak dapat diperbarui.':
      'The local database schema could not be updated.',
    'Basis data sejarah dibuat oleh versi aplikasi yang lebih baru. Perbarui aplikasi atau cadangkan lalu hapus berkas history.db.':
      'The local history database was created by a newer app version. Update the app, or back up and remove history.db.',
    'Riwayat lokal terhapus, tetapi berkas basis data tidak dapat dipadatkan. Periksa ruang disk.':
      'Local history was cleared, but the database file could not be compacted. Check disk space.',
    'URL dasar provider tidak valid untuk format ini.':
      'The provider base URL is not valid for this format.',
    'Kunci provider bawaan ditambah lewat tombol tambah kunci.':
      'Built-in provider keys are added through the add-key action.',
    'Data tidak dapat dikodekan untuk diekspor. Coba lagi.':
      'The data could not be encoded for export. Try again.',
    'Format ekspor tidak didukung.': 'The export format is not supported.',
    'Folder tujuan ekspor tidak dapat dibuat.':
      'The export destination folder could not be created.',
    'Berkas ekspor tidak dapat ditulis. Periksa ruang disk dan izin folder.':
      'The export file could not be written. Check disk space and folder permissions.',
    'Berkas pengaturan tidak dapat ditulis. Periksa izin folder konfigurasi.':
      'The settings file could not be written. Check the configuration folder permissions.',
    'Pengaturan tidak dapat disimpan. Coba lagi.': 'Settings could not be saved. Try again.',
    'Berkas konfigurasi tidak dapat ditulis. Periksa izin folder konfigurasi.':
      'The configuration file could not be written. Check the configuration folder permissions.',
    'Folder konfigurasi tidak dapat dibuat. Periksa izin folder konfigurasi.':
      'The configuration folder could not be created. Check the folder permissions.',
    'Mulai otomatis tidak dapat diaktifkan di sistem ini.':
      'Autostart could not be enabled on this system.',
    'Mulai otomatis tidak dapat dinonaktifkan di sistem ini.':
      'Autostart could not be disabled on this system.',
    'Kunci tersimpan tidak dapat dihapus dari penyimpanan.':
      'The stored key could not be removed from storage.',
    'Kunci tidak dapat ditulis ke penyimpanan lokal. Periksa izin folder konfigurasi.':
      'The key could not be written to local storage. Check the configuration folder permissions.',
    'Kunci sudah tidak ada. Muat ulang lalu coba lagi.':
      'The key is no longer there. Refresh and try again.',
    'Aksi jendela tidak dikenal.': 'Unknown window action.',
    'Server lokal tidak dapat dibuka di port 43127. Coba lagi beberapa saat.':
      'The local server could not open on port 43127. Try again in a moment.',
    /* providers */
    Provider: 'Provider',
    'Pilih provider': 'Choose a provider',
    'Mulai dengan Google AI Studio atau DeepSeek, atau pakai endpoint dan model Anda sendiri.':
      'Start with Google AI Studio or DeepSeek, or use your own endpoint and models.',
    'AI dan STT sudah termasuk. Cukup tempel kunci Gemini.':
      'AI and STT are included. Just paste your Gemini key.',
    Custom: 'Custom',
    'Pakai model AI dan model STT sendiri: OpenAI, Anthropic, atau Google.':
      'Use your own AI and STT models: OpenAI, Anthropic, or Google.',
    'Provider AI dan STT terpisah: OpenAI, Anthropic, Google, DeepSeek, atau OpenAI Audio.':
      'Separate AI and STT providers: OpenAI, Anthropic, Google, DeepSeek, or OpenAI Audio.',
    'Kembali pilih provider': 'Back to provider picker',
    'Provider custom': 'Custom provider',
    'Isi model AI untuk terjemahan dan model STT untuk mengubah suara menjadi teks.':
      'Fill in the AI model for translation and the STT model that turns speech into text.',
    'Nama provider': 'Provider name',
    'Model AI': 'AI model',
    'Untuk menerjemahkan caption dan komentar': 'Translates captions and comments',
    OpenAI: 'OpenAI',
    Anthropic: 'Anthropic',
    Google: 'Google',
    'Base URL': 'Base URL',
    'Kunci AI': 'AI key',
    'Model STT': 'STT model',
    'Untuk mengubah suara host menjadi teks': 'Turns host speech into text',
    'Google Live': 'Google Live',
    'OpenAI Audio': 'OpenAI Audio',
    'Kunci STT': 'STT key',
    'Provider aktif melayani terjemahan dan STT sekaligus. Tiap provider menyimpan endpoint, model, dan kuncinya sendiri.':
      'The active provider serves translation and STT together. Each provider keeps its own endpoint, models, and keys.',
    'Kunci disimpan di keychain sistem operasi; bila keychain tidak tersedia (mis. Linux headless), fallback ke berkas lokal berizin 0600 (folder konfigurasi 0700). Tidak pernah ditulis ke providers.json atau history.db':
      'Keys are stored in the operating system keychain; when the keychain is unavailable (e.g. headless Linux), they fall back to a local 0600 file (0700 config dir). Never written to providers.json or history.db',
    'Hanya dikirim ke endpoint yang Anda isi sendiri & kunci dari environment tidak ditulis ke disk':
      'Sent only to the endpoint you entered & environment keys are never written to disk',
    'Format OpenAI, Anthropic, dan Google didukung untuk AI & Google Live dan OpenAI Audio untuk STT':
      'OpenAI, Anthropic, and Google formats are supported for AI & Google Live and OpenAI Audio for STT',
    'Edit provider': 'Edit provider',
    'Belum ada kunci.': 'No keys yet.',
    'Jadikan aktif': 'Make active',
    'Tambah provider': 'Add provider',
    Cadangan: 'Fallback',
    Gateway: 'Gateway',
    'Provider aktif diganti': 'Active provider changed',
    'Provider terpilih kini melayani terjemahan dan STT.':
      'The selected provider now serves translation and STT.',
    'Gagal mengganti provider': 'Could not switch provider',
    'Kunci {n} · {role}': 'Key {n} · {role}',
    AI: 'AI',
    Compose: 'Compose',
    'Kunci tidak pernah ditampilkan ulang. Isi kunci hanya jika ingin menggantinya.':
      'Keys are never shown again. Fill a key only to replace it.',
    'Simpan provider': 'Save provider',
    'Kosongkan saat edit untuk mempertahankan kunci lama':
      'Leave empty while editing to keep existing keys',
    'Nama provider wajib diisi.': 'Provider name is required.',
    'Model AI wajib diisi.': 'AI model is required.',
    'Tempel minimal satu kunci AI terlebih dahulu.': 'Paste at least one AI key first.',
    'Format kunci AI tidak dikenali.': 'The AI key format is not recognised.',
    'Format kunci STT tidak dikenali.': 'The STT key format is not recognised.',
    'Base URL harus diawali https:// (atau loopback untuk pengembangan lokal).':
      'Base URL must start with https:// (or loopback for local development).',
    'Dari environment': 'From environment',
    'Untuk STT': 'For STT',
    'Untuk AI': 'For AI',
    'Belum ada pemakaian.': 'No usage yet.',
    'Sedang dipakai': 'In use',
    'Tidak aktif': 'Inactive',
    'Caption dan komentar diterjemahkan oleh model ini':
      'Captions and comments are translated by this model',
    'Suara host diubah menjadi teks oleh model ini':
      'Host speech is turned into text by this model',
    Endpoint: 'Endpoint',
    Format: 'Format',
    '{ok} sukses · {quota} kuota': '{ok} ok · {quota} quota',
    'Tidak ada model aktif. Tambahkan kunci atau pilih provider.':
      'No active model. Add a key or pick a provider.',
    'ID unik': 'Unique ID',
    'Dipakai di depan id model agar tidak bentrok, mis. ai/openai/gpt-6.2-sol dan stt/openai/gpt-transcribe':
      'Prefixed to model ids to avoid clashes, e.g. ai/openai/gpt-6.2-sol and stt/openai/gpt-transcribe',
    'ID unik wajib diisi: huruf kecil, angka, atau tanda hubung.':
      'Unique ID is required: lowercase letters, digits, or hyphens.',
    'ID unik ini sudah dipakai provider lain. Pilih ID lain.':
      'This unique ID is already used by another provider. Pick another one.',
    '{n} kunci': '{n} keys',
    Edit: 'Edit',
    'Semua provider': 'All providers',
    'Lihat detail kunci {tail}': 'Show key {tail} details',
    Model: 'Model',
    'Pilih model mana yang dipakai untuk terjemahan dan mana untuk Speech-to-Text. Urutan aktif = urutan rotasi saat ada kegagalan atau banyak kunci.':
      'Pick which model translates and which transcribes. Active order is the rotation order on failure or with several keys.',
    'Tambah provider AI': 'Add AI provider',
    'Tambah provider STT': 'Add STT provider',
    'Rotasi aktif': 'Active rotation',
    'Tersedia dari provider': 'Available from providers',
    'Rotasi model AI': 'AI model rotation',
    'Rotasi model Speech-to-Text': 'Speech-to-Text model rotation',
    'Rotasi model STT': 'STT model rotation',
    'Model AI tersedia': 'Available AI models',
    'Model Speech-to-Text tersedia': 'Available Speech-to-Text models',
    'Model STT tersedia': 'Available STT models',
    'Provider AI': 'AI provider',
    'Provider STT': 'STT provider',
    'Provider terpisah untuk AI (terjemahan) dan STT. Model yang dipakai diatur di halaman Model.':
      'Separate providers for AI (translation) and STT. Which models run is set on the Model page.',
    Naikkan: 'Move up',
    Turunkan: 'Move down',
    'Keluarkan dari rotasi': 'Remove from rotation',
    Pakai: 'Use',
    'Belum ada model dipilih. Tambahkan dari daftar di bawah.':
      'No model selected yet. Add one from the list below.',
    'Semua model dari provider sudah dipakai.': 'Every provider model is already in use.',
    'Gagal mengubah rotasi model': 'Could not change model rotation',
    'Buka Model': 'Open Models',
    'Model wajib diisi.': 'Model is required.',
    Hapus: 'Remove',
    'Provider AI untuk terjemahan dan provider STT untuk suara host. Keduanya terpisah.':
      'An AI provider for translation and an STT provider for host audio. They are separate.',
    'ID unik STT wajib diisi: huruf kecil, angka, atau tanda hubung.':
      'STT unique ID is required: lowercase letters, digits, or hyphens.',
    'Model STT wajib diisi.': 'STT model is required.',
    'Tempel minimal satu kunci STT terlebih dahulu.': 'Paste at least one STT key first.',
    'Format kunci API tidak dikenali.': 'The API key format is not recognised.',
    'Tempel minimal satu kunci API terlebih dahulu.': 'Paste at least one API key first.',
    '{n} model aktif': '{n} models active',
    'Kosongkan untuk memakai kunci AI': 'Leave empty to reuse the AI key',
    'Model (satu per baris)': 'Models (one per line)',
    'Terjemahan caption dan komentar': 'Translates captions and comments',
    'Suara host menjadi teks': 'Turns host speech into text',
    Nama: 'Name',
    'Jenis provider': 'Provider kind',
    'Perbesar router': 'Expand router',
    'Perbesar distribusi latensi': 'Expand latency distribution',
    'Jenis model': 'Model type',
    'Tutup tampilan penuh': 'Close fullscreen',
    Metrik: 'Metrics',
    'AI mendukung OpenAI, Anthropic, Google, DeepSeek & STT mendukung Google Live, OpenAI Audio, DeepSeek ASR, Deepgram':
      'AI supports OpenAI, Anthropic, Google, DeepSeek & STT supports Google Live, OpenAI Audio, DeepSeek ASR, Deepgram',
    'Model yang dipanggil, token, dan latensi.': 'Called models, tokens, and latency.',
    'Tiap titik adalah panggilan yang baru selesai.': 'Each dot is a call that just finished.',
    'Caption host dan komentar': 'Host captions and comments',
    'Mis. OpenAI': 'e.g. OpenAI',
    'Mis. OpenAI Audio': 'e.g. OpenAI Audio',
    'Langkah 1 dari 2 · Pilih provider': 'Step 1 of 2 · Choose a provider',
    'Langkah 2 dari 2 · Kunci Google AI Studio': 'Step 2 of 2 · Google AI Studio key',
    'Langkah 2 dari 2 · Provider AI dan STT': 'Step 2 of 2 · AI and STT providers',
    'Lewati untuk sekarang': 'Skip for now',
    'Menerjemahkan suara host dan komentar LIVE (TikTok, Twitch, YouTube) secara langsung, di perangkat ini.':
      'Translates host audio and LIVE comments (TikTok, Twitch, YouTube) live, on this device.',
    'Google AI Studio siap pakai, atau provider sendiri untuk AI dan STT.':
      'Google AI Studio works out of the box, or use your own AI and STT providers.',
    'Pilih model': 'Pick models',
    'Atur model Terjemahan dan Speech-to-Text, lalu rotasi otomatis bila ada beberapa kunci.':
      'Set Terjemahan and Speech-to-Text models, rotating automatically with several keys.',
    'Extension Sela 0.0.1 menyambung ke jembatan lokal otomatis.':
      'Sela Extension 0.0.1 connects to the local bridge automatically.',
    'Rotasi aktif · atas = prioritas utama': 'Active rotation · top = highest priority',
    'Onboarding dilewati': 'Onboarding skipped',
    'Tambahkan provider atau kunci kapan saja dari halaman Provider.':
      'Add a provider or key any time from the Provider page.',
    'Model di provider ini': 'Models on this provider',
    'Tambah model': 'Add model',
    'Kelola model': 'Manage models',
    'Kelola model {name}': 'Manage models for {name}',
    'Kembali ke provider': 'Back to provider',
    'Hapus model': 'Remove model',
    'Hapus model {model}': 'Remove model {model}',
    'Minimal satu model harus tersisa': 'At least one model must remain',
    'Minimal satu model harus tersisa di provider.':
      'At least one model must remain on the provider.',
    'Belum ada model.': 'No models yet.',
    'Model baru untuk {provider}. Nama model harus unik.':
      'New model for {provider}. The model name must be unique.',
    'Model baru untuk provider. Nama model harus unik.':
      'New model for the provider. The model name must be unique.',
    'akan dihapus dari': 'will be removed from',
    'dan dikeluarkan dari rotasi. Tindakan ini tidak dapat dibatalkan.':
      'and taken out of the rotation. This cannot be undone.',
    'Nama model': 'Model name',
    'Nama model tidak boleh mengandung spasi (maksimal 120 karakter).':
      'The model name cannot contain spaces (120 characters max).',
    'Model ini sudah ada di provider.': 'This model is already on the provider.',
    'Batas model provider tercapai (maksimal 16).': 'Provider model limit reached (16 max).',
    'Provider tidak ditemukan.': 'Provider not found.',
    'Model tidak ditemukan.': 'Model not found.',
    'Simpan model': 'Save model',
    'Model ditambahkan': 'Model added',
    'Pay As You Go': 'Pay As You Go',
    'Free Tier': 'Free Tier',
    'Tidak diketahui': 'Unknown',
    'Batas RPM/RPD tidak diketahui': 'RPM/RPD limits unknown',
    'Konkurensi {n} (tanpa batas RPM)': 'Concurrency {n} (no RPM cap)',
    'Konkurensi 150 (tanpa batas RPM)': 'Concurrency 150 (no RPM cap)',
    '{rpm} / {rpmCap} RPM · {rpd} / {rpdCap} hari ini':
      '{rpm} / {rpmCap} RPM · {rpd} / {rpdCap} today',
    'Pemakaian: {rpm} RPM · {rpd} hari ini': 'Usage: {rpm} RPM · {rpd} today',
    'Konkurensi {n} · {d} hari ini': 'Concurrency {n} · {d} today',
    'Aksi provider': 'Provider actions',
    'Periksa status provider': 'Check provider status',
    'Periksa model': 'Check model',
    'Periksa model {model}': 'Check model {model}',
    'Model tersedia.': 'Model available.',
    'Model tersedia': 'Model available',
    'Model tidak tersedia.': 'Model unavailable.',
    'Pemeriksaan model gagal.': 'Model check failed.',
    'Provider tersedia': 'Provider available',
    'URL dan kunci {provider} valid{extra}.': 'The URL and key for {provider} are valid{extra}.',
    '{model} dapat dipakai di {provider}.': '{model} works on {provider}.',
    'Provider tidak dapat diperiksa': 'Could not check the provider',
    'Model tidak dapat dipakai': 'Model unavailable',
    '{model}: {reason}': '{model}: {reason}',
    'Model tidak dapat diperiksa': 'Could not check the model',
    'Model tidak dapat diperiksa.': 'Could not check the model.',
    'Provider bawaan tidak dapat dihapus': 'Built-in providers cannot be removed',
    'Hapus provider?': 'Remove provider?',
    'Provider {name} akan dihapus dari daftar beserta kuncinya. Tindakan ini tidak dapat dibatalkan.':
      'Provider {name} will be removed from the list together with its keys. This cannot be undone.',
    'akan dihapus dari daftar beserta kuncinya. Tindakan ini tidak dapat dibatalkan.':
      'will be removed from the list together with its keys. This cannot be undone.',
    'Tambahkan kunci untuk memeriksa tier': 'Add a key to check the tier',
    'Belum diperiksa': 'Not checked yet',
    'Pemeriksaan kunci gagal.': 'Key check failed.',
    'Kunci ditolak provider.': 'The provider rejected the key.',
    'Saldo atau kuota akun habis.': 'The account balance or quota is exhausted.',
    'Batas permintaan sedang penuh.': 'The rate limit is currently full.',
    'Tidak dapat menjangkau provider.': 'Cannot reach the provider.',
    'Belum ada kunci API.': 'No API key yet.',
    'Konfigurasi ditolak.': 'The configuration was rejected.',
    'Batas provider': 'Provider limits',
    'Batas & tier': 'Limits & tier',
    Tier: 'Tier',
    'Model baru tersimpan dan tersedia di halaman Model.':
      'The new model is saved and available on the Model page.',
    'Model tidak dapat ditambahkan.': 'Could not add the model.',
    'Model dihapus': 'Model removed',
    'Model dikeluarkan dari provider dan rotasi.': 'The model left the provider and its rotation.',
    'Model tidak dapat dihapus.': 'Could not remove the model.',
    'Model tidak dapat dihapus': 'Could not remove the model',
    'Hapus model?': 'Remove model?',
    'Salin endpoint': 'Copy endpoint',
    '{n} model': '{n} models',
    'Untuk menerjemahkan caption dan komentar.': 'Translates captions and comments.',
    'Untuk mengubah suara host menjadi teks.': 'Turns host speech into text.',
    'Lanjut ke STT': 'Continue to STT',
    'Lewati STT, langsung jalankan': 'Skip STT and start',
    'Kembali ke provider AI': 'Back to AI provider',
    'Langkah 2 dari 3 · Provider AI': 'Step 2 of 3 · AI provider',
    'Langkah 3 dari 3 · Provider STT': 'Step 3 of 3 · STT provider',
    Kembali: 'Back',
    'Lewati STT': 'Skip STT',
    DeepSeek: 'DeepSeek',
    'DeepSeek ASR': 'DeepSeek ASR',
    Deepgram: 'Deepgram',
    'Deepgram STT': 'Deepgram STT',
    'AI dan STT sekaligus. Cukup tempel kunci DeepSeek.':
      'AI and STT together. Just paste a DeepSeek key.',
    'Satu kunci dipakai untuk model AI (deepseek-flash) dan STT (DeepSeek ASR).':
      'One key covers both the AI model (deepseek-flash) and STT (DeepSeek ASR).',
    'Buka DeepSeek Platform': 'Open DeepSeek Platform',
    'Langkah 2 dari 2 · Kunci DeepSeek': 'Step 2 of 2 · DeepSeek key',
    'Dapatkan kunci': 'Get a key',
    'Alur gateway ke model aktif': 'Gateway flow to active models',
    '© 2026 Sela': '© 2026 Sela',
    'Provider disimpan': 'Provider saved',
    'Provider tersimpan dan siap dipakai.': 'The provider is stored and ready to use.',
    'Provider dihapus': 'Provider removed',
    'Provider custom dikeluarkan dari daftar.': 'The custom provider was removed from the list.',
    'Provider tidak dapat disimpan.': 'The provider could not be saved.',
    'Provider tidak dapat dihapus.': 'The provider could not be removed.',
    'Provider tidak dapat dihapus': 'Provider cannot be deleted',
    'Gagal memuat metrik': 'Could not load metrics',
    'Buka Provider': 'Open Providers',
    'Buka Metrik': 'Open Metrics',
    'Tambah kunci API terlebih dahulu.': 'Add an API key first.',
    'Kosongkan untuk memakai kunci AI yang sama.': 'Leave empty to use the same AI key.',
    'Hapus provider': 'Remove provider',
    'Nama provider wajib diisi': 'Provider name is required',
    /* metrics */
    'Model apa yang dipanggil, kapan, berapa token, dan berapa lama. Aliran router memperlihatkan tiap panggilan yang selesai.':
      'Which model was called, when, how many tokens, and how long it took. The router flow shows each finished call.',
    Panggilan: 'Calls',
    '0 gagal': '0 failed',
    '{n} gagal': '{n} failed',
    'Token masuk': 'Input tokens',
    'Prompt terkirim': 'Prompt tokens sent',
    'Token keluar': 'Output tokens',
    'Hasil model': 'Model output',
    'Jendela 120 panggilan terakhir': 'Last 120 calls',
    'Router gateway': 'Gateway router',
    'Sela → gateway → model aktif. Tiap titik adalah panggilan yang baru selesai.':
      'Sela to gateway to active models. Each dot is a call that just finished.',
    'Semua peran': 'All roles',
    'Semua status': 'All statuses',
    Peran: 'Role',
    Ruang: 'Room',
    'Belum ada model aktif. Tambahkan kunci atau pilih provider.':
      'No active model yet. Add a key or pick a provider.',
    'Belum ada panggilan.': 'No calls yet.',
    'Setiap panggilan model untuk terjemahan, compose, dan Speech-to-Text akan tercatat di sini.':
      'Every model call for translation, compose, and Speech-to-Text will be recorded here.',
    'Cari metrik': 'Search metrics',
    'Filter peran': 'Filter role',
    'Filter status': 'Filter status',
    'Ringkasan metrik': 'Metrics summary',
    'Alur router gateway ke model aktif': 'Gateway router flow to active models',
    'Model yang dilayani router': 'Models served by the router',
    'Tabel metrik': 'Metrics table',
    'Tidak ada hasil yang cocok.': 'No matching results.',
    'Ubah kata kunci pencarian atau filter untuk melihat metrik lain.':
      'Change the search or filter to see other metrics.',
    'Format terjemahan tidak valid': 'Invalid translation format',
    'Kuota sementara penuh': 'Quota temporarily full',
    'Kunci ditolak': 'Key rejected',
    'Konfigurasi ditolak': 'Configuration rejected',
    'Model tidak tersedia': 'Model unavailable',
    'Jaringan terganggu': 'Network interrupted',
    'Bahasa host belum diketahui': 'Host language unknown',
    Dibatalkan: 'Cancelled',
    'Kunci API ditolak oleh provider. Periksa kembali kunci Anda di halaman Provider.':
      'The provider rejected the API key. Check your key on the Provider page.',
    'Permintaan sesi ditolak layanan. Periksa pengaturan bahasa dan coba lagi.':
      'The service rejected the session request. Check the language settings and try again.',
    'Model tidak tersedia untuk kunci atau provider ini.':
      'The model is not available for this key or provider.',
    'Kuota penuh': 'Quota full',
    'Kuota atau rate limit provider tercapai. Sela menunggu lalu mencoba lagi otomatis.':
      'The provider quota or rate limit was reached. Sela waits and retries automatically.',
    'Batas permintaan penuh': 'Rate limit reached',
    'Saldo atau kuota akun habis': 'Account balance or quota exhausted',
    'Isi ulang saldo atau periksa paket/billing di dashboard provider, lalu jalankan lagi.':
      'Top up the balance or check the plan/billing in the provider dashboard, then start again.',
    'Batas request (RPM/RPD) atau kuota provider tercapai. Sela menunggu lalu mencoba lagi otomatis.':
      'The provider request limit (RPM/RPD) or quota was reached. Sela waits and retries automatically.',
    'Protokol tidak dikenal': 'Unknown protocol',
    'Pesan dari extension tidak sesuai format yang didukung.':
      'The message from the extension does not match the supported format.',
    'Sesi lain aktif': 'Another session is active',
    'Sudah ada sesi LIVE yang memakai penghubung ini.':
      'A LIVE session is already using this bridge.',
    'Koneksi terputus': 'Connection lost',
    'Sela kehilangan koneksi ke layanan provider dan sedang menyambung ulang.':
      'Sela lost its connection to the provider service and is reconnecting.',
    'Kesalahan penghubung': 'Bridge error',
    'Terjadi gangguan saat memproses permintaan.':
      'Something went wrong while processing the request.',
    'Kuota atau rate limit provider penuh — Sela menunggu kunci tersedia lalu mencoba lagi.':
      'The provider quota or rate limit is full — Sela waits for a key and tries again.',
    'Koneksi ke provider terganggu — menyambung ulang otomatis.':
      'Connection to the provider was interrupted — reconnecting automatically.',
    'Penghubung mengirim peringatan.': 'The bridge sent a warning.',
    Peringatan: 'Warning',
    'Satu potongan audio dilewati karena tidak valid.':
      'One audio clip was skipped because it was invalid.',
    'Koneksi pulih': 'Connection restored',
    'Penghubung kembali menerima jawaban normal.': 'The bridge is receiving normal replies again.',
    'Sesi lain ditolak': 'Another session rejected',
    'Penghubung ini sudah melayani sesi LIVE aktif.':
      'This bridge is already serving an active LIVE session.',
    'Sesi LIVE terhubung': 'LIVE session connected',
    'Sela mulai membawa bahasa host dan penonton.': 'Sela is now connecting the host and viewers.',
    'Tidak dapat menyalakan penghubung.': 'Could not start the bridge.',
    'Port 43127 sudah dipakai aplikasi lain. Tutup aplikasi tersebut lalu coba lagi.':
      'Port 43127 is already used by another app. Close it and try again.',
    'Tambahkan kunci API provider terlebih dahulu.': 'Add a provider API key first.',
    'Tambahkan kunci API terlebih dahulu.': 'Add an API key first.',
    'Antarmuka sedang berjalan tanpa inti desktop.':
      'The interface is running without the desktop core.',
    'Penghubung gagal menyala': 'Bridge failed to start',
    'Server lokal siap di 127.0.0.1:43127.': 'Local server is ready at 127.0.0.1:43127.',
    'Penghubung dihentikan': 'Bridge stopped',
    'Jembatan lokal ditutup dengan rapi.': 'The local bridge closed cleanly.',
    'Gagal menghentikan': 'Failed to stop',
    'Coba lagi.': 'Try again.',
    'Coba lagi beberapa saat.': 'Try again in a moment.',
    'Tempel minimal satu kunci Gemini terlebih dahulu.': 'Paste at least one Gemini key first.',
    'Kunci disimpan': 'Key saved',
    'Kunci tersimpan aman dan siap dipakai.': 'The key is stored safely and ready to use.',
    'Kunci tidak dapat disimpan.': 'The key could not be saved.',
    'Format kunci tidak dikenali. Periksa kembali panjang dan karakternya.':
      'Unrecognised key format. Check its length and characters.',
    'Batas 64 kunci tercapai. Hapus kunci lain sebelum menambah yang baru.':
      'The 64-key limit is reached. Remove another key before adding a new one.',
    'Riwayat tidak tersimpan': 'History is not being saved',
    'Basis data lokal tidak dapat dibuka. Data sesi ini hanya disimpan di memori dan hilang saat aplikasi ditutup.':
      'The local database could not be opened. This session’s data is kept in memory only and is lost when the app closes.',
    'Ikon tray tidak tersedia': 'Tray icon unavailable',
    'Sela tetap berjalan, tetapi menu tray tidak dapat dibuat di sistem ini.':
      'Sela keeps running, but the tray menu could not be created on this system.',
    'Mulai otomatis tidak tersinkron': 'Autostart not synced',
    'Pengaturan mulai otomatis tidak dapat diterapkan ke sistem.':
      'The autostart setting could not be applied to the system.',
    'Port 43127 dipakai': 'Port 43127 in use',
    'Batas kunci tercapai': 'Key limit reached',
    'Maksimal 64 kunci dapat aktif bersamaan.': 'At most 64 keys can be active at the same time.',
    'Durasi sesi': 'Session duration',
    'Rute bahasa': 'Language route',
    'Telemetri sesi': 'Session telemetry',
    'Penyimpanan lokal tidak dapat ditulis. Periksa izin folder konfigurasi.':
      'Local storage could not be written. Check the configuration folder permissions.',
    'Kunci terakhir dihapus': 'Last key removed',
    'Penghubung dihentikan karena tidak ada kunci tersisa.':
      'The bridge stopped because no keys remain.',
    'Kunci dihapus': 'Key removed',
    'Kunci dikeluarkan dari daftar tersimpan.': 'The key was removed from stored keys.',
    'Kunci ini berasal dari variabel environment dan tidak dapat dihapus dari aplikasi.':
      'This key comes from an environment variable and cannot be removed from the app.',
    'Kunci tidak dapat dihapus.': 'The key could not be removed.',
    'Gagal menghapus kunci': 'Failed to remove key',
    'Pengaturan tidak tersimpan': 'Settings not saved',
    'Tautan tidak dapat dibuka': 'Link could not be opened',
    'Alamat ini tidak ada dalam daftar yang diizinkan.': 'This address is not in the allowed list.',
    Disalin: 'Copied',
    '{label} disalin ke papan klip.': '{label} copied to the clipboard.',
    'Gagal menyalin': 'Copy failed',
    'Papan klip tidak tersedia.': 'Clipboard is unavailable.',
    'Statistik direset': 'Statistics reset',
    'Penghitung sesi dimulai dari nol.': 'Session counters start from zero.',
    'Gagal mereset': 'Reset failed',
    'Gagal memuat': 'Failed to load',
    'Antarmuka tidak dapat terhubung ke inti Sela.':
      'The interface could not connect to the Sela core.',
    '{n} kunci terdeteksi': '{n} keys detected',
    'kunci terdeteksi': 'keys detected',
    Teks: 'Text',
    'Alamat WebSocket': 'WebSocket address',

    /* keys view */
    'Kunci Gemini': 'Gemini keys',
    'Beberapa kunci dibagi bergiliran per model. Kunci lengkap tidak pernah ditampilkan kembali setelah disimpan.':
      'Several keys are rotated per model. Full keys are never shown again after saving.',
    'Kunci environment dibaca saat mulai dan tidak disimpan ke disk.':
      'Environment keys are read at startup and not saved to disk.',
    'Sumber: —': 'Source: —',
    'Sumber: {label}': 'Source: {label}',
    'Belum ada kunci Gemini.': 'No Gemini keys yet.',
    'Tambahkan minimal satu kunci dari Google AI Studio untuk mulai menerjemahkan.':
      'Add at least one key from Google AI Studio to start translating.',
    'Tambah kunci': 'Add key',
    'Tambah kunci pertama': 'Add first key',
    'Tambah kunci baru': 'Add new key',
    'Tambah kunci Gemini': 'Add Gemini keys',
    'Kunci baru disimpan aman dan tidak ditampilkan ulang.':
      'New keys are stored safely and never shown again.',
    'Pisahkan dengan koma, baris baru, titik koma, atau array':
      'Separate with commas, new lines, semicolons, or an array',
    'Simpan kunci': 'Save keys',
    Batal: 'Cancel',
    'Tutup dialog': 'Close dialog',
    'Tampilkan kunci': 'Show keys',
    'Sembunyikan kunci': 'Hide keys',
    'Keychain sistem': 'System keychain',
    'Berkas 0600': '0600 file',
    'Environment + keychain': 'Environment + keychain',
    'Environment + berkas 0600': 'Environment + 0600 file',
    'Belum ada': 'None',
    Siap: 'Ready',
    'Jeda {n}s': 'Cooling {n}s',
    'Jeda {n} hari': 'Cooling down {n}d',
    Batas: 'Limit',
    Nonaktif: 'Inactive',
    'Kunci environment · tidak disimpan': 'Environment key · not saved',
    'Tersimpan · {label}': 'Stored · {label}',
    'Belum ada pemakaian': 'No usage yet',
    'Suara Live': 'Live Voice',
    '0 / 10 RPM · 0 / 500 hari ini': '0 / 10 RPM · 0 / 500 today',
    '{n} / {rpm} RPM · {d} / {cap} hari ini': '{n} / {rpm} RPM · {d} / {cap} today',
    '{model} · {n} panggilan/menit · {d} hari ini': '{model} · {n} calls/min · {d} today',
    'Kunci {n}': 'Key {n}',
    'Berasal dari environment': 'From environment',
    'Hapus kunci': 'Remove key',
    'Hapus kunci {tail}': 'Remove key {tail}',
    '{n} jawaban sukses': '{n} successful replies',
    '{n} kali kena kuota': '{n} quota hits',
    'Tersimpan · Keychain sistem': 'Stored · System keychain',
    'Tersimpan · Berkas 0600': 'Stored · 0600 file',
    '{n} kunci dari environment aktif dan tidak disimpan ke disk.':
      '{n} keys from the environment are active and not saved to disk.',

    /* settings */
    'Sesuaikan tampilan, perilaku jendela, dan cara Sela berjalan di perangkat ini.':
      'Adjust appearance, window behaviour, and how Sela runs on this device.',
    'Tema dan gerak antarmuka': 'Theme and interface motion',
    Tema: 'Theme',
    'Ikuti sistem, atau pilih gelap/terang.': 'Follow the system, or choose dark/light.',
    Auto: 'Auto',
    'Ikut sistem': 'Follow system',
    Gelap: 'Dark',
    Grafit: 'Graphite',
    Terang: 'Light',
    Kertas: 'Paper',
    Gerak: 'Motion',
    'Kurangi animasi antarmuka.': 'Reduce interface animations.',
    Penuh: 'Full',
    Dikurangi: 'Reduced',
    'Bahasa antarmuka': 'Interface language',
    'Pilih bahasa tampilan aplikasi.': 'Choose the app display language.',
    'Ikuti sistem': 'Follow system',
    'Bahasa Indonesia': 'Bahasa Indonesia',
    English: 'English',
    Environment: 'Environment',
    'Notifikasi dan perilaku saat jendela ditutup': 'Notifications and close behaviour',
    'Notifikasi sistem': 'System notifications',
    'Beri tahu saat kuota habis atau kunci ditolak.':
      'Notify when quota runs out or a key is rejected.',
    'Mulai otomatis': 'Start automatically',
    'Buka Sela saat Anda masuk ke sistem.': 'Open Sela when you sign in.',
    'Perkecil ke tray': 'Minimize to tray',
    'Tombol tutup menyembunyikan jendela, penghubung tetap hidup.':
      'The close button hides the window while the bridge stays alive.',
    'Alamat dan protokol lokal untuk extension': 'Local address and protocol for the extension',
    'WebSocket lokal': 'Local WebSocket',
    'Origin extension': 'Extension origin',
    'Versi extension': 'Extension version',
    'Salin alamat WebSocket': 'Copy WebSocket address',
    'Salin origin extension': 'Copy extension origin',
    'Reset statistik': 'Reset statistics',
    'Tentang Sela': 'About Sela',
    'Penghubung Rust dan antarmuka native Tauri': 'Rust bridge and native Tauri interface',
    'Versi desktop': 'Desktop version',
    Protokol: 'Protocol',
    Mesin: 'Engine',
    Huruf: 'Type',
    'Semua huruf, ikon, dan aset dibundel lokal. Aplikasi tidak memuat aset dari jaringan saat berjalan.':
      'All fonts, icons, and assets are bundled locally. The app loads no assets from the network while running.',
    'Huruf, ikon, dan aset': 'Fonts, icons, and assets',
    'Tampilan · Bahasa antarmuka': 'Appearance · Interface language',

    /* data */
    Data: 'Data',
    Arsip: 'Archive',
    10: '10',
    25: '25',
    50: '50',
    'Buka Data': 'Open Data',
    'Riwayat terjemahan, komentar, draft, dan penggunaan kunci tersimpan lokal di perangkat ini. Kunci lengkap tidak pernah disimpan.':
      'Translation history, comments, drafts, and key usage are stored locally on this device. Full keys are never stored.',
    Export: 'Export',
    '.csv': '.csv',
    '.json': '.json',
    'Export CSV': 'Export CSV',
    'Export JSON': 'Export JSON',
    'Hapus data': 'Clear data',
    'Jenis data': 'Data type',
    Riwayat: 'History',
    'Penggunaan kunci': 'Key usage',
    'Lokal · SQLite': 'Local · SQLite',
    'Data lokal': 'Local data',
    Database: 'Database',
    SQLite: 'SQLite',
    'SQLite · history.db': 'SQLite · history.db',
    'Tersimpan lokal di history.db · hanya tail kunci yang dicatat.':
      'Stored locally in history.db · only key tails are recorded.',
    'Tabel data': 'Data table',
    'Cari data': 'Search data',
    'Filter data': 'Data filter',
    'Muat ulang': 'Refresh',
    'Semua jenis': 'All types',
    'Semua hasil': 'All results',
    'Cari teks asli atau terjemahan…': 'Search original or translated text…',
    'Cari kunci atau model…': 'Search key or model…',
    'Cari model, provider, atau kunci…': 'Search model, provider, or key…',
    'Sumber data': 'Data source',
    Waktu: 'Time',
    Jenis: 'Type',
    Bahasa: 'Language',
    'Teks asli': 'Original',
    Status: 'Status',
    Hasil: 'Result',
    Latensi: 'Latency',
    Selesai: 'Done',
    Gagal: 'Failed',
    Sukses: 'Success',
    Kuota: 'Quota',
    Auth: 'Auth',
    Jaringan: 'Network',
    Konfigurasi: 'Config',
    'Tidak tersedia': 'Unavailable',
    'Tak dikenal': 'Unknown',
    'Belum ada data.': 'No data yet.',
    'Riwayat terjemahan dan komentar yang masuk akan muncul di sini setelah sesi LIVE berjalan.':
      'Translation history and incoming comments appear here once a LIVE session runs.',
    'Penggunaan kunci akan tercatat di sini saat Sela memanggil Gemini.':
      'Key usage is recorded here while Sela calls Gemini.',
    'Penggunaan kunci akan tercatat di sini saat Sela memanggil provider.':
      'Key usage is recorded here while Sela calls a provider.',
    'Ubah kata kunci pencarian atau filter untuk melihat data lain.':
      'Change the search or filter to see other data.',
    'Menampilkan {from}–{to} dari {total}': 'Showing {from}–{to} of {total}',
    'Baris per halaman': 'Rows per page',
    'Halaman {page} dari {pages}': 'Page {page} of {pages}',
    'Halaman pertama': 'First page',
    'Halaman sebelumnya': 'Previous page',
    'Halaman berikutnya': 'Next page',
    'Halaman terakhir': 'Last page',
    '{n} baris diekspor ke {path}': '{n} rows exported to {path}',
    Error: 'Error',
    'Export selesai': 'Export complete',
    'Gagal memuat data': 'Could not load data',
    'Export gagal': 'Export failed',
    'Data tidak dapat diekspor. Coba lagi.': 'The data could not be exported. Try again.',
    'Hapus semua data?': 'Clear all data?',
    'Riwayat terjemahan, komentar, draft, sesi, dan penggunaan kunci akan dihapus permanen dari perangkat ini. Tindakan ini tidak dapat dibatalkan.':
      'Translation history, comments, drafts, sessions, and key usage will be permanently deleted from this device. This cannot be undone.',
    'Hapus semua data': 'Clear all data',
    'Data dihapus': 'Data cleared',
    'Semua riwayat lokal telah dihapus.': 'All local history has been cleared.',
    'Gagal menghapus data': 'Could not clear data',
    'Data tidak dapat dihapus. Coba lagi.': 'The data could not be cleared. Try again.',

    /* command palette & modal */
    'Tema Gelap': 'Dark theme',
    'Tema Terang': 'Light theme',
    'Tema Auto': 'Auto theme',
    'Gerak Penuh': 'Full motion',
    'Gerak Dikurangi': 'Reduced motion',
    'Tidak ada perintah yang cocok.': 'No matching commands.',
    'Pilih tema': 'Choose theme',
    'Salin alamat jembatan lokal': 'Copy local bridge address',
    navigasi: 'navigate',
    jalankan: 'run',
    tutup: 'close',
    '-- → --': '-- → --',
    '/': '/',
    0: '0',
    1: '1',
    2: '2',
    3: '3',
    'DM Sans · Lora': 'DM Sans · Lora',
    'Rust + Tauri 2': 'Rust + Tauri 2',
    'WebSocket v1': 'WebSocket v1',
    'Signal Desk': 'Signal Desk',
    Sela: 'Sela',
  };

  const HTML_EN = {
    'ext.steps':
      '<li>Extract <code>sela-chrome-0.0.1.zip</code> and open the <code>sela/extension</code> folder.</li><li>Open <code>chrome://extensions</code> and turn on <strong>Developer mode</strong>.</li><li>Choose <strong>Load unpacked</strong> and select the <code>extension</code> folder.</li><li>Reload the extensions page, then press <strong>Check again</strong>.</li>',
  };

  const FALLBACK_LANGUAGE = 'en';
  const DICTIONARIES = { en: EN };

  const LANGUAGE_NAMES = {
    id: {
      id: 'Indonesia',
      en: 'Inggris',
      zh: 'Mandarin',
      ja: 'Jepang',
      ko: 'Korea',
      th: 'Thai',
      vi: 'Vietnam',
      ms: 'Melayu',
      fil: 'Filipina',
      ar: 'Arab',
      es: 'Spanyol',
      fr: 'Prancis',
      de: 'Jerman',
      pt: 'Portugis',
      hi: 'Hindi',
      it: 'Italia',
      ru: 'Rusia',
      tr: 'Turki',
      km: 'Khmer',
      my: 'Myanmar',
    },
    en: {
      id: 'Indonesian',
      en: 'English',
      zh: 'Mandarin',
      ja: 'Japanese',
      ko: 'Korean',
      th: 'Thai',
      vi: 'Vietnamese',
      ms: 'Malay',
      fil: 'Filipino',
      ar: 'Arabic',
      es: 'Spanish',
      fr: 'French',
      de: 'German',
      pt: 'Portuguese',
      hi: 'Hindi',
      it: 'Italian',
      ru: 'Russian',
      tr: 'Turkish',
      km: 'Khmer',
      my: 'Burmese',
    },
  };

  let preference = 'system';
  let captured = false;
  const records = [];
  const htmlRecords = [];

  function normalizeLanguage(value) {
    return SUPPORTED.includes(value) ? value : 'system';
  }

  function resolve(pref, locales) {
    const chosen = normalizeLanguage(pref);
    if (chosen !== 'system') return chosen;
    const list =
      Array.isArray(locales) && locales.length
        ? locales
        : (typeof navigator !== 'undefined' && (navigator.languages || [navigator.language])) || [
            'en',
          ];
    for (const raw of list) {
      const locale = String(raw || '').toLowerCase();
      if (
        locale === 'id' ||
        locale.startsWith('id-') ||
        locale.startsWith('id_') ||
        locale === 'in' ||
        locale.startsWith('in-')
      )
        return 'id';
      if (locale === 'en' || locale.startsWith('en-') || locale.startsWith('en_')) return 'en';
    }
    return 'en';
  }

  function interpolate(template, vars) {
    if (!vars) return template;
    return String(template).replace(/\{(\w+)\}/g, (match, name) =>
      Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match,
    );
  }

  function effective() {
    return resolve(preference);
  }

  function translationFor(key) {
    if (effective() === 'id') return key;
    const dictionary = DICTIONARIES[effective()];
    if (dictionary && Object.prototype.hasOwnProperty.call(dictionary, key)) return dictionary[key];
    if (Object.prototype.hasOwnProperty.call(EN, key)) return EN[key];
    return key;
  }

  function translateRaw(raw) {
    const lead = (raw.match(/^\s*/) || [''])[0];
    const trail = (raw.match(/\s*$/) || [''])[0];
    const core = raw.slice(lead.length, raw.length - trail.length).replace(/\s+/g, ' ');
    if (effective() === 'id') return lead + core + trail;
    return lead + translationFor(core) + trail;
  }

  function t(key, vars) {
    return interpolate(translationFor(key), vars);
  }

  function languageLabel(code) {
    if (code === 'auto') return t('Otomatis');
    const table = LANGUAGE_NAMES[effective()] || LANGUAGE_NAMES.id;
    return table[code] || code || t('Otomatis');
  }

  function locale() {
    return effective() === 'id' ? 'id-ID' : 'en-US';
  }

  function isSkipped(el) {
    if (!el || !el.closest) return true;
    return Boolean(el.closest('script,style,svg,code,kbd,pre,[data-no-i18n]'));
  }

  const ATTRS = ['title', 'aria-label', 'placeholder', 'alt'];

  function capture(root = document) {
    if (captured || !root) return;
    captured = true;

    const htmlNodes = root.querySelectorAll ? root.querySelectorAll('[data-i18n-html]') : [];
    htmlNodes.forEach((el) => {
      const key = el.getAttribute('data-i18n-html');
      if (!key) return;
      htmlRecords.push({
        el,
        key,
        original: el.innerHTML,
        last: el.innerHTML,
      });
    });

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        const parent = node.parentElement;
        if (isSkipped(parent)) return NodeFilter.FILTER_REJECT;
        if (parent && parent.tagName === 'TEXTAREA') return NodeFilter.FILTER_REJECT;
        if (parent && parent.closest('[data-i18n-html]')) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let node;
    while ((node = walker.nextNode())) {
      records.push({ node, original: node.nodeValue, last: node.nodeValue });
    }

    if (root.querySelectorAll) {
      root.querySelectorAll('*').forEach((el) => {
        if (isSkipped(el)) return;
        if (el.closest('[data-i18n-html]')) return;
        ATTRS.forEach((attr) => {
          if (!el.hasAttribute(attr)) return;
          const value = el.getAttribute(attr);
          if (!value || !value.trim()) return;
          const probe = translateRaw(value);
          if (probe === value && effective() === 'en') return;
          records.push({ el, attr, original: value, last: value });
        });
      });
    }
    apply();
  }

  function apply() {
    if (typeof document === 'undefined') return;
    document.documentElement.lang = effective();
    records.forEach((record) => {
      if (record.node) {
        if (!record.node.isConnected) return;
        if (record.node.nodeValue !== record.last) return;
        const next = translateRaw(record.original);
        if (record.node.nodeValue !== next) record.node.nodeValue = next;
        record.last = next;
      } else {
        if (!record.el || !record.el.isConnected) return;
        if (record.el.getAttribute(record.attr) !== record.last) return;
        const next = translateRaw(record.original);
        if (record.el.getAttribute(record.attr) !== next) record.el.setAttribute(record.attr, next);
        record.last = next;
      }
    });
    htmlRecords.forEach((record) => {
      if (!record.el || !record.el.isConnected) return;
      if (record.el.innerHTML !== record.last) return;
      const next =
        effective() !== 'id' && Object.prototype.hasOwnProperty.call(HTML_EN, record.key)
          ? HTML_EN[record.key]
          : record.original;
      if (record.el.innerHTML !== next) record.el.innerHTML = next;
      record.last = next;
    });
  }

  function setPreference(value) {
    preference = normalizeLanguage(value);
    return effective();
  }

  function ready() {
    return captured;
  }

  function missing() {
    const out = [];
    const seen = new Set();
    records.forEach((record) => {
      const raw = record.original;
      const core = raw.trim().replace(/\s+/g, ' ');
      if (core && !Object.prototype.hasOwnProperty.call(EN, core) && !seen.has(core)) {
        seen.add(core);
        out.push(core);
      }
    });
    return out;
  }

  window.SelaI18n = {
    SUPPORTED,
    resolve,
    setPreference,
    effective,
    t,
    languageLabel,
    locale,
    capture,
    apply,
    ready,
    missing,
    translate: translateRaw,
    _dictionary: EN,
    fallback: FALLBACK_LANGUAGE,
  };
})();
