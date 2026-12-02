import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
  addDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions, handleFirestoreError, OperationType } from '../lib/firebase';
import { DEFAULT_CATEGORIES } from '../constants/defaultCategories';
import { VALIDATION_LIMITS } from '../utils/formatters';
import type {
  Asset,
  AuditLog,
  Category,
  Family,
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

export async function callLoginWithUserId(userId: string, password: string): Promise<{ customToken: string; uid: string }> {
  try {
    const fn = httpsCallable<{ userId: string; password: string }, { customToken: string; uid: string }>(
      functions,
      'loginWithUserId'
    );
    const res = await fn({ userId: userId.trim().toLowerCase(), password });
    return res.data;
  } catch (err: unknown) {
    throw translateFunctionError(err, 'Gagal log masuk menggunakan ID Pengguna.');
  }
}

export async function callBootstrapSuperAdmin(payload: {
  familyName: string;
  familyCode: string;
  userId: string;
  displayName: string;
  password: string;
}): Promise<{ customToken: string; uid: string; familyId: string }> {
  try {
    const fn = httpsCallable<typeof payload, { customToken: string; uid: string; familyId: string }>(
      functions,
      'bootstrapSuperAdmin'
    );
    const res = await fn(payload);
    return res.data;
  } catch (err: unknown) {
    throw translateFunctionError(err, 'Gagal mendaftarkan pentadbir awal.');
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
  try {
    const fn = httpsCallable<typeof payload, { uid: string; userId: string }>(
      functions,
      'adminCreateUser'
    );
    const res = await fn(payload);
    return res.data;
  } catch (err: unknown) {
    throw translateFunctionError(err, 'Gagal mencipta akaun pengguna baharu.');
  }
}

export async function callAdminResetPassword(targetUid: string, newPassword: string): Promise<void> {
  try {
    const fn = httpsCallable<{ targetUid: string; newPassword: string }, { success: boolean }>(
      functions,
      'adminResetPassword'
    );
    await fn({ targetUid, newPassword });
  } catch (err: unknown) {
    throw translateFunctionError(err, 'Gagal menetapkan semula kata laluan.');
  }
}

export async function callAdminUpdateUserStatus(targetUid: string, status: RecordStatus): Promise<void> {
  try {
    const fn = httpsCallable<{ targetUid: string; status: RecordStatus }, { success: boolean }>(
      functions,
      'adminUpdateUserStatus'
    );
    await fn({ targetUid, status });
  } catch (err: unknown) {
    throw translateFunctionError(err, 'Gagal mengemas kini status pengguna.');
  }
}

function translateFunctionError(err: unknown, fallback: string): Error {
  const message = err instanceof Error ? err.message : String(err);
  if (
    message.includes('not-found') ||
    message.includes('Failed to fetch') ||
    message.includes('CORS') ||
    message.includes('ERR_CONNECTION') ||
    message.includes('internal')
  ) {
    return new Error(
      'Fungsi pelayan (Cloud Functions) belum diaktifkan bagi projek Firebase ini. Gunakan Log Masuk Google untuk sesi pratinjau atau lengkapkan pengaktifan Cloud Functions.'
    );
  }
  return new Error(message || fallback);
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
  payload: { warrantyAlertDays: number; serviceAlertDays: number; enableAuditTrail: boolean },
  actor: UserProfile,
  ownerUid: string
): Promise<void> {
  const path = `systemSettings/${familyId}`;
  try {
    await updateDoc(doc(db, 'systemSettings', familyId), {
      warrantyAlertDays: Math.min(365, Math.max(1, Math.round(payload.warrantyAlertDays))),
      serviceAlertDays: Math.min(365, Math.max(1, Math.round(payload.serviceAlertDays))),
      enableAuditTrail: Boolean(payload.enableAuditTrail),
      updatedAt: serverTimestamp(),
    });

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

export async function updateUserRoleOrDetails(
  targetUser: UserProfile,
  updates: { displayName: string; role: UserRole; status: RecordStatus; relation?: string; phone?: string },
  actor: UserProfile
): Promise<void> {
  const path = `users/${targetUser.uid}`;
  try {
    await updateDoc(doc(db, 'users', targetUser.uid), {
      displayName: updates.displayName.trim().slice(0, VALIDATION_LIMITS.displayNameMax),
      role: updates.role,
      status: updates.status,
      relation: (updates.relation || '').trim().slice(0, 40),
      phone: (updates.phone || '').trim().slice(0, 24),
      updatedAt: serverTimestamp(),
    });

    await addDoc(collection(db, 'auditLogs'), {
      familyId: targetUser.familyId,
      superAdminUids: [targetUser.familyOwnerUid],
      actorUid: actor.uid,
      actorUserId: actor.userId,
      action: 'KEMASKINI_PENGGUNA',
      targetCollection: 'users',
      targetId: targetUser.uid,
      details: `Maklumat ${targetUser.userId} dikemas kini (${updates.role}, ${updates.status}).`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
    });
  } catch (error) {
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

