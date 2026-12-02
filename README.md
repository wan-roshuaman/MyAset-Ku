# MyAset-Ku

**Sistem Pengurusan Aset, Pembelian, Penggunaan dan Penyelenggaraan Keluarga**

MyAset-Ku dibina menggunakan React, TypeScript, Tailwind CSS, Recharts, dan infrastruktur Firebase (Authentication, Cloud Firestore, Cloud Functions, Firebase Storage, dan App Check), serta dihoskan sebagai aplikasi statik di GitHub Pages melalui GitHub Actions.

---

## Struktur Projek

- `src/lib/firebase.ts` — Inisialisasi Firebase SDK, App Check, ujian sambungan Firestore dan pengendali ralat berstruktur.
- `src/contexts/AuthContext.tsx` — Pengurusan sesi pengesahan (Custom Token melalui ID Pengguna + Kata Laluan, serta Log Masuk Google).
- `src/services/firestoreService.ts` — Pertanyaan masa nyata (`onSnapshot`), transaksi atomik (`writeBatch`) dan pemanggil Cloud Functions.
- `src/pages/` — Modul Dashboard, Kategori dan Subkategori, Pengurusan Pengguna, Tetapan Keluarga, Log Masuk dan Persediaan Keluarga.
- `functions/src/index.ts` — Cloud Functions untuk pengesahan `bcrypt`, penjanaan Firebase Custom Token, had kadar percubaan log masuk dan kawalan pentadbir.
- `firestore.rules` & `storage.rules` — Peraturan keselamatan berasingan mengikut keluarga (`familyId`) dan peranan (`SUPER_ADMIN`, `FAMILY_ADMIN`, `FAMILY_MEMBER`).
- `.github/workflows/deploy.yml` — Aliran kerja GitHub Actions untuk pembinaan dan penerbitan ke GitHub Pages.

---

## 1. Penyambungan dan Konfigurasi Firebase

1. **Projek & Pelan Firebase**:
   - Pastikan projek Firebase mempunyai **Authentication**, **Cloud Firestore**, **Firebase Storage**, dan **Cloud Functions** diaktifkan.
   - Nota: **Cloud Functions** (untuk log masuk ID Pengguna + Kata Laluan menggunakan `bcrypt` dan `createCustomToken`) memerlukan pelan **Blaze (Pay-as-you-go)** pada Firebase Console.

2. **Aktifkan Kaedah Pengesahan**:
   - Buka **Firebase Console > Authentication > Sign-in method**.
   - Aktifkan **Google** (untuk log masuk akaun Google / pratinjau).
   - Pengesahan tersuai (`signInWithCustomToken`) berfungsi secara automatik selepas Cloud Functions (`loginWithUserId`, `bootstrapSuperAdmin`) diterbitkan.

3. **Terbitkan Peraturan & Indeks Keselamatan**:
   ```bash
   npm install -g firebase-tools
   firebase login
   firebase use <PROJECT_ID_ANDA>
   firebase deploy --only firestore:rules,firestore:indexes,storage
   ```

4. **Terbitkan Cloud Functions**:
   ```bash
   cd functions
   npm install
   npm run build
   cd ..
   firebase deploy --only functions
   ```
   Jika pangkalan data Firestore anda bukan `(default)`, tetapkan pemboleh ubah persekitaran `FIRESTORE_DATABASE_ID` pada tetapan Cloud Functions anda.

5. **Firebase App Check (Disyorkan untuk Produksi)**:
   - Daftar aplikasi web di **Firebase Console > App Check** menggunakan reCAPTCHA v3.
   - Masukkan kunci tapak ke dalam `VITE_FIREBASE_APP_CHECK_SITE_KEY`.

---

## 2. Penerbitan ke GitHub Pages (GitHub Actions)

GitHub Pages hanya menghoskan bahagian hadapan (*static frontend*); Firebase kekal sebagai pelayan backend.

1. **Tetapkan Pemboleh Ubah Repositori GitHub**:
   Buka **GitHub Repository > Settings > Secrets and variables > Actions > Variables** dan tambah pemboleh ubah awam berikut (tiada kunci rahsia pelayan perlu diletakkan di sini):
   - `VITE_FIREBASE_API_KEY`
   - `VITE_FIREBASE_AUTH_DOMAIN`
   - `VITE_FIREBASE_PROJECT_ID`
   - `VITE_FIREBASE_STORAGE_BUCKET`
   - `VITE_FIREBASE_MESSAGING_SENDER_ID`
   - `VITE_FIREBASE_APP_ID`
   - `VITE_FIREBASE_FIRESTORE_DATABASE_ID` (isi `(default)` atau ID pangkalan data Firestore anda)
   - `VITE_FIREBASE_APP_CHECK_SITE_KEY` (pilihan)
   - `VITE_FUNCTIONS_REGION` (cth: `asia-southeast1`)

2. **Aktifkan GitHub Pages**:
   - Buka **Settings > Pages**.
   - Pada bahagian **Build and deployment > Source**, pilih **GitHub Actions**.

3. **Tambahkan Domain GitHub Pages ke Firebase**:
   - Di **Firebase Console > Authentication > Settings > Authorized domains**, tambahkan domain `<nama-pengguna>.github.io`.

4. **Tolak Kod ke Cawangan `main`**:
   Aliran kerja `.github/workflows/deploy.yml` akan membina aplikasi Vite dengan `VITE_BASE_PATH="/<nama-repositori>/"` dan `HashRouter`, lalu menerbitkannya ke GitHub Pages secara automatik.

---

## Pembangunan Tempatan

```bash
npm install
npm run lint
npm run dev
```
