/**
 * Ujian Peraturan Keselamatan Firestore (Dirty Dozen + Ujian Positif) untuk MyAset-Ku.
 * Jalankan bersama Firebase Firestore Emulator:
 *   firebase emulators:exec --only firestore "npx tsx firestore.rules.test.ts"
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';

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

async function seedBaseData(testEnv: RulesTestEnvironment) {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const now = new Date();

    await setDoc(doc(db, 'families', 'famA'), {
      name: 'Keluarga A',
      code: 'KEL_A',
      ownerUid: 'adminA',
      memberUids: ['adminA', 'memberA'],
      currency: 'MYR',
      status: 'AKTIF',
      createdAt: now,
      updatedAt: now,
      createdBy: 'adminA',
    });

    await setDoc(doc(db, 'families', 'famB'), {
      name: 'Keluarga B',
      code: 'KEL_B',
      ownerUid: 'adminB',
      memberUids: ['adminB'],
      currency: 'MYR',
      status: 'AKTIF',
      createdAt: now,
      updatedAt: now,
      createdBy: 'adminB',
    });

    await setDoc(doc(db, 'users', 'adminA'), {
      uid: 'adminA',
      userId: 'admin_a',
      displayName: 'Admin A',
      familyId: 'famA',
      familyOwnerUid: 'adminA',
      familyAdminUids: ['adminA'],
      role: 'SUPER_ADMIN',
      status: 'AKTIF',
      createdAt: now,
      updatedAt: now,
      createdBy: 'adminA',
    });

    await setDoc(doc(db, 'users', 'memberA'), {
      uid: 'memberA',
      userId: 'ahli_a',
      displayName: 'Ahli A',
      familyId: 'famA',
      familyOwnerUid: 'adminA',
      familyAdminUids: ['adminA'],
      role: 'FAMILY_MEMBER',
      status: 'AKTIF',
      createdAt: now,
      updatedAt: now,
      createdBy: 'adminA',
    });

    await setDoc(doc(db, 'users', 'adminB'), {
      uid: 'adminB',
      userId: 'admin_b',
      displayName: 'Admin B',
      familyId: 'famB',
      familyOwnerUid: 'adminB',
      familyAdminUids: ['adminB'],
      role: 'SUPER_ADMIN',
      status: 'AKTIF',
      createdAt: now,
      updatedAt: now,
      createdBy: 'adminB',
    });

    await setDoc(doc(db, 'categories', 'catA'), {
      familyId: 'famA',
      memberUids: ['adminA', 'memberA'],
      name: 'Kenderaan',
      code: 'KENDERAAN',
      subcategories: ['Kereta'],
      isArchived: false,
      sortOrder: 1,
      createdAt: now,
      updatedAt: now,
      createdBy: 'adminA',
    });

    await setDoc(doc(db, 'assets', 'astA'), {
      familyId: 'famA',
      memberUids: ['adminA', 'memberA'],
      assetCode: 'AST-2026-001',
      name: 'Myvi Keluarga A',
      categoryId: 'catA',
      purchasePrice: 45000,
      status: 'Aktif',
      photoUrls: [],
      createdAt: now,
      updatedAt: now,
      createdBy: 'adminA',
    });

    await setDoc(doc(db, 'assets', 'astB'), {
      familyId: 'famB',
      memberUids: ['adminB'],
      assetCode: 'AST-2026-999',
      name: 'Aset Keluarga B',
      categoryId: 'catB',
      purchasePrice: 1200,
      status: 'Aktif',
      photoUrls: [],
      createdAt: now,
      updatedAt: now,
      createdBy: 'adminB',
    });

    await setDoc(doc(db, 'systemSettings', 'famA'), {
      familyId: 'famA',
      memberUids: ['adminA', 'memberA'],
      warrantyAlertDays: 30,
      serviceAlertDays: 14,
      enableAuditTrail: true,
      defaultDateFormat: 'DD/MM/YYYY',
      createdAt: now,
      updatedAt: now,
      createdBy: 'adminA',
    });

    await setDoc(doc(db, 'userCredentials', 'adminA'), {
      uid: 'adminA',
      userId: 'admin_a',
      passwordHash: '$2a$12$examplehash',
    });

    await setDoc(doc(db, 'auditLogs', 'logA'), {
      familyId: 'famA',
      superAdminUids: ['adminA'],
      actorUid: 'adminA',
      action: 'UJIAN',
      createdAt: now,
      updatedAt: now,
      createdBy: 'adminA',
    });
  });
}

export async function runFirestoreSecuritySuite() {
  const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  const testEnv = await initializeTestEnvironment({
    projectId: 'myaset-ku-test',
    firestore: { rules },
  });

  try {
    await seedBaseData(testEnv);

    const adminADb = testEnv.authenticatedContext('adminA', {
      firebase: { sign_in_provider: 'custom' },
    }).firestore();

    const memberADb = testEnv.authenticatedContext('memberA', {
      firebase: { sign_in_provider: 'custom' },
    }).firestore();

    const memberAPasswordDb = testEnv.authenticatedContext('memberA', {
      email: 'ahli_a@myasetku.local',
      email_verified: false,
      firebase: { sign_in_provider: 'password' },
    }).firestore();

    const unverifiedDb = testEnv.authenticatedContext('outsider', {
      email: 'outsider@example.com',
      email_verified: false,
      firebase: { sign_in_provider: 'password' },
    }).firestore();

    // 1. Cross-family read
    await assertFails(getDoc(doc(memberADb, 'assets', 'astB')));

    // 2. Cross-family write
    await assertFails(
      setDoc(doc(adminADb, 'categories', 'catCross'), {
        familyId: 'famB',
        memberUids: ['adminA'],
        name: 'Pencerobohan',
        code: 'CEROBOH',
        subcategories: [],
        isArchived: false,
        sortOrder: 99,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: 'adminA',
      })
    );

    // 3. Self role escalation on create
    await assertFails(
      setDoc(doc(unverifiedDb, 'users', 'outsider'), {
        uid: 'outsider',
        userId: 'outsider',
        displayName: 'Outsider',
        familyId: 'famA',
        familyOwnerUid: 'adminA',
        familyAdminUids: ['adminA'],
        role: 'SUPER_ADMIN',
        status: 'AKTIF',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: 'outsider',
      })
    );

    // 4. Self role escalation on update
    await assertFails(
      updateDoc(doc(memberADb, 'users', 'memberA'), {
        role: 'FAMILY_ADMIN',
        updatedAt: serverTimestamp(),
      })
    );

    // 5. Shadow field injection
    await assertFails(
      setDoc(doc(memberADb, 'assets', 'astShadow'), {
        familyId: 'famA',
        memberUids: ['adminA', 'memberA'],
        assetCode: 'AST-2026-002',
        name: 'TV Ruang Tamu',
        categoryId: 'catA',
        purchasePrice: 2000,
        status: 'Aktif',
        photoUrls: [],
        isAdmin: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: 'memberA',
      })
    );

    // 6. Unverified email spoofing
    await assertFails(getDoc(doc(unverifiedDb, 'families', 'famA')));

    // 7. Document ID poisoning
    await assertFails(
      setDoc(doc(adminADb, 'categories', 'bad id with spaces!'), {
        familyId: 'famA',
        memberUids: ['adminA', 'memberA'],
        name: 'Ujian',
        code: 'UJIAN',
        subcategories: [],
        isArchived: false,
        sortOrder: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: 'adminA',
      })
    );

    // 8. Payload bloat (>30 subcategories)
    await assertFails(
      setDoc(doc(adminADb, 'categories', 'catBloat'), {
        familyId: 'famA',
        memberUids: ['adminA', 'memberA'],
        name: 'Bloat',
        code: 'BLOAT',
        subcategories: Array.from({ length: 35 }, (_, i) => `Sub ${i}`),
        isArchived: false,
        sortOrder: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: 'adminA',
      })
    );

    // 9. Client timestamp forgery
    await assertFails(
      setDoc(doc(memberADb, 'purchases', 'purForge'), {
        familyId: 'famA',
        memberUids: ['adminA', 'memberA'],
        purchaseCode: 'BLI-2026-001',
        itemName: 'Kipas',
        purchaseDate: '2026-12-01',
        quantity: 1,
        unitPrice: 120,
        totalPrice: 120,
        createdAt: new Date('2020-01-01'),
        updatedAt: new Date('2020-01-01'),
        createdBy: 'memberA',
      })
    );

    // 10. Immutable field mutation
    await assertFails(
      updateDoc(doc(adminADb, 'assets', 'astA'), {
        familyId: 'famB',
        updatedAt: serverTimestamp(),
      })
    );

    // 11. Member privilege abuse on settings
    await assertFails(
      updateDoc(doc(memberADb, 'systemSettings', 'famA'), {
        warrantyAlertDays: 5,
        updatedAt: serverTimestamp(),
      })
    );

    // 12. Locked collection & audit tampering
    await assertFails(getDoc(doc(adminADb, 'userCredentials', 'adminA')));
    await assertFails(deleteDoc(doc(adminADb, 'auditLogs', 'logA')));

    // Positive checks: valid member list query & admin audit log read
    await assertSucceeds(
      getDocs(
        query(
          collection(memberADb, 'assets'),
          where('familyId', '==', 'famA'),
          where('memberUids', 'array-contains', 'memberA')
        )
      )
    );
    await assertSucceeds(
      getDocs(
        query(
          collection(memberAPasswordDb, 'assets'),
          where('familyId', '==', 'famA'),
          where('memberUids', 'array-contains', 'memberA')
        )
      )
    );
    await assertSucceeds(
      getDocs(
        query(
          collection(adminADb, 'auditLogs'),
          where('familyId', '==', 'famA'),
          where('superAdminUids', 'array-contains', 'adminA')
        )
      )
    );

    // Positive & Negative checks for paymentCategories and paymentRecords
    await assertFails(
      setDoc(doc(memberADb, 'paymentCategories', 'pcat_famA_member'), {
        familyId: 'famA',
        memberUids: ['adminA', 'memberA'],
        code: 'CAT_TEST',
        name: 'Kategori Member',
        subcategories: ['Sub 1'],
        isActive: true,
        sortOrder: 10,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: 'memberA',
      })
    );

    await assertSucceeds(
      setDoc(doc(adminADb, 'paymentCategories', 'pcat_famA_A'), {
        familyId: 'famA',
        memberUids: ['adminA', 'memberA'],
        code: 'A',
        name: 'Bil Utiliti dan Perkhidmatan',
        subcategories: ['Bil Elektrik', 'Bil Air'],
        isActive: true,
        isSystemDefault: true,
        sortOrder: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: 'adminA',
      })
    );

    await assertFails(
      setDoc(doc(memberADb, 'paymentRecords', 'pay_cross_asset'), {
        familyId: 'famA',
        memberUids: ['adminA', 'memberA'],
        paymentId: 'BIL-202612-CROSS',
        assetId: 'astB',
        paymentName: 'Ansuran Aset Keluarga Lain',
        category: 'Ansuran dan Pembiayaan',
        subcategory: 'Ansuran Kereta',
        provider: 'Bank',
        billingMonth: '2026-12',
        amount: 500,
        dueDate: '2026-12-20',
        status: 'Belum Bayar',
        paymentMethod: 'FPX',
        isRecurring: false,
        isDeleted: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: 'memberA',
      })
    );

    await assertSucceeds(
      setDoc(doc(memberADb, 'paymentRecords', 'pay_001'), {
        familyId: 'famA',
        memberUids: ['adminA', 'memberA'],
        paymentId: 'BIL-202612-0001',
        assetId: 'astA',
        paymentName: 'Bil Elektrik TNB Disember',
        category: 'Bil Utiliti dan Perkhidmatan',
        subcategory: 'Bil Elektrik',
        provider: 'Tenaga Nasional Berhad',
        accountNumber: '220012345678',
        billingMonth: '2026-12',
        amount: 185.5,
        billDate: '2026-12-01',
        dueDate: '2026-12-20',
        status: 'Belum Bayar',
        paymentMethod: 'FPX',
        paidByUserId: 'ahli_a',
        isRecurring: true,
        recurrenceFrequency: 'Bulanan',
        isDeleted: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: 'memberA',
      })
    );

    // Member cannot soft-delete paymentRecord
    await assertFails(
      updateDoc(doc(memberADb, 'paymentRecords', 'pay_001'), {
        isDeleted: true,
        updatedAt: serverTimestamp(),
      })
    );

    // Member can mark paymentRecord as Sudah Bayar
    await assertSucceeds(
      updateDoc(doc(memberADb, 'paymentRecords', 'pay_001'), {
        status: 'Sudah Bayar',
        paymentDate: '2026-12-15',
        updatedAt: serverTimestamp(),
      })
    );

    // Admin can soft-delete paymentRecord
    await assertSucceeds(
      updateDoc(doc(adminADb, 'paymentRecords', 'pay_001'), {
        isDeleted: true,
        deletedAt: serverTimestamp(),
        deletedBy: 'adminA',
        updatedAt: serverTimestamp(),
      })
    );

    assert.equal(DIRTY_DOZEN_TESTS.length, 12);
    console.log('Semua 12 ujian keselamatan Dirty Dozen dan ujian positif LULUS.');
  } finally {
    await testEnv.cleanup();
  }
}

const isDirectRun = process.argv[1]?.endsWith('firestore.rules.test.ts');
if (isDirectRun) {
  runFirestoreSecuritySuite().catch((err) => {
    console.error('Ujian peraturan keselamatan gagal:', err);
    process.exit(1);
  });
}
