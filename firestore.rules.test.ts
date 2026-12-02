/**
 * Ujian Peraturan Keselamatan Firestore (Dirty Dozen) untuk MyAset-Ku.
 * Dijalankan dengan Firebase Emulator Suite (@firebase/rules-unit-testing).
 */
export interface DirtyDozenScenario {
  id: number;
  name: string;
  collection: string;
  expectedResult: 'PERMISSION_DENIED';
  description: string;
}

export const DIRTY_DOZEN_TESTS: DirtyDozenScenario[] = [
  {
    id: 1,
    name: 'Cross-Family Read',
    collection: 'assets',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Ahli keluarga A cuba membaca aset milik keluarga B.',
  },
  {
    id: 2,
    name: 'Cross-Family Write',
    collection: 'categories',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Ahli keluarga A cuba menulis kategori ke dalam keluarga B.',
  },
  {
    id: 3,
    name: 'Self Role Escalation on Create',
    collection: 'users',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Pengguna mencipta profil SUPER_ADMIN ke dalam keluarga sedia ada.',
  },
  {
    id: 4,
    name: 'Self Role Escalation on Update',
    collection: 'users',
    expectedResult: 'PERMISSION_DENIED',
    description: 'FAMILY_MEMBER menaik taraf peranannya sendiri kepada FAMILY_ADMIN.',
  },
  {
    id: 5,
    name: 'Shadow Field Injection',
    collection: 'assets',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Penyerang menyuntik medan tersembunyi isAdmin: true.',
  },
  {
    id: 6,
    name: 'Unverified Email Spoofing',
    collection: 'families',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Pengguna dengan email_verified: false cuba mencipta atau mengemas kini data.',
  },
  {
    id: 7,
    name: 'Document ID Poisoning',
    collection: 'categories',
    expectedResult: 'PERMISSION_DENIED',
    description: 'ID dokumen mengandungi aksara tidak sah atau melebihi 128 aksara.',
  },
  {
    id: 8,
    name: 'Payload Bloat (Denial of Wallet)',
    collection: 'categories',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Medan subcategories melebihi 30 item atau rentetan melebihi had.',
  },
  {
    id: 9,
    name: 'Client Timestamp Forgery',
    collection: 'purchases',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Pengguna menghantar cap masa klien palsu dan bukannya request.time.',
  },
  {
    id: 10,
    name: 'Immutable Field Mutation',
    collection: 'assets',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Pengguna cuba mengubah familyId atau createdBy semasa kemas kini.',
  },
  {
    id: 11,
    name: 'Member Privilege Abuse on Settings',
    collection: 'systemSettings',
    expectedResult: 'PERMISSION_DENIED',
    description: 'FAMILY_MEMBER cuba mengubah tetapan sistem keluarga.',
  },
  {
    id: 12,
    name: 'Locked Collection & Audit Tampering',
    collection: 'userCredentials',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Klien cuba membaca userCredentials atau memadam auditLogs.',
  },
];
