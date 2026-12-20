# Technical PRD & Blueprint: SpeedCut AI — Lightweight Modular Video Editor

Dokumen ini adalah spesifikasi teknis (*Product Requirements Document*) dan panduan eksekusi bertahap untuk membangun aplikasi web **SpeedCut AI** di **Google AI Studio (Build Mode)**, yang nantinya juga bisa diunduh dan dikembangkan lebih lanjut secara lokal di Windows (VS Code).

## 1. Ringkasan Produk & Filosofi Desain

**SpeedCut AI** adalah *Pre-Edit & Speed-Editing Engine* berbasis browser yang sangat ringan. Aplikasi ini memangkas 80% pekerjaan repetitif dalam editing video (potong jeda hening, *jump-cut zoom*, preset font animasi, transisi, *auto-SFX*, dan B-roll) dengan **mode 1-klik lokal**, dilengkapi **Chat AI opsional** untuk mengendalikan timeline, serta **Multi-NLE Exporter** agar hasil *rough-cut* bisa langsung dilanjutkan di Premiere Pro, After Effects, atau CapCut Desktop.

### Prinsip Utama

* **Ringan di Laptop Standar:** Berjalan 100% di tab browser (React + Vite) tanpa Electron, tanpa Docker, dan tanpa beban GPU berat saat *preview*.

* **1-Klik Lokal Tanpa Wajib AI:** Fitur *auto-cut* hening, preset font animasi, *jump-cut zoom*, dan *auto-SFX* berjalan deterministik langsung di browser tanpa memerlukan panggilan API LLM.

* **JSON Timeline sebagai Single Source of Truth:** Seluruh elemen video, potongan, B-roll, caption, animasi, dan SFX disimpan dalam satu objek `project.json`. Baik tombol 1-klik, *drag-and-drop* manual di timeline, Chat AI, maupun Exporter semuanya membaca dan mengubah struktur data yang sama.

* **Anti-Lock-In (Multi-NLE Export):** Pengguna bebas mengekspor hasil akhir langsung dari browser atau mengekspor struktur timeline ke `.xml` (Premiere Pro), `.jsx` (After Effects), `draft_content.json` (CapCut), dan `.srt`.

## 2. Arsitektur Sistem & Tech Stack

### Stack Utama (Google AI Studio Build)

| Layer | Teknologi | Peran & Alasan Pemilihan |
| :--- | :--- | :--- |
| **UI & Framework** | React 19, TypeScript, Vite, Tailwind CSS | Cepat, modular, ringan di browser, dan didukung penuh oleh Google AI Studio Build. |
| **State Management** | Zustand (+ riwayat Undo/Redo) | Menyimpan `EditorProject` (`project.json`) sebagai *Single Source of Truth* tanpa re-render berat. |
| **Audio & Auto-Cut** | Web Audio API (`AudioContext`) | Menganalisis *waveform* & level desibel (RMS) langsung di browser untuk memotong jeda hening secara akurat. |
| **Preview & Animasi** | HTML5 `<video>` + CSS/HTML Overlay | Menampilkan preset font animasi (gaya *Tscaps*), komponen motion (gaya *FloomHQ*), dan *punch-in zoom* secara *real-time* tanpa render berat. |
| **Auto-SFX Engine** | Web Audio Synthesizer + Upload `.wav`/`.mp3` | Menyediakan suara `whoosh`, `pop`, `click`, dan `riser` bawaan secara sintesis lokal (tanpa aset eksternal rusak) plus opsi upload SFX sendiri. |
| **Chat AI (Opsional)** | `@google/genai` (Gemini Function Calling) | Mengendalikan `project.json` lewat perintah bahasa natural dan membuat transkrip + *timestamp* otomatis dari audio/video. |
| **Multi-NLE Export** | Pure TypeScript Generators (Blob Download) | Menghasilkan file `.xml`, `.jsx`, `draft_content.json`, `.srt`, dan `.json` secara instan di sisi klien. |

### Jalur Upgrade Lokal (Opsional Pasca-AI Studio)

Setelah proyek diunduh dari Google AI Studio ke VS Code di Windows, arsitektur `project.json` ini dapat langsung disambungkan ke backend lokal kecil (Node.js/Python) untuk menambahkan:

* **WhisperX lokal** untuk transkrip video berdurasi panjang (tanpa batas ukuran API).

* **FFmpeg native** untuk pembuatan *proxy* 480p dan render MP4 kualitas penuh super cepat.

* **Remotion CLI** untuk merender *transparent overlay* (`.mov` ProRes 4444 / `.webm` alpha) dari preset animasi browser.

## 3. Skema Data Utama (`project.json`)

Semua modul (UI Timeline, Rule Engine 1-Klik, Chat AI, dan Multi-NLE Exporter) wajib mematuhi kontrak TypeScript berikut di `src/types/project.ts`:

```typescript
export type AspectRatio = '9:16' | '16:9' | '1:1' | '4:5';

export type CaptionPresetId =
  | 'viral-pop'
  | 'magazine-serif'
  | 'minimal-clean'
  | 'neon-glow'
  | 'box-highlight';

export type TransitionType = 'none' | 'cut' | 'zoom-in' | 'slide-up' | 'fade';

export type SfxKind = 'whoosh' | 'pop' | 'click' | 'riser' | 'custom';

export type MotionComponentType =
  | 'notification-banner'
  | 'typing-text'
  | 'keyword-callout'
  | 'lower-third';

export interface MediaAsset {
  id: string;
  name: string;
  type: 'video' | 'audio' | 'image';
  url: string; // ObjectURL di browser atau path lokal saat export
  durationSec: number;
  width?: number;
  height?: number;
}

export interface TimelineClip {
  id: string;
  assetId: string;
  sourceStartSec: number;
  sourceEndSec: number;
  timelineStartSec: number;
  timelineEndSec: number;
  scale: number; // 1.0 = normal, 1.12 = punch-in jump-cut zoom
  transitionIn: TransitionType;
  muted?: boolean;
}

export interface BrollClip {
  id: string;
  assetId?: string; // Opsional jika masih berupa placeholder/keyword
  keyword: string;
  timelineStartSec: number;
  timelineEndSec: number;
  opacity: number;
  transitionIn: TransitionType;
}

export interface CaptionWord {
  word: string;
  startSec: number;
  endSec: number;
  highlight?: boolean;
}

export interface CaptionSegment {
  id: string;
  text: string;
  startSec: number;
  endSec: number;
  words: CaptionWord[];
}

export interface MotionOverlay {
  id: string;
  type: MotionComponentType;
  timelineStartSec: number;
  timelineEndSec: number;
  props: {
    title?: string;
    subtitle?: string;
    accentColor?: string;
    position?: 'top' | 'center' | 'bottom';
  };
}

export interface SfxEvent {
  id: string;
  kind: SfxKind;
  label: string;
  timelineStartSec: number;
  durationSec: number;
  volumeDb: number; // Default -14 dB
  customAssetId?: string;
}

export interface EditorProject {
  id: string;
  name: string;
  fps: number; // Default 30
  aspectRatio: AspectRatio;
  assets: MediaAsset[];
  mainTrack: TimelineClip[];
  brollTrack: BrollClip[];
  captions: {
    enabled: boolean;
    preset: CaptionPresetId;
    accentColor: string;
    fontSizePx: number;
    yPositionPercent: number; // Default 78%
    segments: CaptionSegment[];
  };
  motionTrack: MotionOverlay[];
  sfxTrack: SfxEvent[];
  silenceConfig: {
    thresholdDb: number; // Default -35
    minSilenceSec: number; // Default 0.45
    paddingSec: number; // Default 0.08
  };
}
```

## 4. Spesifikasi Modul & Fitur Inti

### Modul A: 1-Klik Auto-Cut Hening & Jump-Cut Zoom (Inspirasi Vedit)

* **Analisis Audio Lokal:** Ekstrak *channel* audio dari video utama menggunakan `AudioContext.decodeAudioData()`, hitung RMS per jendela `20ms`, lalu ubah ke skala dB.

* **Pemotongan Otomatis:** Segmen dengan durasi hening melebihi `minSilenceSec` di bawah `thresholdDb` otomatis dibuang; segmen aktif diberi bantalan (`paddingSec`) di awal dan akhir agar konsonan kata tidak terpotong.

* **Jump-Cut Masking:** Opsi 1-klik yang otomatis memberi `scale: 1.0` dan `scale: 1.12` secara selang-seling pada klip `mainTrack` yang berurutan agar potongan terasa dinamis.

### Modul B: Preset Font & Animasi Caption (Inspirasi Tscaps)

Menyediakan 5 preset berbasis CSS yang aktif secara *real-time* di atas `<video>` preview:

1. **`viral-pop`**: Huruf tebal *uppercase*, *stroke* hitam, kata aktif membesar (*scale pop*) dengan warna aksen kuning/hijau.

2. **`magazine-serif`**: Tipografi serif elegan, *fade-in* halus, latar semi-transparan tipis.

3. **`minimal-clean`**: Sans-serif modern, rata tengah bawah, *drop shadow* halus.

4. **`neon-glow`**: Efek cahaya neon di sekitar kata aktif.

5. **`box-highlight`**: Kotak warna solid bergerak mengikuti kata yang sedang diucapkan.

### Modul C: Plugin Motion Graphics & Auto-SFX (Inspirasi FloomHQ)

* **Komponen Motion Siap Pakai:**

  * `NotificationBanner`: Pop-up notifikasi bergaya pesan masuk (ikon, judul, isi singkat) dengan animasi *spring slide-down*.

  * `TypingText`: Teks bergaya ketikan mesin tik dengan kursor berkedip.

  * `KeywordCallout`: Kartu kata kunci besar di tengah/atas layar untuk penekanan poin.

  * `LowerThird`: Label nama/topik minimalis di kiri bawah.

* **Rule Engine Auto-SFX (1-Klik):**

  * Setiap B-roll masuk atau klip dengan transisi `zoom-in`/`slide-up` → otomatis tambahkan `whoosh` tepat `0.15` detik sebelum titik mulai (`volumeDb: -14`).

  * Setiap `MotionOverlay` muncul → otomatis tambahkan `pop` tepat di `timelineStartSec`.

  * Dilengkapi *built-in* Web Audio SFX Synthesizer sehingga suara `whoosh`, `pop`, `click`, dan `riser` langsung berbunyi di preview tanpa harus mencari file `.wav` dulu.

### Modul D: Timeline Interaktif Ringan (Human-in-the-Loop)

* Menampilkan 4 *track* sejajar: **Main Video**, **B-Roll**, **Motion & Captions**, dan **SFX**.

* Interaksi wajib: *playhead scrubbing*, klik item untuk membuka *Inspector Panel* di kanan, geser (*drag*) posisi item pada timeline, trim ujung kiri/kanan, tombol **Split at Playhead**, **Delete**, dan **Undo/Redo**.

### Modul E: Sidebar Chat AI Controller (Opsional — Gemini Function Calling)

* Menggunakan `@google/genai` dengan *tool declarations* yang langsung terhubung ke aksi Zustand store:

  * `auto_cut_silence(thresholdDb, minSilenceSec)`

  * `apply_jump_cut_zoom(enabled, zoomScale)`

  * `apply_caption_preset(preset, accentColor)`

  * `add_broll_slot(startSec, endSec, keyword)`

  * `add_motion_overlay(type, startSec, endSec, title, subtitle)`

  * `auto_generate_sfx()`

  * `update_or_delete_item(track, itemId, action, changes)`

* Dilengkapi tombol **Auto-Transcribe (Gemini)** untuk menghasilkan `CaptionSegment[]` otomatis dari video yang diunggah.

### Modul F: Multi-NLE Exporter

Menghasilkan file unduhan valid langsung dari `project.json`:

1. **Premiere Pro / DaVinci Resolve (`.xml`):** Format Final Cut Pro 7 XML (`xmeml version="4"`) yang memetakan `mainTrack`, `brollTrack`, dan `sfxTrack` ke `<video>` dan `<audio>` `<track>` dengan *frame count* sesuai `fps`.

2. **After Effects (`.jsx`):** Skrip ExtendScript siap jalan (`File -> Scripts -> Run Script File`) yang membuat `CompItem`, mengimpor file media berdasarkan nama file, memotong `inPoint`/`outPoint`, memasang *keyframe* skala (*jump-cut zoom*), serta membuat `TextLayer` native untuk setiap segmen caption.

3. **CapCut Desktop (`draft_content.json`):** Struktur JSON draft CapCut dengan `tracks` (video, audio, text), `materials`, dan konversi waktu ke **mikrodetik** (`sec * 1_000_000`), disertai petunjuk singkat penempatan ke folder `CapCut Drafts`.

4. **Subtitle (`.srt`) & Project File (`.json`):** Untuk backup, berbagi proyek, atau impor subtitle universal.

5. **Quick Browser Export (`.webm`):** Opsional untuk video pendek menggunakan `<canvas>` + `MediaRecorder` yang menangkap video beserta overlay caption & motion.

## 5. Struktur Folder Proyek

```text
src/
├── types/
│   └── project.ts              # Seluruh TypeScript interface project.json
├── store/
│   └── useEditorStore.ts       # Zustand store + Undo/Redo + helper mutasi
├── engine/
│   ├── silenceDetector.ts      # Web Audio API silence detection & auto-cut
│   ├── sfxSynth.ts             # Web Audio synthesizer untuk whoosh/pop/click/riser
│   └── autoRules.ts            # Rule engine 1-klik (jump-cut zoom, auto-SFX)
├── presets/
│   └── captions.ts             # 5 preset gaya & animasi caption CSS
├── plugins/
│   └── MotionOverlays.tsx      # NotificationBanner, TypingText, KeywordCallout, LowerThird
├── ai/
│   └── geminiController.ts     # Gemini Function Calling & Auto-Transcribe
├── exporters/
│   ├── premiereXml.ts          # Generator FCP7 XML (.xml)
│   ├── afterEffectsJsx.ts      # Generator ExtendScript (.jsx)
│   ├── capcutDraft.ts          # Generator draft_content.json
│   ├── srtExporter.ts          # Generator .srt
│   └── webmRecorder.ts         # Quick canvas export (.webm)
└── components/
    ├── TopBar.tsx              # Upload, tombol 1-Klik Speed Edit, menu Export
    ├── VideoStage.tsx          # Player preview + overlay caption & motion + rasio aspek
    ├── Timeline.tsx            # 4-track timeline interaktif (drag, trim, split)
    ├── InspectorPanel.tsx      # Edit properti item terpilih (font, zoom, timing)
    └── ChatSidebar.tsx         # Panel Chat AI opsional
```

## 6. Peta Comotan Open-Source (Link GitHub, Paket NPM & Cara Paste ke AI Studio)

Karena **Google AI Studio (Build Mode)** tidak bisa otomatis melakukan `git clone` dari GitHub, strategi "comot-comot" dibagi menjadi dua: **paket NPM langsung** (bisa langsung dipasang AI Studio) dan **comot file kode spesifik** (buka file dari GitHub lalu *copy-paste* ke chat AI Studio untuk diadaptasi, atau *clone* penuh saat sudah pindah ke VS Code lokal).

### Daftar Repo Open-Source Sumber Comotan

| Repo Open-Source | Modul yang Dicomot | Cara Pakai di AI Studio vs VS Code Lokal |
| :--- | :--- | :--- |
| [**Tscaps**](https://github.com/francozanardi/tscaps) *(+ [PyCaps](https://github.com/francozanardi/pycaps))* | 50+ template CSS animasi caption (*Modern, Magazine, Viral, Classic, Lab*) & animasi highlight per kata. | **Di AI Studio:** Buka 1–2 file CSS preset dari repo GitHub-nya → *paste* ke chat AI Studio agar diadaptasi ke `src/presets/captions.ts`. |
| [**FloomHQ OpenCut**](https://github.com/floomhq/opencut) | Komponen *motion graphics* siap pakai (`NotificationBanner`, `TypingText`, `AnimatedDiagram`, `AudioWaveform`, efek *glitch/wave*). | **Di AI Studio:** Copy kode komponen React/TSX yang diinginkan → *paste* ke AI Studio agar dibungkus ke `src/plugins/MotionOverlays.tsx`. |
| [**Vedit**](https://github.com/onetwothird/Vedit) | Logika *smart cut* akurat per kata, aturan **Jump-Cut Masking** (zoom 1.0x ↔ 1.12x), dan preset *Fact Reels*. | **Di AI Studio:** Ambil logika/parameternya untuk `src/engine/autoRules.ts`. **Di VS Code:** Bisa *clone* modul Python/FFmpeg-nya untuk render lokal. |
| [**AutoBroll**](https://github.com/andriidrok1/autobroll) | Kerangka arsitektur *timeline* ala CapCut, *auto-arrange*, *auto B-roll* (Pexels/lokal), dan **MCP server**. | **Di VS Code Lokal:** Cocok dijadikan referensi/backend lokal jika nanti ingin upgrade ke WhisperX + Remotion + MCP server. |
| [**Vanta**](https://github.com/itsjwill/vanta) | Inspirasi katalog 100+ transisi & editor *drag-and-drop* berbasis Remotion. | **Di AI Studio / VS Code:** Comot definisi CSS/keyframe transisi untuk memperkaya `TransitionType`. |

### Paket NPM Open-Source yang Langsung Bisa Dipakai AI Studio

Cantumkan paket-paket ringan ini di prompt agar Google AI Studio langsung menggunakannya tanpa menulis semuanya dari nol:

* `zustand` — State management ringan untuk `project.json` + Undo/Redo.
* `lucide-react` — Ikon editor modern (play, split, scissors, layers, download).
* `wavesurfer.js` *(opsional)* — Menampilkan bentuk gelombang audio (*waveform*) interaktif di timeline.
* `@google/genai` — SDK resmi Gemini untuk Chat AI (*Function Calling*) & *Auto-Transcribe*.

### Template Prompt "Comot & Adaptasi" (Saat Menambah Preset/Plugin dari GitHub di AI Studio)

Setiap kali lo nemu file CSS preset font keren (misal dari **Tscaps**) atau komponen animasi keren (misal dari **FloomHQ OpenCut**), cukup *copy-paste* kodenya ke chat Google AI Studio pakai template ini:

```text
Adaptasi kode open-source di bawah ini ke dalam proyek SpeedCut AI kita:
- Jika ini adalah style caption, masukkan sebagai preset baru di `src/presets/captions.ts` dan daftarkan di tipe `CaptionPresetId` serta dropdown Caption Editor.
- Jika ini adalah komponen animasi/motion, masukkan ke `src/plugins/MotionOverlays.tsx`, daftarkan di `MotionComponentType`, dan pastikan bisa dipanggil dari Inspector maupun Chat AI (`add_motion_overlay`).
- Hapus dependensi khusus Remotion/server (seperti `useCurrentFrame`) dan ganti dengan prop `currentTimeSec` dan `startSec` dari `VideoStage.tsx` agar 100% jalan ringan di browser.

Kode referensi:
[PASTE KODE DARI GITHUB DI SINI]
```

## 7. Panduan Eksekusi 4 Fase di Google AI Studio (Siap Copy-Paste)

**Cara pakai:** Masuk ke **Google AI Studio → Build**, lalu jalankan prompt di bawah ini **satu per satu secara berurutan**. Pastikan hasil tiap fase berjalan tanpa error sebelum lanjut ke fase berikutnya.

### Prompt Fase 1 — Fondasi, `project.json`, Player, Timeline & 1-Klik Auto-Cut Hening

```text
Bangun aplikasi web video editor ringan bernama "SpeedCut AI" menggunakan React, TypeScript, Tailwind CSS, Zustand, dan Lucide Icons dengan tema dark-mode modern yang bersih dan responsif.

Aturan arsitektur wajib:
1. Buat kontrak data "Single Source of Truth" di `src/types/project.ts` dengan interface `EditorProject` yang mencakup: `aspectRatio` ('9:16' | '16:9' | '1:1' | '4:5'), `fps` (30), `assets`, `mainTrack` (clips dengan `sourceStartSec`, `sourceEndSec`, `timelineStartSec`, `timelineEndSec`, `scale`, `transitionIn`), `brollTrack`, `captions` (preset, accentColor, fontSizePx, yPositionPercent, segments + words), `motionTrack`, `sfxTrack`, dan `silenceConfig`.
2. Buat Zustand store di `src/store/useEditorStore.ts` lengkap dengan riwayat Undo/Redo, playhead `currentTimeSec`, `isPlaying`, `selectedItem`, serta aksi untuk import video/B-roll, split clip, trim, geser posisi di timeline, dan delete.
3. Buat mesin deteksi hening nyata (BUKAN dummy) di `src/engine/silenceDetector.ts` menggunakan Web Audio API (`AudioContext.decodeAudioData`) yang menghitung RMS desibel per 20ms, mendeteksi jeda hening di bawah `thresholdDb` (default -35 dB) melebihi `minSilenceSec` (default 0.45s), lalu memotong `mainTrack` otomatis dengan padding 0.08s.
4. Bangun layout 3 area:
   - TopBar: tombol Upload Video Utama, Upload B-Roll, pemilih Rasio Aspek (9:16 / 16:9), tombol 1-Klik "Auto-Cut Hening" + slider threshold dB, serta Undo/Redo.
   - Tengah: VideoStage player yang benar-benar memutar urutan `mainTrack` sesuai potongan (melompati bagian yang sudah dibuang) dan menampilkan overlay B-Roll jika ada di waktu aktif.
   - Bawah: Timeline 4-track interaktif (Main Video, B-Roll, Motion/Captions, SFX) dengan playhead scrubbing, drag untuk menggeser klip, klik untuk memilih item, tombol Split & Delete.
   - Kanan: Inspector Panel sederhana untuk mengedit timing & scale item yang dipilih.

Pastikan semua tombol berfungsi nyata dengan file video lokal yang diunggah pengguna.
```

### Prompt Fase 2 — Speed-Edit: 5 Preset Font Animasi, Jump-Cut Zoom, Motion Plugin & Auto-SFX

```text
Tambahkan fitur Speed-Edit 1-klik lokal (tanpa memerlukan API AI) ke SpeedCut AI dengan tetap menggunakan `EditorProject` Zustand store yang sudah ada:

1. Preset Font & Animasi Caption (`src/presets/captions.ts` & render di `VideoStage.tsx`):
   - Buat 5 preset CSS animasi: `viral-pop` (bold uppercase, stroke hitam, kata aktif pop-scale + warna aksen), `magazine-serif`, `minimal-clean`, `neon-glow`, dan `box-highlight`.
   - Tambahkan panel Caption Editor untuk memilih preset, warna aksen, ukuran font, posisi Y, serta tombol "Tambah / Edit Segmen Caption" manual (dan impor file `.srt` jika pengguna sudah punya subtitle).
2. Auto Jump-Cut Zoom (`src/engine/autoRules.ts`):
   - Tambahkan tombol 1-klik "Auto Jump-Cut Zoom" yang otomatis memberi `scale` selang-seling `1.0` dan `1.12` pada klip berurutan di `mainTrack`, dan terapkan secara visual mulus di `VideoStage`.
3. Plugin Komponen Motion Graphics (`src/plugins/MotionOverlays.tsx`):
   - Buat 4 komponen overlay animasi yang bisa ditambahkan ke `motionTrack` dan digeser di timeline: `NotificationBanner` (gaya pop-up chat), `TypingText`, `KeywordCallout`, dan `LowerThird`.
   - Sediakan form cepat di Inspector untuk mengedit teks, warna aksen, posisi, dan durasi tiap overlay.
4. Auto-SFX Engine (`src/engine/sfxSynth.ts`):
   - Buat synthesizer Web Audio lokal yang menghasilkan suara nyata untuk `whoosh`, `pop`, `click`, dan `riser` (plus opsi upload file audio SFX sendiri).
   - Buat tombol 1-klik "Auto-SFX & Transisi" yang otomatis menaruh `whoosh` 0.15s sebelum setiap B-roll/transisi dan `pop` tepat saat `MotionOverlay` muncul di `sfxTrack`, lalu memutar suaranya secara sinkron saat video di-play.
```

### Prompt Fase 3 — Sidebar Chat AI & Transkrip Otomatis (Gemini Function Calling)

```text
Tambahkan panel "Chat AI Editor" yang bisa di-toggle (opsional) di sisi kanan menggunakan `@google/genai` SDK yang tersedia di Google AI Studio:

1. Buat `src/ai/geminiController.ts` dengan Gemini Function Calling yang dapat langsung membaca ringkasan `EditorProject` saat ini dan mengeksekusi tools berikut pada Zustand store:
   - `apply_caption_preset(preset, accentColor)`
   - `apply_jump_cut_zoom(enabled, zoomScale)`
   - `add_broll_slot(startSec, endSec, keyword)`
   - `add_motion_overlay(type, startSec, endSec, title, subtitle)`
   - `auto_generate_sfx()`
   - `update_item_timing(track, itemId, startSec, endSec)`
   - `delete_item(track, itemId)`
2. Tambahkan tombol "Auto-Transcribe (AI)" di panel Caption yang mengirim audio/video pendek pengguna ke Gemini untuk menghasilkan JSON segmen caption dengan `startSec`, `endSec`, dan `words` (perkiraan timestamp per kata), lalu langsung mengisi `captions.segments` di store.
3. Buat komponen `src/components/ChatSidebar.tsx` dengan quick-action chips (contoh: "Pasang gaya Viral + Jump-Cut + Auto-SFX", "Tambahkan pop-up notif di detik ke-3", "Sarankan 3 slot B-roll dari transkrip").
4. Pastikan setiap aksi yang dieksekusi AI langsung memperbarui Timeline dan VideoStage secara real-time, tercatat di riwayat Undo/Redo, dan tetap bisa digeser manual oleh pengguna jika ada yang meleset.
```

### Prompt Fase 4 — Multi-NLE Exporter (Premiere Pro, After Effects, CapCut, SRT & Quick WebM)

```text
Tambahkan modal & modul Multi-NLE Export di `src/exporters/` yang dapat diakses dari tombol "Export" di TopBar. Semua exporter membaca langsung dari `EditorProject` store:

1. Premiere Pro / DaVinci Resolve (`src/exporters/premiereXml.ts`):
   - Generate file FCP7 XML (`.xml`) valid (`<xmeml version="4">`) yang memuat sequence dengan fps proyek, seluruh potongan `mainTrack` di Video Track 1, `brollTrack` di Video Track 2, dan `sfxTrack` di Audio Track, lengkap dengan `<start>`, `<end>`, `<in>`, dan `<out>` dalam satuan frame.
2. After Effects (`src/exporters/afterEffectsJsx.ts`):
   - Generate file ExtendScript (`.jsx`) yang saat dijalankan via `File -> Scripts -> Run Script File` di After Effects akan otomatis membuat Composition sesuai rasio aspek & durasi proyek, membuat layer potongan video & B-roll (dengan placeholder/import helper berdasarkan nama file), menerapkan keyframe `Scale` untuk jump-cut zoom, dan membuat native Text Layer untuk semua segmen caption.
3. CapCut Desktop (`src/exporters/capcutDraft.ts`):
   - Generate file `draft_content.json` valid berisi `tracks` (video, audio, text), `materials`, dan `target_timerange` dalam satuan mikrodetik (`detik * 1000000`), disertai panduan singkat di UI cara menaruhnya di folder `CapCut Drafts`.
4. Subtitle & Project Backup (`src/exporters/srtExporter.ts`):
   - Export `.srt` standar dari `captions.segments` dan export/import `project.json` agar proyek bisa disimpan dan dibuka kembali.
5. Quick Preview Render (`src/exporters/webmRecorder.ts`):
   - Sediakan opsi render cepat `.webm` langsung di browser untuk klip pendek (< 60 detik) menggunakan Canvas + `MediaRecorder` yang menggambar video beserta overlay caption dan motion.
```

## 8. Checklist Verifikasi Cepat Setelah Build

* [ ] Unggah 1 video *talking-head* 30–60 detik → klik **Auto-Cut Hening** → pastikan bagian diam terpotong dan *playback* melompati jeda dengan mulus.

* [ ] Klik **Auto Jump-Cut Zoom** & pilih preset **Viral Pop** → pastikan skala video berubah selang-seling dan teks animasi tampil sinkron.

* [ ] Klik **Auto-SFX & Transisi** → pastikan suara `whoosh` dan `pop` terdengar pas saat B-roll atau *NotificationBanner* muncul.

* [ ] Uji **Chat AI** dengan perintah: *"Ubah preset caption ke neon-glow warna hijau dan tambahkan KeywordCallout di detik ke-5"* → pastikan timeline langsung berubah dan bisa di-Undo.

* [ ] Uji tombol **Export** → pastikan file `.xml`, `.jsx`, `draft_content.json`, dan `.srt` berhasil terunduh dengan isi terstruktur (bukan file kosong).