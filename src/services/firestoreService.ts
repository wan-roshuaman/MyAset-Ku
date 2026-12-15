import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
  addDoc,
  type DocumentReference,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  EmailAuthProvider,
  linkWithCredential,
  signInWithEmailAndPassword,
  updatePassword,
} from 'firebase/auth';
import {
  activeFirebaseProjectId,
  auth,
  createSecondaryMemberAccount,
  db,
  handleFirestoreError,
  OperationType,
  toMemberAuthEmail,
} from '../lib/firebase';
import { DEFAULT_CATEGORIES } from '../constants/defaultCategories';
import { VALIDATION_LIMITS } from '../utils/formatters';
import type {
  Asset,
  AuditLog,
  Category,
  Family,
  FamilyMemberSummary,
  MaintenanceRecord,
  Purchase,
  Reminder,
  SystemSetting,
  UsageLog,
  UserProfile,
  UserRole,
  RecordStatus,
} from '../types';

function sanitizeIdPart(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'id';
}

function generateId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`;
}

function translateAuthError(err: unknown, fallback: string): Error {
  const code = (err as { code?: string })?.code || '';
  const message = err instanceof Error ? err.message : String(err);

  if (
    code === 'auth/operation-not-allowed' ||
    code === 'auth/configuration-not-found' ||
    message.includes('operation-not-allowed') ||
    message.includes('configuration-not-found')
  ) {
    return new Error(
      `Penyedia log masuk E-mel/Kata Laluan belum diaktifkan pada projek Firebase (${activeFirebaseProjectId}). Sila aktifkan "Email/Password" di Firebase Console > Authentication > Sign-in method.`
    );
  }
  if (code === 'auth/email-already-in-use' || message.includes('email-already-in-use')) {
    return new Error('ID Pengguna ini telah pun didaftarkan. Sila pilih ID Pengguna yang lain.');
  }
  if (code === 'auth/weak-password' || message.includes('weak-password')) {
    return new Error('Kata laluan terlalu lemah. Sila gunakan sekurang-kurangnya 8 aksara.');
  }
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/user-not-found' ||
    code === 'auth/wrong-password' ||
    message.includes('invalid-credential') ||
    message.includes('user-not-found') ||
    message.includes('wrong-password')
  ) {
    return new Error('ID Pengguna atau kata laluan tidak sah.');
  }
  if (code === 'auth/too-many-requests' || message.includes('too-many-requests')) {
    return new Error('Terlalu banyak percubaan log masuk. Sila tunggu sebentar dan cuba lagi.');
  }
  if (code === 'auth/requires-recent-login' || message.includes('requires-recent-login')) {
    return new Error(
      'Pengesahan sesi terkini diperlukan untuk menukar kata laluan. Sila log keluar dan log masuk semula, atau cipta ID Pentadbir baharu di Pengurusan Pengguna.'
    );
  }
  return new Error(message || fallback);
}

export async function loginDirectWithUserId(userId: string, password: string): Promise<void> {
  const cleanUserId = userId.trim().toLowerCase();
  if (!VALIDATION_LIMITS.userIdPattern.test(cleanUserId) || cleanUserId.length < 3) {
    throw new Error('Format ID Pengguna tidak sah (gunakan 3–32 aksara: huruf, nombor, _, ., -).');
  }
  if (!password || password.length < 6) {
    throw new Error('Kata laluan tidak sah.');
  }

  try {
    const email = toMemberAuthEmail(cleanUserId);
    await signInWithEmailAndPassword(auth, email, password);
  } catch (err: unknown) {
    throw translateAuthError(err, 'Gagal log masuk menggunakan ID Pengguna.');
  }
}

export async function callAdminCreateUser(payload: {
  userId: string;
  displayName: string;
  password: string;
  role: UserRole;
  relation?: string;
  phone?: string;
  email?: string;
}): Promise<{ uid: string; userId: string }> {
  const actorUid = auth.currentUser?.uid;
  if (!actorUid) {
    throw new Error('Sesi pentadbir tidak ditemui. Sila log masuk semula.');
  }

  const cleanUserId = payload.userId.trim().toLowerCase();
  if (!VALIDATION_LIMITS.userIdPattern.test(cleanUserId) || cleanUserId.length < 3 || cleanUserId.length > VALIDATION_LIMITS.userIdMax) {
    throw new Error('ID Pengguna mesti mengandungi 3–32 aksara sah (huruf, nombor, _, ., -).');
  }
  if (payload.displayName.trim().length < 2) {
    throw new Error('Nama penuh mestilah sekurang-kurangnya 2 aksara.');
  }
  if (!payload.password || payload.password.length < 8) {
    throw new Error('Kata laluan awal mestilah sekurang-kurangnya 8 aksara.');
  }

  const actorSnap = await getDoc(doc(db, 'users', actorUid));
  if (!actorSnap.exists()) {
    throw new Error('Profil pentadbir tidak ditemui.');
  }
  const actorData = actorSnap.data() as UserProfile;
  const familyId = actorData.familyId;
  const familyOwnerUid = actorData.familyOwnerUid || actorUid;

  const familySnap = await getDoc(doc(db, 'families', familyId));
  if (!familySnap.exists()) {
    throw new Error('Rekod keluarga tidak ditemui.');
  }
  const familyData = familySnap.data() as Omit<Family, 'id'>;
  if ((familyData.memberUids?.length || 0) >= 25) {
    throw new Error('Had maksimum 25 ahli keluarga telah dicapai.');
  }

  // Semak pertindihan ID Pengguna dalam keluarga ini (termasuk rekod warisan usr_* tanpa Auth)
  const existingUsersSnap = await getDocs(
    query(
      collection(db, 'users'),
      where('familyId', '==', familyId),
      where('familyAdminUids', 'array-contains', actorUid)
    )
  );

  const staleOrphanRefs: DocumentReference[] = [];
  for (const d of existingUsersSnap.docs) {
    const existingUser = d.data() as UserProfile;
    if (existingUser.userId.toLowerCase() === cleanUserId) {
      if (d.id.startsWith('usr_')) {
        staleOrphanRefs.push(d.ref);
      } else {
        throw new Error(`ID Pengguna "${cleanUserId}" telah digunakan dalam keluarga ini.`);
      }
    }
  }

  // Cipta akaun Firebase Auth sebenar menggunakan aplikasi sekunder supaya pentadbir kekal log masuk
  let uid: string;
  try {
    uid = await createSecondaryMemberAccount(cleanUserId, payload.password);
  } catch (err: unknown) {
    throw translateAuthError(err, 'Gagal mencipta kredensial log masuk ahli keluarga.');
  }

  const targetRole: UserRole = payload.role || 'FAMILY_MEMBER';
  const isNewAdmin = targetRole === 'FAMILY_ADMIN' || targetRole === 'SUPER_ADMIN';
  const baseAdmins = Array.from(new Set(actorData.familyAdminUids || [familyOwnerUid, actorUid]));
  const nextAdminUids = isNewAdmin
    ? Array.from(new Set([...baseAdmins, uid])).slice(0, 10)
    : baseAdmins.slice(0, 10);

  const memberCols = [
    'categories',
    'assets',
    'purchases',
    'receipts',
    'maintenance',
    'usageLogs',
    'reminders',
    'paymentCategories',
    'paymentRecords',
  ] as const;
  const memberDocRefs: DocumentReference[] = [];
  for (const colName of memberCols) {
    const snap = await getDocs(
      query(
        collection(db, colName),
        where('familyId', '==', familyId),
        where('memberUids', 'array-contains', actorUid)
      )
    );
    snap.docs.forEach((d) => memberDocRefs.push(d.ref));
  }

  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  const cleanDisplayName = payload.displayName.trim().slice(0, VALIDATION_LIMITS.displayNameMax);

  const userProfileData: Record<string, unknown> = {
    uid,
    userId: cleanUserId,
    displayName: cleanDisplayName,
    familyId,
    familyOwnerUid,
    familyAdminUids: nextAdminUids,
    role: targetRole,
    status: 'AKTIF',
    relation: (payload.relation || 'Ahli Keluarga').trim().slice(0, 40),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: actorUid,
  };
  if (payload.phone?.trim()) {
    userProfileData.phone = payload.phone.trim().slice(0, 24);
  }
  if (payload.email?.trim()) {
    userProfileData.email = payload.email.trim().slice(0, 120);
  }

  const nextDirectoryMap = new Map<string, FamilyMemberSummary>();
  existingUsersSnap.docs
    .filter((d) => !d.id.startsWith('usr_'))
    .forEach((d) => {
      const u = d.data() as UserProfile;
      if (u.userId) {
        nextDirectoryMap.set(u.userId.trim(), {
          userId: u.userId.trim(),
          displayName: u.displayName || u.userId.trim(),
          status: u.status || 'AKTIF',
        });
      }
    });
  nextDirectoryMap.set(cleanUserId, {
    userId: cleanUserId,
    displayName: cleanDisplayName,
    status: 'AKTIF',
  });

  ops.push((b) => b.set(doc(db, 'users', uid), userProfileData));
  ops.push((b) =>
    b.update(doc(db, 'families', familyId), {
      memberUids: arrayUnion(uid),
      memberUserIds: arrayUnion(cleanUserId),
      memberDirectory: Array.from(nextDirectoryMap.values()).slice(0, 25),
      updatedAt: serverTimestamp(),
    })
  );
  ops.push((b) =>
    b.update(doc(db, 'systemSettings', familyId), {
      memberUids: arrayUnion(uid),
      updatedAt: serverTimestamp(),
    })
  );

  staleOrphanRefs.forEach((ref) => {
    ops.push((b) => b.delete(ref));
  });

  if (isNewAdmin) {
    existingUsersSnap.docs.forEach((d) => {
      if (!d.id.startsWith('usr_')) {
        ops.push((b) =>
          b.update(d.ref, {
            familyAdminUids: arrayUnion(uid),
            updatedAt: serverTimestamp(),
          })
        );
      }
    });
  }

  memberDocRefs.forEach((ref) => {
    ops.push((b) =>
      b.update(ref, {
        memberUids: arrayUnion(uid),
        updatedAt: serverTimestamp(),
      })
    );
  });

  ops.push((b) =>
    b.set(doc(db, 'auditLogs', generateId('log')), {
      familyId,
      superAdminUids: [familyOwnerUid],
      actorUid,
      actorUserId: actorData.userId,
      action: 'CIPTA_PENGGUNA',
      targetCollection: 'users',
      targetId: uid,
      details: `Akaun ahli keluarga "${cleanUserId}" (${payload.displayName.trim()}) dicipta dengan akses log masuk terus.`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actorUid,
    })
  );

  try {
    const CHUNK_SIZE = 400;
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      ops.slice(i, i + CHUNK_SIZE).forEach((applyOp) => applyOp(batch));
      await batch.commit();
    }
    return { uid, userId: cleanUserId };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }
}

export async function changeOwnPassword(
  newPassword: string,
  userIdForLinking?: string
): Promise<{ method: 'updated' | 'linked' }> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Tiada sesi pengguna aktif.');
  }
  if (!newPassword || newPassword.length < 8) {
    throw new Error('Kata laluan baharu mestilah sekurang-kurangnya 8 aksara.');
  }

  const hasPasswordProvider = user.providerData.some((p) => p.providerId === 'password');
  try {
    if (hasPasswordProvider) {
      await updatePassword(user, newPassword);
      return { method: 'updated' };
    }
    if (!userIdForLinking) {
      throw new Error('ID Pengguna diperlukan untuk memautkan kata laluan akaun semasa.');
    }
    const syntheticEmail = toMemberAuthEmail(userIdForLinking);
    const cred = EmailAuthProvider.credential(syntheticEmail, newPassword);
    await linkWithCredential(user, cred);
    return { method: 'linked' };
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || '';
    if (!hasPasswordProvider && (code === 'auth/operation-not-allowed' || String(err).includes('operation-not-allowed'))) {
      throw new Error(
        'Akaun semasa tidak membenarkan pemautan e-mel terus. Sila cipta ID Pentadbir baharu di Pengurusan Pengguna untuk log masuk terus menggunakan ID Pengguna.'
      );
    }
    throw translateAuthError(err, 'Gagal mengemas kini kata laluan akaun anda.');
  }
}

export async function deleteOrphanUserRecord(
  targetUser: UserProfile,
  actor: UserProfile
): Promise<void> {
  if (!targetUser.uid.startsWith('usr_')) {
    throw new Error('Hanya rekod lama tanpa pengesahan log masuk boleh dipadamkan.');
  }
  const path = `users/${targetUser.uid}`;
  try {
    await deleteDoc(doc(db, 'users', targetUser.uid));
    await addDoc(collection(db, 'auditLogs'), {
      familyId: targetUser.familyId,
      superAdminUids: [targetUser.familyOwnerUid],
      actorUid: actor.uid,
      actorUserId: actor.userId,
      action: 'PADAM_REKOD_WARISAN_PENGGUNA',
      targetCollection: 'users',
      targetId: targetUser.uid,
      details: `Rekod profil lama "${targetUser.userId}" tanpa kredensial log masuk telah dibersihkan.`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteUserProfileRecord(
  targetUser: UserProfile,
  actor: UserProfile
): Promise<void> {
  if (targetUser.role === 'SUPER_ADMIN' || targetUser.uid === actor.uid) {
    throw new Error('Akaun Super Admin atau akaun anda sendiri tidak boleh dipadamkan.');
  }
  const path = `users/${targetUser.uid}`;
  try {
    await deleteDoc(doc(db, 'users', targetUser.uid));
    const familyRef = doc(db, 'families', targetUser.familyId);
    const familySnap = await getDoc(familyRef);
    if (familySnap.exists()) {
      const fam = familySnap.data();
      const memberUids = (fam.memberUids || []).filter((id: string) => id !== targetUser.uid);
      const memberUserIds = (fam.memberUserIds || []).filter((id: string) => id !== targetUser.userId);
      const memberDirectory = (fam.memberDirectory || []).map((entry: FamilyMemberSummary) =>
        entry.userId === targetUser.userId
          ? { ...entry, status: 'TIDAK_AKTIF' as RecordStatus }
          : entry
      );
      if (memberUids.length > 0) {
        await updateDoc(familyRef, {
          memberUids,
          memberUserIds,
          memberDirectory,
          updatedAt: serverTimestamp(),
        });
      }
    }

    const settingsRef = doc(db, 'systemSettings', targetUser.familyId);
    const settingsSnap = await getDoc(settingsRef);
    if (settingsSnap.exists()) {
      const st = settingsSnap.data();
      const memberUids = (st.memberUids || []).filter((id: string) => id !== targetUser.uid);
      if (memberUids.length > 0) {
        await updateDoc(settingsRef, { memberUids, updatedAt: serverTimestamp() });
      }
    }

    await addDoc(collection(db, 'auditLogs'), {
      familyId: targetUser.familyId,
      superAdminUids: [targetUser.familyOwnerUid],
      actorUid: actor.uid,
      actorUserId: actor.userId,
      action: 'PADAM_PENGGUNA',
      targetCollection: 'users',
      targetId: targetUser.uid,
      details: `Akaun pengguna "${targetUser.userId}" telah dipadam oleh pentadbir.`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function callAdminResetPassword(
  targetUid: string,
  newPassword: string,
  targetUserId?: string
): Promise<void> {
  if (auth.currentUser && targetUid === auth.currentUser.uid) {
    await changeOwnPassword(newPassword, targetUserId);
    return;
  }
  throw new Error(
    'Penetapan semula kata laluan akaun ahli lain tidak disokong secara langsung oleh pelayar. Ahli boleh menukar kata laluan sendiri di Tetapan, atau pentadbir boleh mendaftarkan ID Pengguna baharu bagi ahli tersebut.'
  );
}

export async function fetchUserProfile(uid: string): Promise<UserProfile | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return snap.data() as UserProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchFamily(familyId: string): Promise<Family | null> {
  const path = `families/${familyId}`;
  try {
    const snap = await getDoc(doc(db, 'families', familyId));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as Omit<Family, 'id'>) };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function createFamilyAndInitialAdmin(params: {
  uid: string;
  email?: string | null;
  familyName: string;
  familyCode: string;
  address?: string;
  userId: string;
  displayName: string;
  relation?: string;
  seedDefaults: boolean;
}): Promise<{ familyId: string }> {
  const familyId = generateId('fam');
  const cleanUserId = params.userId.trim().toLowerCase().slice(0, VALIDATION_LIMITS.userIdMax);
  const cleanFamilyCode = params.familyCode
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_')
    .slice(0, VALIDATION_LIMITS.familyCodeMax);

  const batch = writeBatch(db);

  const familyData: Record<string, unknown> = {
    name: params.familyName.trim().slice(0, VALIDATION_LIMITS.familyNameMax),
    code: cleanFamilyCode || 'KELUARGA_01',
    ownerUid: params.uid,
    memberUids: [params.uid],
    memberUserIds: [cleanUserId],
    memberDirectory: [
      {
        userId: cleanUserId,
        displayName: params.displayName.trim().slice(0, VALIDATION_LIMITS.displayNameMax),
        status: 'AKTIF',
      },
    ],
    currency: 'MYR',
    status: 'AKTIF',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: params.uid,
  };
  if (params.address?.trim()) {
    familyData.address = params.address.trim().slice(0, VALIDATION_LIMITS.familyAddressMax);
  }
  batch.set(doc(db, 'families', familyId), familyData);

  const userData: Record<string, unknown> = {
    uid: params.uid,
    userId: cleanUserId,
    displayName: params.displayName.trim().slice(0, VALIDATION_LIMITS.displayNameMax),
    familyId,
    familyOwnerUid: params.uid,
    familyAdminUids: [params.uid],
    role: 'SUPER_ADMIN',
    status: 'AKTIF',
    relation: (params.relation || 'Ketua Keluarga').trim().slice(0, 40),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: params.uid,
  };
  if (params.email?.trim()) {
    userData.email = params.email.trim().slice(0, 120);
  }
  batch.set(doc(db, 'users', params.uid), userData);

  batch.set(doc(db, 'systemSettings', familyId), {
    familyId,
    memberUids: [params.uid],
    warrantyAlertDays: 30,
    serviceAlertDays: 14,
    enableAuditTrail: true,
    defaultDateFormat: 'DD/MM/YYYY',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: params.uid,
  });

  if (params.seedDefaults) {
    for (const seed of DEFAULT_CATEGORIES) {
      const catId = generateId(`cat_${sanitizeIdPart(seed.code.toLowerCase())}`);
      batch.set(doc(db, 'categories', catId), {
        familyId,
        memberUids: [params.uid],
        name: seed.name,
        code: seed.code,
        description: seed.description,
        icon: seed.icon,
        subcategories: seed.subcategories,
        isArchived: false,
        sortOrder: seed.sortOrder,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: params.uid,
      });
    }
  }

  const logId = generateId('log');
  batch.set(doc(db, 'auditLogs', logId), {
    familyId,
    superAdminUids: [params.uid],
    actorUid: params.uid,
    actorUserId: cleanUserId,
    action: 'PERSEDIAAN_KELUARGA_AWAL',
    targetCollection: 'families',
    targetId: familyId,
    details: `Keluarga ${params.familyName.trim()} didaftarkan oleh ${cleanUserId}.`,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: params.uid,
  });

  try {
    await batch.commit();
    return { familyId };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `families/${familyId}`);
  }
}

export async function updateFamilyProfile(
  familyId: string,
  updates: { name: string; code: string; address?: string },
  actor: UserProfile,
  ownerUid: string
): Promise<void> {
  const path = `families/${familyId}`;
  try {
    const cleanCode = updates.code
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '_')
      .slice(0, VALIDATION_LIMITS.familyCodeMax);

    await updateDoc(doc(db, 'families', familyId), {
      name: updates.name.trim().slice(0, VALIDATION_LIMITS.familyNameMax),
      code: cleanCode,
      address: (updates.address || '').trim().slice(0, VALIDATION_LIMITS.familyAddressMax),
      updatedAt: serverTimestamp(),
    });

    await addDoc(collection(db, 'auditLogs'), {
      familyId,
      superAdminUids: [ownerUid],
      actorUid: actor.uid,
      actorUserId: actor.userId,
      action: 'KEMASKINI_PROFIL_KELUARGA',
      targetCollection: 'families',
      targetId: familyId,
      details: `Profil keluarga dikemas kini kepada ${updates.name.trim()}.`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeSystemSettings(
  familyId: string,
  callback: (setting: SystemSetting | null) => void
): Unsubscribe {
  const path = `systemSettings/${familyId}`;
  return onSnapshot(
    doc(db, 'systemSettings', familyId),
    (snap) => {
      callback(snap.exists() ? (snap.data() as SystemSetting) : null);
    },
    (error) => handleFirestoreError(error, OperationType.GET, path)
  );
}

export async function updateSystemSettings(
  familyId: string,
  payload: {
    warrantyAlertDays: number;
    serviceAlertDays: number;
    enableAuditTrail: boolean;
    customReminderTitles?: string[];
  },
  actor: UserProfile,
  ownerUid: string
): Promise<void> {
  const path = `systemSettings/${familyId}`;
  try {
    const updateData: Record<string, any> = {
      warrantyAlertDays: Math.min(365, Math.max(1, Math.round(payload.warrantyAlertDays))),
      serviceAlertDays: Math.min(365, Math.max(1, Math.round(payload.serviceAlertDays))),
      enableAuditTrail: Boolean(payload.enableAuditTrail),
      updatedAt: serverTimestamp(),
    };
    if (payload.customReminderTitles !== undefined) {
      updateData.customReminderTitles = payload.customReminderTitles;
    }
    await updateDoc(doc(db, 'systemSettings', familyId), updateData);

    await addDoc(collection(db, 'auditLogs'), {
      familyId,
      superAdminUids: [ownerUid],
      actorUid: actor.uid,
      actorUserId: actor.userId,
      action: 'KEMASKINI_TETAPAN_SISTEM',
      targetCollection: 'systemSettings',
      targetId: familyId,
      details: `Amaran waranti ${payload.warrantyAlertDays} hari, servis ${payload.serviceAlertDays} hari.`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeCategories(
  familyId: string,
  uid: string,
  callback: (categories: Category[]) => void
): Unsubscribe {
  const path = 'categories';
  const q = query(
    collection(db, 'categories'),
    where('familyId', '==', familyId),
    where('memberUids', 'array-contains', uid)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<Category, 'id'>) }))
        .sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999));
      callback(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export async function createCategory(
  family: Family,
  actor: UserProfile,
  input: {
    name: string;
    code: string;
    description?: string;
    icon?: string;
    subcategories: string[];
    sortOrder: number;
  }
): Promise<string> {
  const catId = generateId('cat');
  const cleanCode = input.code
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_')
    .slice(0, VALIDATION_LIMITS.categoryCodeMax);

  const cleanSubs = input.subcategories
    .map((s) => s.trim().slice(0, 60))
    .filter(Boolean)
    .slice(0, VALIDATION_LIMITS.subcategoryMaxCount);

  const batch = writeBatch(db);
  batch.set(doc(db, 'categories', catId), {
    familyId: family.id,
    memberUids: family.memberUids,
    name: input.name.trim().slice(0, VALIDATION_LIMITS.categoryNameMax),
    code: cleanCode || 'KATEGORI',
    description: (input.description || '').trim().slice(0, VALIDATION_LIMITS.categoryDescMax),
    icon: (input.icon || 'Folder').trim().slice(0, 32),
    subcategories: cleanSubs,
    isArchived: false,
    sortOrder: Math.min(9999, Math.max(0, input.sortOrder)),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: actor.uid,
  });

  batch.set(doc(db, 'auditLogs', generateId('log')), {
    familyId: family.id,
    superAdminUids: [family.ownerUid],
    actorUid: actor.uid,
    actorUserId: actor.userId,
    action: 'CIPTA_KATEGORI',
    targetCollection: 'categories',
    targetId: catId,
    details: `Kategori baharu "${input.name.trim()}" dicipta.`,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: actor.uid,
  });

  try {
    await batch.commit();
    return catId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `categories/${catId}`);
  }
}

export async function updateCategory(
  categoryId: string,
  family: Family,
  actor: UserProfile,
  input: {
    name: string;
    code: string;
    description?: string;
    icon?: string;
    subcategories: string[];
    sortOrder: number;
  }
): Promise<void> {
  const cleanCode = input.code
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_')
    .slice(0, VALIDATION_LIMITS.categoryCodeMax);

  const cleanSubs = input.subcategories
    .map((s) => s.trim().slice(0, 60))
    .filter(Boolean)
    .slice(0, VALIDATION_LIMITS.subcategoryMaxCount);

  try {
    await updateDoc(doc(db, 'categories', categoryId), {
      name: input.name.trim().slice(0, VALIDATION_LIMITS.categoryNameMax),
      code: cleanCode || 'KATEGORI',
      description: (input.description || '').trim().slice(0, VALIDATION_LIMITS.categoryDescMax),
      icon: (input.icon || 'Folder').trim().slice(0, 32),
      subcategories: cleanSubs,
      sortOrder: Math.min(9999, Math.max(0, input.sortOrder)),
      updatedAt: serverTimestamp(),
    });

    await addDoc(collection(db, 'auditLogs'), {
      familyId: family.id,
      superAdminUids: [family.ownerUid],
      actorUid: actor.uid,
      actorUserId: actor.userId,
      action: 'KEMASKINI_KATEGORI',
      targetCollection: 'categories',
      targetId: categoryId,
      details: `Kategori "${input.name.trim()}" dikemas kini.`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `categories/${categoryId}`);
  }
}

export async function toggleArchiveCategory(
  category: Category,
  family: Family,
  actor: UserProfile
): Promise<void> {
  const nextArchived = !category.isArchived;
  try {
    await updateDoc(doc(db, 'categories', category.id), {
      isArchived: nextArchived,
      updatedAt: serverTimestamp(),
    });

    await addDoc(collection(db, 'auditLogs'), {
      familyId: family.id,
      superAdminUids: [family.ownerUid],
      actorUid: actor.uid,
      actorUserId: actor.userId,
      action: nextArchived ? 'ARKIB_KATEGORI' : 'PULIH_KATEGORI',
      targetCollection: 'categories',
      targetId: category.id,
      details: `Kategori "${category.name}" ${nextArchived ? 'diarkibkan' : 'dipulihkan'}.`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `categories/${category.id}`);
  }
}

export async function seedMissingDefaultCategories(
  family: Family,
  actor: UserProfile,
  existingCategories: Category[]
): Promise<number> {
  const existingCodes = new Set(existingCategories.map((c) => c.code.toUpperCase()));
  const missing = DEFAULT_CATEGORIES.filter((seed) => !existingCodes.has(seed.code));
  if (missing.length === 0) return 0;

  const batch = writeBatch(db);
  for (const seed of missing) {
    const catId = generateId(`cat_${sanitizeIdPart(seed.code.toLowerCase())}`);
    batch.set(doc(db, 'categories', catId), {
      familyId: family.id,
      memberUids: family.memberUids,
      name: seed.name,
      code: seed.code,
      description: seed.description,
      icon: seed.icon,
      subcategories: seed.subcategories,
      isArchived: false,
      sortOrder: seed.sortOrder,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
    });
  }

  try {
    await batch.commit();
    return missing.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'categories');
  }
}

export function subscribeFamilyUsers(
  familyId: string,
  actorUid: string,
  callback: (users: UserProfile[]) => void
): Unsubscribe {
  const path = 'users';
  const q = query(
    collection(db, 'users'),
    where('familyId', '==', familyId),
    where('familyAdminUids', 'array-contains', actorUid)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => d.data() as UserProfile);
      callback(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeFamily(
  familyId: string,
  callback: (family: Family | null) => void
): Unsubscribe {
  const path = `families/${familyId}`;
  return onSnapshot(
    doc(db, 'families', familyId),
    (snap) => {
      callback(snap.exists() ? { id: snap.id, ...(snap.data() as Omit<Family, 'id'>) } : null);
    },
    (error) => handleFirestoreError(error, OperationType.GET, path)
  );
}

export async function syncFamilyMemberUserIds(
  family: Family,
  users: UserProfile[]
): Promise<void> {
  const validUsers = users.filter((u) => !u.uid.startsWith('usr_') && u.userId?.trim());
  const activeIds = Array.from(
    new Set(
      validUsers
        .filter((u) => u.status === 'AKTIF')
        .map((u) => u.userId.trim())
        .filter(Boolean)
    )
  ).slice(0, 25);

  const nextDirectory: FamilyMemberSummary[] = validUsers
    .map((u) => ({
      userId: u.userId.trim(),
      displayName: (u.displayName || u.userId).trim().slice(0, 80),
      status: u.status,
    }))
    .slice(0, 25);

  const existingIds = family.memberUserIds || [];
  const sameIds =
    activeIds.length === existingIds.length &&
    activeIds.every((id) => existingIds.includes(id));

  const existingDir = family.memberDirectory || [];
  const sameDir =
    nextDirectory.length === existingDir.length &&
    nextDirectory.every(
      (n, idx) =>
        existingDir[idx]?.userId === n.userId &&
        existingDir[idx]?.displayName === n.displayName &&
        existingDir[idx]?.status === n.status
    );

  if ((sameIds && sameDir) || activeIds.length === 0) return;

  try {
    await updateDoc(doc(db, 'families', family.id), {
      memberUserIds: activeIds,
      memberDirectory: nextDirectory,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-critical background sync
  }
}

export async function updateUserRoleOrDetails(
  targetUser: UserProfile,
  updates: {
    userId?: string;
    displayName: string;
    role: UserRole;
    status: RecordStatus;
    relation?: string;
    phone?: string;
    syncHistoricalPayerRecords?: boolean;
  },
  actor: UserProfile
): Promise<{ updatedRecordsCount: number }> {
  const path = `users/${targetUser.uid}`;
  const isActorAdmin = actor.role === 'SUPER_ADMIN' || actor.role === 'FAMILY_ADMIN';
  if (!isActorAdmin && actor.uid !== targetUser.uid) {
    throw new Error('Hanya pentadbir keluarga dibenarkan menyunting maklumat pengguna lain.');
  }

  const oldUserId = targetUser.userId.trim();
  const cleanUserId =
    updates.userId !== undefined ? updates.userId.trim().toLowerCase() : oldUserId;

  if (
    !VALIDATION_LIMITS.userIdPattern.test(cleanUserId) ||
    cleanUserId.length < 3 ||
    cleanUserId.length > VALIDATION_LIMITS.userIdMax
  ) {
    throw new Error(
      'ID Pengguna mesti mengandungi 3–32 aksara sah (huruf, nombor, _, ., -).'
    );
  }

  const userIdChanged = cleanUserId.toLowerCase() !== oldUserId.toLowerCase();

  try {
    let familyUsersDocs: UserProfile[] = [];
    if (isActorAdmin) {
      const existingUsersSnap = await getDocs(
        query(
          collection(db, 'users'),
          where('familyId', '==', targetUser.familyId),
          where('familyAdminUids', 'array-contains', actor.uid)
        )
      );
      familyUsersDocs = existingUsersSnap.docs.map((d) => d.data() as UserProfile);
      if (userIdChanged) {
        const duplicate = familyUsersDocs.find(
          (u) =>
            u.uid !== targetUser.uid &&
            !u.uid.startsWith('usr_') &&
            u.userId.trim().toLowerCase() === cleanUserId
        );
        if (duplicate) {
          throw new Error(
            `ID Pengguna "${cleanUserId}" telah pun digunakan oleh ahli lain (${duplicate.displayName}).`
          );
        }
      }
    }

    const updatePayload: Record<string, unknown> = {
      displayName: updates.displayName.trim().slice(0, VALIDATION_LIMITS.displayNameMax),
      role: updates.role,
      status: updates.status,
      relation: (updates.relation || '').trim().slice(0, 40),
      phone: (updates.phone || '').trim().slice(0, 24),
      updatedAt: serverTimestamp(),
    };
    if (updates.userId !== undefined && isActorAdmin) {
      updatePayload.userId = cleanUserId;
    }

    await updateDoc(doc(db, 'users', targetUser.uid), updatePayload);

    // Sync memberUserIds & memberDirectory on family document when admin updates user details
    if (isActorAdmin) {
      try {
        const mergedUsers = familyUsersDocs
          .filter((u) => !u.uid.startsWith('usr_') && u.userId)
          .map((u) =>
            u.uid === targetUser.uid
              ? {
                  ...u,
                  userId: cleanUserId,
                  displayName: updates.displayName.trim().slice(0, VALIDATION_LIMITS.displayNameMax),
                  status: updates.status,
                }
              : u
          );

        const nextActiveIds = Array.from(
          new Set(
            mergedUsers
              .filter((u) => u.status === 'AKTIF')
              .map((u) => u.userId.trim())
              .filter(Boolean)
          )
        ).slice(0, 25);

        const nextDirectory: FamilyMemberSummary[] = mergedUsers
          .map((u) => ({
            userId: u.userId.trim(),
            displayName: (u.displayName || u.userId).trim().slice(0, 80),
            status: u.status,
          }))
          .slice(0, 25);

        await updateDoc(doc(db, 'families', targetUser.familyId), {
          memberUserIds: nextActiveIds,
          memberDirectory: nextDirectory,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Non-critical family array sync
      }
    }

    let updatedRecordsCount = 0;
    if (isActorAdmin && userIdChanged && updates.syncHistoricalPayerRecords) {
      const refsToUpdate: DocumentReference[] = [];

      const [purchaseSnap, receiptSnap, paymentSnap] = await Promise.all([
        getDocs(
          query(
            collection(db, 'purchases'),
            where('familyId', '==', targetUser.familyId),
            where('memberUids', 'array-contains', actor.uid),
            where('paidByUserId', '==', oldUserId)
          )
        ),
        getDocs(
          query(
            collection(db, 'receipts'),
            where('familyId', '==', targetUser.familyId),
            where('memberUids', 'array-contains', actor.uid),
            where('paidByUserId', '==', oldUserId)
          )
        ),
        getDocs(
          query(
            collection(db, 'paymentRecords'),
            where('familyId', '==', targetUser.familyId),
            where('memberUids', 'array-contains', actor.uid),
            where('paidByUserId', '==', oldUserId)
          )
        ),
      ]);

      purchaseSnap.docs.forEach((d) => refsToUpdate.push(d.ref));
      receiptSnap.docs.forEach((d) => refsToUpdate.push(d.ref));
      paymentSnap.docs.forEach((d) => refsToUpdate.push(d.ref));

      const CHUNK_SIZE = 400;
      for (let i = 0; i < refsToUpdate.length; i += CHUNK_SIZE) {
        const chunk = refsToUpdate.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((ref) => {
          batch.update(ref, {
            paidByUserId: cleanUserId,
            updatedAt: serverTimestamp(),
          });
        });
        await batch.commit();
      }
      updatedRecordsCount = refsToUpdate.length;
    }

    await addDoc(collection(db, 'auditLogs'), {
      familyId: targetUser.familyId,
      superAdminUids: [targetUser.familyOwnerUid],
      actorUid: actor.uid,
      actorUserId: actor.userId,
      action: 'KEMASKINI_PENGGUNA',
      targetCollection: 'users',
      targetId: targetUser.uid,
      details: userIdChanged
        ? `Maklumat pengguna "${oldUserId}" ditukar kepada "${cleanUserId}" (${updates.role}, ${updates.status}${updatedRecordsCount > 0 ? `, ${updatedRecordsCount} rekod diselaraskan` : ''}).`
        : `Maklumat ${cleanUserId} dikemas kini (${updates.role}, ${updates.status}).`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
    });

    return { updatedRecordsCount };
  } catch (error) {
    if (error instanceof Error && !error.message.startsWith('{')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export interface DashboardRealtimeHandlers {
  onAssets: (items: Asset[]) => void;
  onPurchases: (items: Purchase[]) => void;
  onMaintenance: (items: MaintenanceRecord[]) => void;
  onUsageLogs: (items: UsageLog[]) => void;
  onReminders: (items: Reminder[]) => void;
  onCategories: (items: Category[]) => void;
}

export function subscribeDashboardData(
  familyId: string,
  uid: string,
  handlers: DashboardRealtimeHandlers
): () => void {
  const unsubs: Unsubscribe[] = [];

  const listen = <T>(
    colName: string,
    onData: (items: T[]) => void
  ) => {
    const q = query(
      collection(db, colName),
      where('familyId', '==', familyId),
      where('memberUids', 'array-contains', uid)
    );
    const u = onSnapshot(
      q,
      (snap) => {
        const items = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) })) as T[];
        onData(items);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, colName)
    );
    unsubs.push(u);
  };

  listen<Asset>('assets', handlers.onAssets);
  listen<Purchase>('purchases', handlers.onPurchases);
  listen<MaintenanceRecord>('maintenance', handlers.onMaintenance);
  listen<UsageLog>('usageLogs', handlers.onUsageLogs);
  listen<Reminder>('reminders', handlers.onReminders);
  listen<Category>('categories', handlers.onCategories);

  return () => {
    unsubs.forEach((u) => u());
  };
}

export function subscribeAuditLogs(
  familyId: string,
  superAdminUid: string,
  callback: (logs: AuditLog[]) => void
): Unsubscribe {
  const path = 'auditLogs';
  const q = query(
    collection(db, 'auditLogs'),
    where('familyId', '==', familyId),
    where('superAdminUids', 'array-contains', superAdminUid)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLog, 'id'>) }))
        .sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
      callback(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export async function syncOfficialCategories(
  family: Family,
  actor: UserProfile,
  currentCategories: Category[]
): Promise<number> {
  const existingByCode = new Map<string, Category>();
  for (const c of currentCategories) {
    existingByCode.set(c.code.toUpperCase(), c);
  }

  const batch = writeBatch(db);
  let count = 0;

  for (const seed of DEFAULT_CATEGORIES) {
    const existing = existingByCode.get(seed.code.toUpperCase());
    if (existing) {
      batch.update(doc(db, 'categories', existing.id), {
        name: seed.name,
        description: seed.description,
        icon: seed.icon,
        subcategories: seed.subcategories,
        sortOrder: seed.sortOrder,
        updatedAt: serverTimestamp(),
      });
      count++;
    } else {
      const catId = generateId(`cat_${sanitizeIdPart(seed.code.toLowerCase())}`);
      batch.set(doc(db, 'categories', catId), {
        familyId: family.id,
        memberUids: family.memberUids,
        name: seed.name,
        code: seed.code,
        description: seed.description,
        icon: seed.icon,
        subcategories: seed.subcategories,
        isArchived: false,
        sortOrder: seed.sortOrder,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor.uid,
      });
      count++;
    }
  }

  try {
    await batch.commit();
    return count;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'categories');
  }
}

