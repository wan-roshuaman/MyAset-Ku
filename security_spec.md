# Spesifikasi Keselamatan Firestore (MyAset-Ku)

## 1. Invarian Data
1. **Pengasingan Keluarga Ketat**: Tiada rekod dalam `families`, `categories`, `assets`, `purchases`, `maintenance`, `usageLogs`, `reminders`, `attachments`, `auditLogs`, `systemSettings`, `paymentCategories`, atau `paymentRecords` boleh dibaca atau ditulis oleh pengguna yang bukan ahli aktif keluarga (`familyId`) tersebut.
2. **Integriti Peranan (Anti-Eskalasi)**: Pengguna tidak boleh menaik taraf peranan (`role`) mereka sendiri atau mencipta profil `SUPER_ADMIN` / `FAMILY_ADMIN` untuk keluarga milik orang lain.
3. **Pengasingan Rahsia & PII**: Koleksi `userCredentials` dan `loginAttempts` dikunci sepenuhnya daripada capaian klien (`allow read, write: if false`) dan hanya boleh diakses melalui Cloud Functions (Admin SDK).
4. **Ketidakbolehubahan Rekod Asal**: Medan `familyId`, `createdAt`, `createdBy`, dan `uid` tidak boleh diubah selepas dicipta.
5. **Integriti Cap Masa Pelayan**: Semua cap masa `createdAt` dan `updatedAt` mesti bersamaan dengan `request.time`.
6. **Ketidakbolehubahan Jejak Audit**: Dokumen `auditLogs` tidak boleh dikemas kini atau dipadam oleh klien.

## 2. "Dirty Dozen" Payloads (Ujian Penolakan Wajib)
1. **Cross-Family Read**: Ahli keluarga A cuba membaca aset milik keluarga B (`familyId != user.familyId`).
2. **Cross-Family Write**: Ahli keluarga A cuba mencipta kategori dengan `familyId` milik keluarga B.
3. **Self Role Escalation (Create)**: Pengguna biasa cuba mencipta dokumen `users/{uid}` dengan `role: "SUPER_ADMIN"` ke dalam keluarga sedia ada.
4. **Self Role Escalation (Update)**: `FAMILY_MEMBER` cuba mengemas kini `role` dirinya kepada `"FAMILY_ADMIN"`.
5. **Shadow / Ghost Field Injection**: Pengguna menghantar medan tambahan `isSuperAdmin: true` atau `passwordHash: "abc"` ke dalam `users/{uid}` atau `assets/{assetId}`.
6. **Unverified Email Spoofing**: Pengguna dengan `email_verified: false` cuba menulis atau membaca dokumen pentadbir.
7. **ID Poisoning**: Penyerang menghantar ID dokumen melebihi 128 aksara atau aksara khas (`../admin`) semasa mencipta dokumen.
8. **Payload Bloat (Denial of Wallet)**: Penyerang menghantar rentetan 50KB dalam medan `name` atau tatasusunan > 30 item dalam `subcategories`.
9. **Client Timestamp Forgery**: Penyerang menghantar `createdAt` palsu pada tahun 2099 dan bukannya `serverTimestamp()` (`request.time`).
10. **Immutable Field Mutation**: Pengguna cuba menukar `familyId` atau `createdBy` semasa operasi `update`.
11. **Member Privilege Abuse on Categories/Settings**: `FAMILY_MEMBER` cuba memadam atau mengarkibkan kategori atau mengubah `systemSettings`.
12. **Client-Side Credential Leak / Tamper**: Klien cuba membaca atau menulis koleksi `userCredentials` atau mengubahsuai `auditLogs`.
