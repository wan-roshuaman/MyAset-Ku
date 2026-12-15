import {
  addDoc,
  collection,
  deleteField,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { db, handleFirestoreError, OperationType, storage } from '../lib/firebase';
import { VALIDATION_LIMITS, toISODate } from '../utils/formatters';
import { DEFAULT_PAYMENT_CATEGORIES } from '../utils/paymentCategoriesDefaults';
import type {
  Family,
  PaymentCategory,
  PaymentMethodBill,
  PaymentRecord,
  PaymentStatus,
  RecurrenceFrequency,
  UserProfile,
} from '../types';

function generateDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 9);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`;
}

export function generatePaymentId(billingMonth?: string): string {
  const ym = (billingMonth || toISODate(new Date()).slice(0, 7)).replace(/[^0-9]/g, '').slice(0, 6);
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  const num = String(Math.floor(10 + Math.random() * 90));
  return `BIL-${ym || '2026'}-${num}${suffix}`;
}

function optStr(val?: string | null, maxLen = 120): string | undefined {
  const t = (val || '').trim();
  return t ? t.slice(0, maxLen) : undefined;
}

function optDate(val?: string | null): string | undefined {
  const t = (val || '').trim();
  return t.length >= 8 && t.length <= 20 ? t : undefined;
}

function addMonthsClamped(isoDate: string, monthsToAdd: number): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    const d = new Date();
    d.setMonth(d.getMonth() + monthsToAdd);
    return toISODate(d);
  }
  const [y, m, d] = parts;
  const targetFirst = new Date(y, m - 1 + monthsToAdd, 1);
  const lastDayOfTargetMonth = new Date(
    targetFirst.getFullYear(),
    targetFirst.getMonth() + 1,
    0
  ).getDate();
  const clampedDay = Math.min(d, lastDayOfTargetMonth);
  return toISODate(new Date(targetFirst.getFullYear(), targetFirst.getMonth(), clampedDay));
}

function addDaysISO(isoDate: string, daysToAdd: number): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    const d = new Date();
    d.setDate(d.getDate() + daysToAdd);
    return toISODate(d);
  }
  const [y, m, d] = parts;
  const next = new Date(y, m - 1, d + daysToAdd);
  return toISODate(next);
}

export function computeNextRecurrenceDates(params: {
  dueDate: string;
  billingMonth: string;
  billDate?: string;
  frequency?: RecurrenceFrequency;
  customIntervalDays?: number;
}): {
  nextDueDate: string;
  nextBillingMonth: string;
  nextBillDate?: string;
} {
  const freq = params.frequency || 'Bulanan';
  let nextDueDate: string;
  let nextBillDate: string | undefined;

  if (freq === 'Mingguan') {
    nextDueDate = addDaysISO(params.dueDate, 7);
    if (params.billDate) nextBillDate = addDaysISO(params.billDate, 7);
  } else if (freq === 'Bulanan') {
    nextDueDate = addMonthsClamped(params.dueDate, 1);
    if (params.billDate) nextBillDate = addMonthsClamped(params.billDate, 1);
  } else if (freq === 'Setiap 3 Bulan') {
    nextDueDate = addMonthsClamped(params.dueDate, 3);
    if (params.billDate) nextBillDate = addMonthsClamped(params.billDate, 3);
  } else if (freq === 'Setiap 6 Bulan') {
    nextDueDate = addMonthsClamped(params.dueDate, 6);
    if (params.billDate) nextBillDate = addMonthsClamped(params.billDate, 6);
  } else if (freq === 'Tahunan') {
    nextDueDate = addMonthsClamped(params.dueDate, 12);
    if (params.billDate) nextBillDate = addMonthsClamped(params.billDate, 12);
  } else {
    const days = Math.max(1, Math.min(3650, Math.round(params.customIntervalDays || 30)));
    nextDueDate = addDaysISO(params.dueDate, days);
    if (params.billDate) nextBillDate = addDaysISO(params.billDate, days);
  }

  let nextBillingMonth = nextDueDate.slice(0, 7);
  if (
    (freq === 'Bulanan' || freq === 'Setiap 3 Bulan' || freq === 'Setiap 6 Bulan' || freq === 'Tahunan') &&
    /^\d{4}-\d{2}$/.test(params.billingMonth)
  ) {
    const step = freq === 'Bulanan' ? 1 : freq === 'Setiap 3 Bulan' ? 3 : freq === 'Setiap 6 Bulan' ? 6 : 12;
    nextBillingMonth = addMonthsClamped(`${params.billingMonth}-01`, step).slice(0, 7);
  }

  return { nextDueDate, nextBillingMonth, nextBillDate };
}

export function getDaysUntilDue(dueDate: string, todayStr = toISODate(new Date())): number {
  const d1 = new Date(`${todayStr}T00:00:00`);
  const d2 = new Date(`${dueDate}T00:00:00`);
  if (Number.isNaN(d1.getTime()) || Number.isNaN(d2.getTime())) return 0;
  return Math.round((d2.getTime() - d1.getTime()) / (1000 * 60 * 60 * 24));
}

export function isRecordOverdue(record: PaymentRecord, todayStr = toISODate(new Date())): boolean {
  if (record.isDeleted) return false;
  if (record.status === 'Sudah Bayar') return false;
  if (record.status === 'Lewat Bayar') return true;
  return Boolean(record.dueDate && record.dueDate < todayStr);
}

export function isRecordDueSoon(
  record: PaymentRecord,
  withinDays = 7,
  todayStr = toISODate(new Date())
): boolean {
  if (record.isDeleted) return false;
  if (record.status === 'Sudah Bayar' || record.status === 'Lewat Bayar') return false;
  if (!record.dueDate) return false;
  const diff = getDaysUntilDue(record.dueDate, todayStr);
  return diff >= 0 && diff <= withinDays;
}

// ============================================================================
// KATEGORI PEMBAYARAN (paymentCategories)
// ============================================================================

export function subscribePaymentCategories(
  familyId: string,
  uid: string,
  callback: (items: PaymentCategory[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'paymentCategories'),
    where('familyId', '==', familyId),
    where('memberUids', 'array-contains', uid),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<PaymentCategory, 'id'>) }))
        .sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999) || a.name.localeCompare(b.name, 'ms'));
      callback(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'paymentCategories')
  );
}

export async function ensureDefaultPaymentCategories(
  family: Family,
  actor: UserProfile,
  existingCategories: PaymentCategory[]
): Promise<number> {
  const existingCodes = new Set(existingCategories.map((c) => c.code.toUpperCase()));
  const existingNames = new Set(existingCategories.map((c) => c.name.trim().toLowerCase()));
  const missing = DEFAULT_PAYMENT_CATEGORIES.filter(
    (seed) =>
      !existingCodes.has(seed.code.toUpperCase()) &&
      !existingNames.has(seed.name.trim().toLowerCase())
  );
  if (missing.length === 0) return 0;

  const batch = writeBatch(db);
  for (const seed of missing) {
    const catId = `pcat_${family.id}_${seed.code}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
    batch.set(doc(db, 'paymentCategories', catId), {
      familyId: family.id,
      memberUids: family.memberUids,
      code: seed.code,
      name: seed.name,
      subcategories: seed.subcategories,
      isActive: true,
      isSystemDefault: true,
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
    handleFirestoreError(error, OperationType.WRITE, 'paymentCategories');
  }
}

export async function createPaymentCategory(
  family: Family,
  actor: UserProfile,
  input: {
    name: string;
    code?: string;
    subcategories: string[];
    isActive?: boolean;
    sortOrder?: number;
  }
): Promise<string> {
  const catId = generateDocId('pcat');
  const cleanName = input.name.trim().slice(0, 80);
  if (cleanName.length < 2) {
    throw new Error('Nama kategori pembayaran mestilah sekurang-kurangnya 2 aksara.');
  }
  const cleanCode = (input.code || cleanName.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10) || 'KAT')
    .trim()
    .toUpperCase()
    .slice(0, 32);

  const cleanSubs = Array.from(
    new Set(
      input.subcategories
        .map((s) => s.trim().slice(0, 80))
        .filter(Boolean)
    )
  ).slice(0, 60);

  const batch = writeBatch(db);
  batch.set(doc(db, 'paymentCategories', catId), {
    familyId: family.id,
    memberUids: family.memberUids,
    code: cleanCode,
    name: cleanName,
    subcategories: cleanSubs,
    isActive: input.isActive !== false,
    isSystemDefault: false,
    sortOrder: Math.min(9999, Math.max(0, Math.round(input.sortOrder ?? 50))),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: actor.uid,
  });

  batch.set(doc(db, 'auditLogs', generateDocId('log')), {
    familyId: family.id,
    superAdminUids: [family.ownerUid],
    actorUid: actor.uid,
    actorUserId: actor.userId,
    action: 'CIPTA_KATEGORI_PEMBAYARAN',
    targetCollection: 'paymentCategories',
    targetId: catId,
    details: `Kategori pembayaran "${cleanName}" (${cleanSubs.length} subkategori) dicipta.`,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: actor.uid,
  });

  try {
    await batch.commit();
    return catId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `paymentCategories/${catId}`);
  }
}

export async function updatePaymentCategory(
  categoryId: string,
  family: Family,
  actor: UserProfile,
  input: {
    code: string;
    name: string;
    subcategories: string[];
    isActive: boolean;
    sortOrder: number;
  }
): Promise<void> {
  const cleanName = input.name.trim().slice(0, 80);
  if (cleanName.length < 2) {
    throw new Error('Nama kategori pembayaran mestilah sekurang-kurangnya 2 aksara.');
  }
  const cleanSubs = Array.from(
    new Set(
      input.subcategories
        .map((s) => s.trim().slice(0, 80))
        .filter(Boolean)
    )
  ).slice(0, 60);

  const path = `paymentCategories/${categoryId}`;
  try {
    await updateDoc(doc(db, 'paymentCategories', categoryId), {
      code: input.code.trim().toUpperCase().slice(0, 32) || 'KAT',
      name: cleanName,
      subcategories: cleanSubs,
      isActive: Boolean(input.isActive),
      sortOrder: Math.min(9999, Math.max(0, Math.round(input.sortOrder || 0))),
      memberUids: family.memberUids,
      updatedAt: serverTimestamp(),
    });

    await addDoc(collection(db, 'auditLogs'), {
      familyId: family.id,
      superAdminUids: [family.ownerUid],
      actorUid: actor.uid,
      actorUserId: actor.userId,
      action: 'KEMASKINI_KATEGORI_PEMBAYARAN',
      targetCollection: 'paymentCategories',
      targetId: categoryId,
      details: `Kategori pembayaran "${cleanName}" dikemas kini (${input.isActive ? 'Aktif' : 'Tidak Aktif'}).`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function togglePaymentCategoryActive(
  category: PaymentCategory,
  family: Family,
  actor: UserProfile
): Promise<void> {
  const nextActive = !category.isActive;
  const path = `paymentCategories/${category.id}`;
  try {
    await updateDoc(doc(db, 'paymentCategories', category.id), {
      isActive: nextActive,
      updatedAt: serverTimestamp(),
    });

    await addDoc(collection(db, 'auditLogs'), {
      familyId: family.id,
      superAdminUids: [family.ownerUid],
      actorUid: actor.uid,
      actorUserId: actor.userId,
      action: nextActive ? 'AKTIFKAN_KATEGORI_PEMBAYARAN' : 'NYAHAKTIF_KATEGORI_PEMBAYARAN',
      targetCollection: 'paymentCategories',
      targetId: category.id,
      details: `Kategori pembayaran "${category.name}" ${nextActive ? 'diaktifkan' : 'dinyahaktifkan'}.`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ============================================================================
// BUKTI PEMBAYARAN (FIREBASE STORAGE)
// ============================================================================

async function uploadPaymentProofFile(
  family: Family,
  actor: UserProfile,
  recordId: string,
  file: File
): Promise<{
  receiptUrl: string;
  receiptStoragePath: string;
  receiptFileName: string;
  receiptContentType: string;
}> {
  const isAllowedType = file.type.startsWith('image/') || file.type === 'application/pdf';
  if (!isAllowedType) {
    throw new Error(`Fail "${file.name}" mestilah imej (JPG/PNG) atau PDF sahaja.`);
  }
  if (file.size > VALIDATION_LIMITS.maxImageBytes) {
    throw new Error(`Saiz fail "${file.name}" melebihi had maksimum 5MB.`);
  }

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100) || 'bukti_bayaran';
  const storagePath = `families/${family.id}/payments/${recordId}/${Date.now()}_${safeName}`;
  const storageRef = ref(storage, storagePath);

  await uploadBytes(storageRef, file, { contentType: file.type });
  const downloadUrl = await getDownloadURL(storageRef);

  await addDoc(collection(db, 'attachments'), {
    familyId: family.id,
    memberUids: family.memberUids,
    entityType: 'PAYMENT',
    entityId: recordId,
    fileName: safeName.slice(0, 160),
    storagePath: storagePath.slice(0, 300),
    contentType: file.type.slice(0, 80),
    sizeBytes: file.size,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: actor.uid,
  });

  return {
    receiptUrl: downloadUrl.slice(0, 1200),
    receiptStoragePath: storagePath.slice(0, 300),
    receiptFileName: safeName.slice(0, 160),
    receiptContentType: file.type.slice(0, 80),
  };
}

// ============================================================================
// REKOD PEMBAYARAN (paymentRecords)
// ============================================================================

export interface PaymentRecordInput {
  assetId?: string;
  paymentName: string;
  category: string;
  subcategory: string;
  provider: string;
  accountNumber?: string;
  billingMonth: string;
  amount: number;
  paidAmount?: number | '';
  billDate?: string;
  dueDate: string;
  paymentDate?: string;
  status: PaymentStatus;
  paymentMethod: PaymentMethodBill;
  paidByUserId?: string;
  receiptUrl?: string;
  receiptStoragePath?: string;
  receiptFileName?: string;
  receiptContentType?: string;
  notes?: string;
  isRecurring: boolean;
  recurrenceFrequency?: RecurrenceFrequency;
  customIntervalDays?: number | '';
  recurrenceParentId?: string;
}

export function subscribePaymentRecords(
  familyId: string,
  uid: string,
  callback: (items: PaymentRecord[]) => void,
  includeDeleted = false
): Unsubscribe {
  const q = query(
    collection(db, 'paymentRecords'),
    where('familyId', '==', familyId),
    where('memberUids', 'array-contains', uid),
    limit(500)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<PaymentRecord, 'id'>) }))
        .filter((r) => includeDeleted || !r.isDeleted)
        .sort((a, b) => (b.dueDate || '').localeCompare(a.dueDate || ''));
      callback(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'paymentRecords')
  );
}

export function findDuplicatePaymentRecord(
  records: PaymentRecord[],
  candidate: {
    paymentName: string;
    provider: string;
    accountNumber?: string;
    billingMonth: string;
    dueDate: string;
    isRecurring?: boolean;
    recurrenceFrequency?: RecurrenceFrequency;
  },
  excludeId?: string
): PaymentRecord | null {
  const normName = candidate.paymentName.trim().toLowerCase();
  const normProvider = candidate.provider.trim().toLowerCase();
  const normAcc = (candidate.accountNumber || '').trim().toLowerCase();
  const normMonth = candidate.billingMonth.trim();
  const normDue = candidate.dueDate.trim();
  const useExactDueMatch =
    candidate.recurrenceFrequency === 'Mingguan' || candidate.recurrenceFrequency === 'Tersuai';

  for (const r of records) {
    if (r.isDeleted) continue;
    if (excludeId && r.id === excludeId) continue;

    const rName = (r.paymentName || '').trim().toLowerCase();
    const rProv = (r.provider || '').trim().toLowerCase();
    const rAcc = (r.accountNumber || '').trim().toLowerCase();

    const sameAccountSignature = normAcc && rAcc && normAcc === rAcc && rProv === normProvider && rName === normName;
    const sameNameProvider = !normAcc && !rAcc && rName === normName && rProv === normProvider;
    const sameFallback = normAcc === rAcc && rName === normName && rProv === normProvider;

    if (!(sameAccountSignature || sameNameProvider || sameFallback)) continue;

    if (useExactDueMatch) {
      if (r.dueDate === normDue) return r;
    } else if (r.billingMonth === normMonth || r.dueDate === normDue) {
      return r;
    }
  }
  return null;
}

function validatePaymentInput(input: PaymentRecordInput) {
  if (!input.paymentName || input.paymentName.trim().length < 2) {
    throw new Error('Nama Pembayaran mestilah sekurang-kurangnya 2 aksara.');
  }
  if (!input.category || input.category.trim().length < 2) {
    throw new Error('Sila pilih Kategori Utama.');
  }
  if (!input.subcategory || input.subcategory.trim().length < 1) {
    throw new Error('Sila pilih Subkategori.');
  }
  if (!input.provider || input.provider.trim().length < 1) {
    throw new Error('Nama Penyedia tidak boleh kosong.');
  }
  if (!/^\d{4}-\d{2}$/.test(input.billingMonth)) {
    throw new Error('Bulan dan Tahun Pembayaran tidak sah.');
  }
  const amountNum = Number(input.amount);
  if (!Number.isFinite(amountNum) || amountNum < 0) {
    throw new Error('Jumlah Bil / Ansuran (RM) mestilah 0 atau lebih.');
  }
  if (!input.dueDate || input.dueDate.length < 8) {
    throw new Error('Tarikh Akhir Pembayaran wajib diisi.');
  }
  if (input.status === 'Sudah Bayar' && !input.paymentDate) {
    throw new Error('Sila masukkan Tarikh Pembayaran bagi status Sudah Bayar.');
  }
  if (input.isRecurring && !input.recurrenceFrequency) {
    throw new Error('Sila pilih kekerapan pembayaran berulang.');
  }
}

export async function createPaymentRecord(
  family: Family,
  actor: UserProfile,
  input: PaymentRecordInput,
  proofFile?: File | null
): Promise<{ recordId: string; paymentId: string; uploadWarning?: string }> {
  validatePaymentInput(input);

  const recordId = generateDocId('pay');
  const paymentId = generatePaymentId(input.billingMonth);

  let receiptUrl = optStr(input.receiptUrl, 1200);
  let receiptStoragePath = optStr(input.receiptStoragePath, 300);
  let receiptFileName = optStr(input.receiptFileName, 160);
  let receiptContentType = optStr(input.receiptContentType, 80);
  let uploadWarning: string | undefined;

  if (proofFile) {
    try {
      const uploaded = await uploadPaymentProofFile(family, actor, recordId, proofFile);
      receiptUrl = uploaded.receiptUrl;
      receiptStoragePath = uploaded.receiptStoragePath;
      receiptFileName = uploaded.receiptFileName;
      receiptContentType = uploaded.receiptContentType;
    } catch (err) {
      uploadWarning =
        err instanceof Error
          ? `Rekod disimpan, tetapi muat naik bukti pembayaran gagal: ${err.message}`
          : 'Rekod disimpan, tetapi bukti pembayaran gagal dimuat naik ke Firebase Storage.';
    }
  }

  const amount = Math.round(Math.max(0, Number(input.amount) || 0) * 100) / 100;
  const payload: Record<string, unknown> = {
    familyId: family.id,
    memberUids: family.memberUids,
    paymentId,
    paymentName: input.paymentName.trim().slice(0, 150),
    category: input.category.trim().slice(0, 80),
    subcategory: input.subcategory.trim().slice(0, 80),
    provider: input.provider.trim().slice(0, 120),
    billingMonth: input.billingMonth.trim(),
    amount,
    dueDate: input.dueDate.trim(),
    status: input.status,
    paymentMethod: input.paymentMethod,
    isRecurring: Boolean(input.isRecurring),
    isDeleted: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: actor.uid,
  };

  const assetId = optStr(input.assetId, 128);
  const accountNumber = optStr(input.accountNumber, 80);
  const billDate = optDate(input.billDate);
  const paymentDate = optDate(input.paymentDate);
  const paidByUserId = optStr(input.paidByUserId, 40) || actor.userId;
  const notes = optStr(input.notes, 600);
  const recurrenceParentId = optStr(input.recurrenceParentId, 128);

  if (assetId) payload.assetId = assetId;
  if (accountNumber) payload.accountNumber = accountNumber;
  if (billDate) payload.billDate = billDate;
  if (paymentDate) payload.paymentDate = paymentDate;
  if (paidByUserId) payload.paidByUserId = paidByUserId;
  if (receiptUrl) payload.receiptUrl = receiptUrl;
  if (receiptStoragePath) payload.receiptStoragePath = receiptStoragePath;
  if (receiptFileName) payload.receiptFileName = receiptFileName;
  if (receiptContentType) payload.receiptContentType = receiptContentType;
  if (notes) payload.notes = notes;

  if (input.paidAmount !== '' && input.paidAmount !== undefined && Number.isFinite(Number(input.paidAmount))) {
    payload.paidAmount = Math.round(Math.max(0, Number(input.paidAmount)) * 100) / 100;
  } else if (input.status === 'Sudah Bayar') {
    payload.paidAmount = amount;
  }

  if (input.isRecurring) {
    payload.recurrenceFrequency = input.recurrenceFrequency || 'Bulanan';
    if (
      payload.recurrenceFrequency === 'Tersuai' &&
      input.customIntervalDays !== '' &&
      input.customIntervalDays !== undefined
    ) {
      payload.customIntervalDays = Math.max(
        1,
        Math.min(3650, Math.round(Number(input.customIntervalDays) || 30))
      );
    }
    if (recurrenceParentId) {
      payload.recurrenceParentId = recurrenceParentId;
    }
  }

  const batch = writeBatch(db);
  batch.set(doc(db, 'paymentRecords', recordId), payload);
  batch.set(doc(db, 'auditLogs', generateDocId('log')), {
    familyId: family.id,
    superAdminUids: [family.ownerUid],
    actorUid: actor.uid,
    actorUserId: actor.userId,
    action: 'CIPTA_REKOD_PEMBAYARAN',
    targetCollection: 'paymentRecords',
    targetId: recordId,
    details: `${paymentId}: ${input.paymentName.trim()} (${input.billingMonth}, RM ${amount.toFixed(2)})`,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: actor.uid,
  });

  try {
    await batch.commit();
    return { recordId, paymentId, uploadWarning };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `paymentRecords/${recordId}`);
  }
}

export async function updatePaymentRecord(
  record: PaymentRecord,
  family: Family,
  actor: UserProfile,
  input: PaymentRecordInput,
  proofFile?: File | null,
  removeExistingProof = false
): Promise<{ uploadWarning?: string }> {
  validatePaymentInput(input);

  let receiptUrl = removeExistingProof ? undefined : optStr(input.receiptUrl ?? record.receiptUrl, 1200);
  let receiptStoragePath = removeExistingProof
    ? undefined
    : optStr(input.receiptStoragePath ?? record.receiptStoragePath, 300);
  let receiptFileName = removeExistingProof
    ? undefined
    : optStr(input.receiptFileName ?? record.receiptFileName, 160);
  let receiptContentType = removeExistingProof
    ? undefined
    : optStr(input.receiptContentType ?? record.receiptContentType, 80);
  let uploadWarning: string | undefined;

  if (proofFile) {
    try {
      const uploaded = await uploadPaymentProofFile(family, actor, record.id, proofFile);
      receiptUrl = uploaded.receiptUrl;
      receiptStoragePath = uploaded.receiptStoragePath;
      receiptFileName = uploaded.receiptFileName;
      receiptContentType = uploaded.receiptContentType;
    } catch (err) {
      uploadWarning =
        err instanceof Error
          ? `Rekod dikemas kini, tetapi muat naik bukti gagal: ${err.message}`
          : 'Rekod dikemas kini, tetapi bukti gagal dimuat naik.';
    }
  }

  const amount = Math.round(Math.max(0, Number(input.amount) || 0) * 100) / 100;
  const payload: Record<string, unknown> = {
    paymentName: input.paymentName.trim().slice(0, 150),
    category: input.category.trim().slice(0, 80),
    subcategory: input.subcategory.trim().slice(0, 80),
    provider: input.provider.trim().slice(0, 120),
    billingMonth: input.billingMonth.trim(),
    amount,
    dueDate: input.dueDate.trim(),
    status: input.status,
    paymentMethod: input.paymentMethod,
    isRecurring: Boolean(input.isRecurring),
    updatedAt: serverTimestamp(),
  };

  const assetId = optStr(input.assetId, 128);
  const accountNumber = optStr(input.accountNumber, 80);
  const billDate = optDate(input.billDate);
  const paymentDate = optDate(input.paymentDate);
  const paidByUserId = optStr(input.paidByUserId, 40);
  const notes = optStr(input.notes, 600);

  payload.assetId = assetId ?? deleteField();
  payload.accountNumber = accountNumber ?? deleteField();
  payload.billDate = billDate ?? deleteField();
  payload.paymentDate = paymentDate ?? deleteField();
  payload.paidByUserId = paidByUserId ?? deleteField();
  payload.receiptUrl = receiptUrl ?? deleteField();
  payload.receiptStoragePath = receiptStoragePath ?? deleteField();
  payload.receiptFileName = receiptFileName ?? deleteField();
  payload.receiptContentType = receiptContentType ?? deleteField();
  payload.notes = notes ?? deleteField();

  if (input.paidAmount !== '' && input.paidAmount !== undefined && Number.isFinite(Number(input.paidAmount))) {
    payload.paidAmount = Math.round(Math.max(0, Number(input.paidAmount)) * 100) / 100;
  } else if (input.status === 'Sudah Bayar') {
    payload.paidAmount = amount;
  } else {
    payload.paidAmount = deleteField();
  }

  if (input.isRecurring) {
    payload.recurrenceFrequency = input.recurrenceFrequency || 'Bulanan';
    if (
      payload.recurrenceFrequency === 'Tersuai' &&
      input.customIntervalDays !== '' &&
      input.customIntervalDays !== undefined
    ) {
      payload.customIntervalDays = Math.max(
        1,
        Math.min(3650, Math.round(Number(input.customIntervalDays) || 30))
      );
    } else {
      payload.customIntervalDays = deleteField();
    }
  } else {
    payload.recurrenceFrequency = deleteField();
    payload.customIntervalDays = deleteField();
  }

  try {
    await updateDoc(doc(db, 'paymentRecords', record.id), payload);

    await addDoc(collection(db, 'auditLogs'), {
      familyId: family.id,
      superAdminUids: [family.ownerUid],
      actorUid: actor.uid,
      actorUserId: actor.userId,
      action: 'KEMASKINI_REKOD_PEMBAYARAN',
      targetCollection: 'paymentRecords',
      targetId: record.id,
      details: `${record.paymentId}: ${input.paymentName.trim()} (${input.status}, RM ${amount.toFixed(2)})`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
    });

    return { uploadWarning };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `paymentRecords/${record.id}`);
  }
}

export async function quickUpdatePaymentStatus(
  record: PaymentRecord,
  family: Family,
  actor: UserProfile,
  nextStatus: PaymentStatus,
  extras?: {
    paymentDate?: string;
    paidAmount?: number;
    paymentMethod?: PaymentMethodBill;
    paidByUserId?: string;
  }
): Promise<void> {
  const todayStr = toISODate(new Date());
  const payload: Record<string, unknown> = {
    status: nextStatus,
    updatedAt: serverTimestamp(),
  };

  if (extras?.paymentMethod) {
    payload.paymentMethod = extras.paymentMethod;
  }
  if (extras?.paidByUserId) {
    payload.paidByUserId = extras.paidByUserId.trim().slice(0, 40);
  }

  if (nextStatus === 'Sudah Bayar') {
    payload.paymentDate = extras?.paymentDate || record.paymentDate || todayStr;
    payload.paidAmount = extras?.paidAmount ?? record.amount;
    if (!extras?.paidByUserId && !record.paidByUserId) {
      payload.paidByUserId = actor.userId;
    }
  } else if (nextStatus === 'Separa Bayar') {
    payload.paymentDate = extras?.paymentDate || record.paymentDate || todayStr;
    if (extras?.paidAmount !== undefined) {
      payload.paidAmount = Math.max(0, Math.round(extras.paidAmount * 100) / 100);
    }
  } else {
    payload.paymentDate = deleteField();
    payload.paidAmount = deleteField();
  }

  try {
    await updateDoc(doc(db, 'paymentRecords', record.id), payload);

    await addDoc(collection(db, 'auditLogs'), {
      familyId: family.id,
      superAdminUids: [family.ownerUid],
      actorUid: actor.uid,
      actorUserId: actor.userId,
      action: 'KEMASKINI_STATUS_PEMBAYARAN',
      targetCollection: 'paymentRecords',
      targetId: record.id,
      details: `${record.paymentId} (${record.paymentName}) ditukar kepada "${nextStatus}".`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `paymentRecords/${record.id}`);
  }
}

export async function softDeletePaymentRecord(
  record: PaymentRecord,
  family: Family,
  actor: UserProfile
): Promise<void> {
  const path = `paymentRecords/${record.id}`;
  try {
    await updateDoc(doc(db, 'paymentRecords', record.id), {
      isDeleted: true,
      deletedAt: serverTimestamp(),
      deletedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });

    await addDoc(collection(db, 'auditLogs'), {
      familyId: family.id,
      superAdminUids: [family.ownerUid],
      actorUid: actor.uid,
      actorUserId: actor.userId,
      action: 'PADAM_REKOD_PEMBAYARAN',
      targetCollection: 'paymentRecords',
      targetId: record.id,
      details: `${record.paymentId}: ${record.paymentName} dipadam secara lembut (soft delete).`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function generateNextRecurringPayment(
  source: PaymentRecord,
  family: Family,
  actor: UserProfile,
  existingRecords: PaymentRecord[]
): Promise<{ created: boolean; reason?: string; newPaymentId?: string }> {
  if (!source.isRecurring) {
    return { created: false, reason: 'Rekod ini bukan pembayaran berulang.' };
  }

  const { nextDueDate, nextBillingMonth, nextBillDate } = computeNextRecurrenceDates({
    dueDate: source.dueDate,
    billingMonth: source.billingMonth,
    billDate: source.billDate,
    frequency: source.recurrenceFrequency,
    customIntervalDays: source.customIntervalDays,
  });

  const duplicate = findDuplicatePaymentRecord(existingRecords, {
    paymentName: source.paymentName,
    provider: source.provider,
    accountNumber: source.accountNumber,
    billingMonth: nextBillingMonth,
    dueDate: nextDueDate,
    isRecurring: true,
    recurrenceFrequency: source.recurrenceFrequency,
  });

  if (duplicate) {
    return {
      created: false,
      reason: `Rekod bagi tempoh ${nextBillingMonth} (akhir ${nextDueDate}) sudah wujud (${duplicate.paymentId}).`,
    };
  }

  // Pastikan rekod yang dijana NEVER dianggap Sudah Bayar
  const res = await createPaymentRecord(family, actor, {
    assetId: source.assetId || '',
    paymentName: source.paymentName,
    category: source.category,
    subcategory: source.subcategory,
    provider: source.provider,
    accountNumber: source.accountNumber || '',
    billingMonth: nextBillingMonth,
    amount: source.amount,
    billDate: nextBillDate || '',
    dueDate: nextDueDate,
    paymentDate: '',
    status: 'Belum Bayar',
    paymentMethod: source.paymentMethod,
    paidByUserId: source.paidByUserId || actor.userId,
    notes: source.notes || '',
    isRecurring: true,
    recurrenceFrequency: source.recurrenceFrequency || 'Bulanan',
    customIntervalDays: source.customIntervalDays,
    recurrenceParentId: source.recurrenceParentId || source.id,
  });

  return { created: true, newPaymentId: res.paymentId };
}
