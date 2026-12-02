# MyAset-Ku

**Sistem Pengurusan Aset, Pembelian, Penggunaan dan Penyelenggaraan Keluarga**

MyAset-Ku dibina menggunakan React, TypeScript, Tailwind CSS, Recharts, SheetJS (`xlsx`) dan infrastruktur Firebase (Authentication, Cloud Firestore, Cloud Functions, Firebase Storage dan App Check), serta direka untuk dihoskan sebagai aplikasi statik di GitHub Pages melalui GitHub Actions.

---

## Modul Utama (Fasa 1 – Fasa 5)

1. **Pengesahan & Peranan Pengguna (`SUPER_ADMIN`, `FAMILY_ADMIN`, `FAMILY_MEMBER`)**:
   - Log masuk tersuai menggunakan **ID Pengguna + Kata Laluan** (`bcrypt` + Firebase Custom Token melalui Cloud Functions) serta Log Masuk Google.
   - Had kadar percubaan log masuk pada pelayan (`loginAttempts`, sekatan 15 minit selepas 5 percubaan gagal) dan pengasingan data keluarga (`familyId`).
2. **Pengurusan Aset & Kategori**:
   - Pengurusan kategori dan subkategori dinamik beserta kategori lalai Malaysia.
   - Daftar/kemaskini/arkib aset, muat naik foto ke Firebase Storage, carian, penapisan, susunan, halaman dan paparan terperinci sejarah aset.
3. **Pembelian, Penyelenggaraan & Penggunaan LPG**:
   - Rekod pembelian dalam RM, muat naik resit gambar/PDF dan laporan bulanan/tahunan.
   - Sejarah servis peralatan elektrik, kereta dan motosikal termasuk alat ganti, bacaan odometer dan jadual servis seterusnya.
   - Rekod penggunaan dengan unit boleh dikonfigurasi serta penjejakan pertukaran tong gas LPG (tempoh hari, kekerapan dan kos bulanan).
4. **Peringatan, Papan Pemuka & Laporan Excel**:
   - Peringatan tertunggak, hari ini dan akan datang bersama pengesanan automatik jadual servis dan tamat tempoh waranti.
   - Papan pemuka masa nyata (7 kad KPI, 6 graf Recharts, penapis julat tarikh).
   - Laporan interaktif sedia cetak dan eksport fail Excel (`.xlsx`) berbilang helaian.
5. **Panel Pentadbir, Log Audit & Keselamatan**:
   - Paparan Log Audit Sistem untuk `SUPER_ADMIN` dengan penapisan dan eksport Excel.
   - Peraturan keselamatan Firestore (`firestore.rules`), Storage (`storage.rules`), ujian emulator (`firestore.rules.test.ts`), Firebase App Check (reCAPTCHA v3) dan pemecahan kod (*code splitting*) Vite.

---

## 1. Konfigurasi Firebase

1. **Projek & Pelan Firebase**:
   - Aktifkan **Authentication**, **Cloud Firestore**, **Firebase Storage**, dan **Cloud Functions** pada Firebase Console.
   - Nota: **Cloud Functions** memerlukan pelan **Blaze (Pay-as-you-go)**.

2. **Kaedah Log Masuk**:
   - Buka **Firebase Console > Authentication > Sign-in method** dan aktifkan **Google**.
   - Pengesahan tersuai (`signInWithCustomToken`) dikendalikan oleh Cloud Functions (`loginWithUserId`, `bootstrapSuperAdmin`, `adminCreateUser`, `adminResetPassword`, `adminUpdateUserStatus`).

3. **Terbitkan Peraturan & Indeks Keselamatan**:
   ```bash
   npm install -g firebase-tools
   firebase login
   firebase use <PROJECT_ID_ANDA>
   firebase deploy --only firestore:rules,firestore:indexes,storage
   ```

4. **Terbitkan Cloud Functions & Pemboleh Ubah Pelayan**:
   ```bash
   cd functions
   npm install
   npm run build
   cd ..
   firebase deploy --only functions
   ```
   Tetapkan pemboleh ubah persekitaran Cloud Functions (jika berkaitan):
   - `FIRESTORE_DATABASE_ID`: `(default)` atau ID pangkalan data Firestore anda (cth: `ai-studio-6b8cf68c-387c-46b3-aed0-fdbb7aa5aaaf`).
   - `FUNCTIONS_REGION`: Wilayah Cloud Functions (lalai: `asia-southeast1`).
   - `ENFORCE_APP_CHECK`: Tetapkan `true` apabila App Check reCAPTCHA v3 telah diaktifkan pada klien dan Firebase Console.

5. **Firebase App Check (reCAPTCHA v3)**:
   - Buka **Firebase Console > App Check**, daftarkan aplikasi web dengan reCAPTCHA v3 dan salin *Site Key* ke `VITE_FIREBASE_APP_CHECK_SITE_KEY`.
   - Untuk ujian tempatan sahaja, tetapkan `VITE_APP_CHECK_DEBUG_TOKEN=true`.

---

## 2. Ujian Keselamatan Emulator Firestore

Fail `firestore.rules.test.ts` mengandungi 12 senario ujian keselamatan (*Dirty Dozen*) dan ujian akses sah menggunakan `@firebase/rules-unit-testing`.

Prasyarat tempatan: **Java (JRE 11+)** dan **Firebase CLI**.

```bash
npm run lint:rules
npm run test:rules
```

---

## 3. Penerbitan ke GitHub Pages (GitHub Actions)

GitHub Pages menghoskan aplikasi statik (`dist/`) sahaja sementara Firebase bertindak sebagai backend.

1. **Tetapkan Pemboleh Ubah Repositori GitHub**:
   Buka **GitHub Repository > Settings > Secrets and variables > Actions > Variables** (atau **Secrets**) dan tambahkan:
   - `VITE_BASE_PATH` (cth: `/myaset-ku/` — jika tidak diisi, aliran kerja akan menggunakan laluan asas GitHub Pages secara automatik)
   - `VITE_FIREBASE_API_KEY`
   - `VITE_FIREBASE_AUTH_DOMAIN`
   - `VITE_FIREBASE_PROJECT_ID`
   - `VITE_FIREBASE_STORAGE_BUCKET`
   - `VITE_FIREBASE_MESSAGING_SENDER_ID`
   - `VITE_FIREBASE_APP_ID`
   - `VITE_FIREBASE_FIRESTORE_DATABASE_ID`
   - `VITE_FIREBASE_APP_CHECK_SITE_KEY` (pilihan)
   - `VITE_FUNCTIONS_REGION` (cth: `asia-southeast1`)

2. **Aktifkan GitHub Pages**:
   - Buka **Settings > Pages** > **Build and deployment > Source** > pilih **GitHub Actions**.

3. **Daftarkan Domain Sah di Firebase**:
   - Di **Firebase Console > Authentication > Settings > Authorized domains**, tambahkan `<nama-pengguna>.github.io`.

4. **Tolak ke Cawangan `main`**:
   - Aliran kerja `.github/workflows/deploy.yml` akan menjalankan pemasangan pakej (`--legacy-peer-deps`), `npm run lint`, `npm run lint:rules`, `npm run build` dan menerbitkan ke GitHub Pages.

---

## Pembangunan Tempatan

```bash
npm install --legacy-peer-deps
npm run lint
npm run lint:rules
npm run build
npm run dev
```
