import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';
import bcrypt from 'bcryptjs';

const app = getApps().length ? getApp() : initializeApp();
const adminAuth = getAuth(app);
const databaseId = process.env.FIRESTORE_DATABASE_ID || '(default)';
const db = databaseId === '(default)' ? getFirestore(app) : getFirestore(app, databaseId);

const USER_ID_REGEX = /^[a-zA-Z0-9_.-]{3,32}$/;
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_WINDOW_MS = 15 * 60 * 1000;
const ENFORCE_APP_CHECK = process.env.ENFORCE_APP_CHECK === 'true';
const FUNCTIONS_REGION = process.env.FUNCTIONS_REGION || 'asia-southeast1';

interface LoginRequest {
  userId?: string;
  password?: string;
}

interface BootstrapRequest {
  familyName?: string;
  familyCode?: string;
  userId?: string;
  displayName?: string;
  password?: string;
}

interface CreateUserRequest {
  userId?: string;
  displayName?: string;
  password?: string;
  role?: 'SUPER_ADMIN' | 'FAMILY_ADMIN' | 'FAMILY_MEMBER';
  relation?: string;
  phone?: string;
  email?: string;
}

interface ResetPasswordRequest {
  targetUid?: string;
  newPassword?: string;
}

interface UpdateUserStatusRequest {
  targetUid?: string;
  status?: 'AKTIF' | 'TIDAK_AKTIF';
}

function normalizeUserId(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new HttpsError('invalid-argument', 'ID Pengguna tidak sah.');
  }
  const trimmed = raw.trim().toLowerCase();
  if (!USER_ID_REGEX.test(trimmed)) {
    throw new HttpsError(
      'invalid-argument',
      'ID Pengguna mesti mengandungi 3 hingga 32 aksara (huruf, nombor, _, ., -).'
    );
  }
  return trimmed;
}

function validatePassword(raw: unknown, minLen = 6): string {
  if (typeof raw !== 'string' || raw.length < minLen || raw.length > 128) {
    throw new HttpsError(
      'invalid-argument',
      `Kata laluan mesti sekurang-kurangnya ${minLen} aksara.`
    );
  }
  return raw;
}

async function requireFamilyAdmin(callerUid: string) {
  const userSnap = await db.collection('users').doc(callerUid).get();
  if (!userSnap.exists) {
    throw new HttpsError('permission-denied', 'Profil pengguna tidak dijumpai.');
  }
  const userData = userSnap.data()!;
  if (userData.status !== 'AKTIF') {
    throw new HttpsError('permission-denied', 'Akaun anda tidak aktif.');
  }
  if (userData.role !== 'SUPER_ADMIN' && userData.role !== 'FAMILY_ADMIN') {
    throw new HttpsError('permission-denied', 'Akses ditolak. Hanya pentadbir dibenarkan.');
  }
  return userData;
}

/**
 * Log masuk tersuai menggunakan ID Pengguna dan Kata Laluan.
 * Mengembalikan Firebase Custom Token selepas pengesahan bcrypt dan had kadar.
 */
export const loginWithUserId = onCall<LoginRequest>(
  { enforceAppCheck: ENFORCE_APP_CHECK, region: FUNCTIONS_REGION },
  async (request) => {
    const userId = normalizeUserId(request.data?.userId);
    const password = validatePassword(request.data?.password, 6);

    const attemptRef = db.collection('loginAttempts').doc(`uid_${userId}`);
    const now = Date.now();
    const attemptSnap = await attemptRef.get();
    let currentFailedCount = 0;

    if (attemptSnap.exists) {
      const attempt = attemptSnap.data()!;
      const lastAttemptMs = (attempt.lastAttemptAt as Timestamp)?.toMillis?.() ?? 0;
      const lockedUntilMs = (attempt.lockedUntil as Timestamp)?.toMillis?.() ?? 0;
      if (lockedUntilMs > now) {
        throw new HttpsError(
          'resource-exhausted',
          'Terlalu banyak percubaan log masuk yang gagal. Sila cuba lagi selepas 15 minit.'
        );
      }
      if (now - lastAttemptMs > LOCK_WINDOW_MS) {
        currentFailedCount = 0;
        if ((attempt.failedCount ?? 0) > 0) {
          await attemptRef.set({
            failedCount: 0,
            lastAttemptAt: FieldValue.serverTimestamp(),
            lockedUntil: null,
          });
        }
      } else {
        currentFailedCount = Number(attempt.failedCount ?? 0);
      }
    }

    const userQuery = await db.collection('users').where('userId', '==', userId).limit(1).get();
    if (userQuery.empty) {
      await recordFailedAttempt(attemptRef, currentFailedCount, now);
      throw new HttpsError('unauthenticated', 'ID Pengguna atau kata laluan tidak sah.');
    }

    const userDoc = userQuery.docs[0];
    const userData = userDoc.data();
    const uid = userDoc.id;

    if (userData.status !== 'AKTIF') {
      throw new HttpsError(
        'permission-denied',
        'Akaun ini telah dinyahaktifkan. Sila hubungi pentadbir keluarga.'
      );
    }

    const credSnap = await db.collection('userCredentials').doc(uid).get();
    if (!credSnap.exists || typeof credSnap.data()?.passwordHash !== 'string') {
      throw new HttpsError('failed-precondition', 'Kelayakan kata laluan belum ditetapkan bagi akaun ini.');
    }

    const isMatch = await bcrypt.compare(password, credSnap.data()!.passwordHash);
    if (!isMatch) {
      const nextCount = await recordFailedAttempt(attemptRef, currentFailedCount, now);
      const familySnap = await db.collection('families').doc(userData.familyId).get();
      const ownerUid = familySnap.data()?.ownerUid || uid;
      await db.collection('auditLogs').add({
        familyId: userData.familyId,
        superAdminUids: [ownerUid],
        actorUid: uid,
        actorUserId: userId,
        action: nextCount >= MAX_FAILED_ATTEMPTS ? 'LOG_MASUK_DISEKAT' : 'LOG_MASUK_GAGAL',
        targetCollection: 'users',
        targetId: uid,
        details:
          nextCount >= MAX_FAILED_ATTEMPTS
            ? `Akaun ${userId} disekat sementara (15 minit) selepas ${nextCount} percubaan gagal.`
            : `Percubaan log masuk gagal ke atas ${userId} (${nextCount}/${MAX_FAILED_ATTEMPTS}).`,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        createdBy: uid,
      });
      throw new HttpsError('unauthenticated', 'ID Pengguna atau kata laluan tidak sah.');
    }

    await attemptRef.delete().catch(() => undefined);

    const customToken = await adminAuth.createCustomToken(uid);

    const familySnap = await db.collection('families').doc(userData.familyId).get();
    const ownerUid = familySnap.data()?.ownerUid || uid;

    await db.collection('auditLogs').add({
      familyId: userData.familyId,
      superAdminUids: [ownerUid],
      actorUid: uid,
      actorUserId: userId,
      action: 'LOG_MASUK_BERJAYA',
      targetCollection: 'users',
      targetId: uid,
      details: `Pengguna ${userId} berjaya log masuk melalui ID Pengguna.`,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      createdBy: uid,
    });

    return { customToken, uid };
  }
);

async function recordFailedAttempt(
  attemptRef: FirebaseFirestore.DocumentReference,
  previousCount: number,
  nowMs: number
): Promise<number> {
  const nextCount = previousCount + 1;
  const lockedUntil =
    nextCount >= MAX_FAILED_ATTEMPTS ? Timestamp.fromMillis(nowMs + LOCK_WINDOW_MS) : null;
  await attemptRef.set({
    failedCount: nextCount,
    lastAttemptAt: FieldValue.serverTimestamp(),
    lockedUntil,
  });
  return nextCount;
}

/**
 * Pendaftaran awal Super Admin pertama apabila sistem belum mempunyai pengguna.
 */
export const bootstrapSuperAdmin = onCall<BootstrapRequest>(
  { enforceAppCheck: ENFORCE_APP_CHECK, region: FUNCTIONS_REGION },
  async (request) => {
    const existingUsers = await db.collection('users').limit(1).get();
    if (!existingUsers.empty) {
      throw new HttpsError(
        'already-exists',
        'Sistem telah mempunyai pentadbir. Pendaftaran awam tidak dibenarkan.'
      );
    }

    const userId = normalizeUserId(request.data?.userId);
    const password = validatePassword(request.data?.password, 8);
    const displayName = (request.data?.displayName || '').trim();
    const familyName = (request.data?.familyName || '').trim();
    const familyCode = (request.data?.familyCode || 'KELUARGA_UTAMA')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '_');

    if (displayName.length < 2 || familyName.length < 2) {
      throw new HttpsError('invalid-argument', 'Nama penuh dan nama keluarga diperlukan.');
    }

    const authUser = await adminAuth.createUser({ displayName });
    const uid = authUser.uid;
    const familyId = `fam_${uid.slice(0, 12)}`;
    const passwordHash = await bcrypt.hash(password, 12);

    const batch = db.batch();
    batch.set(db.collection('families').doc(familyId), {
      name: familyName,
      code: familyCode,
      ownerUid: uid,
      memberUids: [uid],
      currency: 'MYR',
      status: 'AKTIF',
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      createdBy: uid,
    });

    batch.set(db.collection('users').doc(uid), {
      uid,
      userId,
      displayName,
      familyId,
      familyOwnerUid: uid,
      familyAdminUids: [uid],
      role: 'SUPER_ADMIN',
      status: 'AKTIF',
      relation: 'Ketua Keluarga',
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      createdBy: uid,
    });

    batch.set(db.collection('userCredentials').doc(uid), {
      uid,
      userId,
      passwordHash,
      updatedAt: FieldValue.serverTimestamp(),
    });

    batch.set(db.collection('systemSettings').doc(familyId), {
      familyId,
      memberUids: [uid],
      warrantyAlertDays: 30,
      serviceAlertDays: 14,
      enableAuditTrail: true,
      defaultDateFormat: 'DD/MM/YYYY',
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      createdBy: uid,
    });

    await batch.commit();
    const customToken = await adminAuth.createCustomToken(uid);
    return { customToken, uid, familyId };
  }
);

/**
 * Penciptaan akaun ahli keluarga baharu oleh pentadbir sah.
 */
export const adminCreateUser = onCall<CreateUserRequest>(
  { enforceAppCheck: ENFORCE_APP_CHECK, region: FUNCTIONS_REGION },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Pengesahan diperlukan.');
    }
    const caller = await requireFamilyAdmin(request.auth.uid);
    const userId = normalizeUserId(request.data?.userId);
    const password = validatePassword(request.data?.password, 8);
    const displayName = (request.data?.displayName || '').trim();
    const role = request.data?.role || 'FAMILY_MEMBER';

    if (displayName.length < 2) {
      throw new HttpsError('invalid-argument', 'Nama penuh diperlukan.');
    }
    if (!['SUPER_ADMIN', 'FAMILY_ADMIN', 'FAMILY_MEMBER'].includes(role)) {
      throw new HttpsError('invalid-argument', 'Peranan tidak sah.');
    }
    if (role === 'SUPER_ADMIN' && caller.role !== 'SUPER_ADMIN') {
      throw new HttpsError('permission-denied', 'Hanya Super Admin boleh melantik Super Admin.');
    }

    const dup = await db.collection('users').where('userId', '==', userId).limit(1).get();
    if (!dup.empty) {
      throw new HttpsError('already-exists', 'ID Pengguna ini telah digunakan.');
    }

    const familyRef = db.collection('families').doc(caller.familyId);
    const familySnap = await familyRef.get();
    if (!familySnap.exists) {
      throw new HttpsError('not-found', 'Rekod keluarga tidak dijumpai.');
    }
    const familyData = familySnap.data()!;
    const currentMembers: string[] = Array.isArray(familyData.memberUids) ? familyData.memberUids : [];
    if (currentMembers.length >= 25) {
      throw new HttpsError('resource-exhausted', 'Had maksimum 25 ahli keluarga telah dicapai.');
    }

    const authUser = await adminAuth.createUser({ displayName });
    const newUid = authUser.uid;
    const passwordHash = await bcrypt.hash(password, 12);
    const updatedMembers = Array.from(new Set([...currentMembers, newUid]));

    const batch = db.batch();
    batch.set(db.collection('users').doc(newUid), {
      uid: newUid,
      userId,
      displayName,
      familyId: caller.familyId,
      familyOwnerUid: familyData.ownerUid,
      familyAdminUids: [familyData.ownerUid, request.auth.uid],
      role,
      status: 'AKTIF',
      relation: (request.data?.relation || 'Ahli Keluarga').trim().slice(0, 40),
      phone: (request.data?.phone || '').trim().slice(0, 24),
      email: (request.data?.email || '').trim().slice(0, 120),
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      createdBy: request.auth.uid,
    });

    batch.set(db.collection('userCredentials').doc(newUid), {
      uid: newUid,
      userId,
      passwordHash,
      updatedAt: FieldValue.serverTimestamp(),
    });

    batch.update(familyRef, {
      memberUids: updatedMembers,
      updatedAt: FieldValue.serverTimestamp(),
    });

    batch.set(db.collection('auditLogs').doc(), {
      familyId: caller.familyId,
      superAdminUids: [familyData.ownerUid],
      actorUid: request.auth.uid,
      actorUserId: caller.userId,
      action: 'CIPTA_PENGGUNA',
      targetCollection: 'users',
      targetId: newUid,
      details: `Akaun baharu ${userId} (${role}) dicipta.`,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      createdBy: request.auth.uid,
    });

    await batch.commit();
    return { uid: newUid, userId };
  }
);

/**
 * Tetapan semula kata laluan pengguna oleh pentadbir sah.
 */
export const adminResetPassword = onCall<ResetPasswordRequest>(
  { enforceAppCheck: ENFORCE_APP_CHECK, region: FUNCTIONS_REGION },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Pengesahan diperlukan.');
    }
    const caller = await requireFamilyAdmin(request.auth.uid);
    const targetUid = (request.data?.targetUid || '').trim();
    const newPassword = validatePassword(request.data?.newPassword, 8);

    const targetSnap = await db.collection('users').doc(targetUid).get();
    if (!targetSnap.exists || targetSnap.data()?.familyId !== caller.familyId) {
      throw new HttpsError('not-found', 'Pengguna tidak dijumpai dalam keluarga ini.');
    }

    const targetData = targetSnap.data()!;
    if (targetData.role === 'SUPER_ADMIN' && caller.role !== 'SUPER_ADMIN') {
      throw new HttpsError('permission-denied', 'Hanya Super Admin boleh menetapkan semula kata laluan Super Admin.');
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await db.collection('userCredentials').doc(targetUid).set({
      uid: targetUid,
      userId: targetData.userId,
      passwordHash,
      updatedAt: FieldValue.serverTimestamp(),
    });

    await adminAuth.revokeRefreshTokens(targetUid);

    await db.collection('auditLogs').add({
      familyId: caller.familyId,
      superAdminUids: [targetData.familyOwnerUid],
      actorUid: request.auth.uid,
      actorUserId: caller.userId,
      action: 'TETAP_SEMULA_KATA_LALUAN',
      targetCollection: 'users',
      targetId: targetUid,
      details: `Kata laluan pengguna ${targetData.userId} telah ditetapkan semula.`,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      createdBy: request.auth.uid,
    });

    return { success: true };
  }
);

/**
 * Pengaktifan atau penyahaktifan akaun pengguna oleh pentadbir sah.
 */
export const adminUpdateUserStatus = onCall<UpdateUserStatusRequest>(
  { enforceAppCheck: ENFORCE_APP_CHECK, region: FUNCTIONS_REGION },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Pengesahan diperlukan.');
    }
    const caller = await requireFamilyAdmin(request.auth.uid);
    const targetUid = (request.data?.targetUid || '').trim();
    const status = request.data?.status;

    if (status !== 'AKTIF' && status !== 'TIDAK_AKTIF') {
      throw new HttpsError('invalid-argument', 'Status tidak sah.');
    }
    if (targetUid === request.auth.uid) {
      throw new HttpsError('failed-precondition', 'Anda tidak boleh menyahaktifkan akaun anda sendiri.');
    }

    const targetSnap = await db.collection('users').doc(targetUid).get();
    if (!targetSnap.exists || targetSnap.data()?.familyId !== caller.familyId) {
      throw new HttpsError('not-found', 'Pengguna tidak dijumpai dalam keluarga ini.');
    }

    const targetData = targetSnap.data()!;
    if (targetData.role === 'SUPER_ADMIN' && caller.role !== 'SUPER_ADMIN') {
      throw new HttpsError('permission-denied', 'Akses ditolak.');
    }

    await db.collection('users').doc(targetUid).update({
      status,
      updatedAt: FieldValue.serverTimestamp(),
    });

    await adminAuth.updateUser(targetUid, { disabled: status !== 'AKTIF' });

    await db.collection('auditLogs').add({
      familyId: caller.familyId,
      superAdminUids: [targetData.familyOwnerUid],
      actorUid: request.auth.uid,
      actorUserId: caller.userId,
      action: status === 'AKTIF' ? 'AKTIFKAN_PENGGUNA' : 'NYAHAKTIFKAN_PENGGUNA',
      targetCollection: 'users',
      targetId: targetUid,
      details: `Status akaun ${targetData.userId} ditukar kepada ${status}.`,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      createdBy: request.auth.uid,
    });

    return { success: true };
  }
);
