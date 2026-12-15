import {
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { auth, db, handleFirestoreError, OperationType, storage, toMemberAuthEmail } from '../lib/firebase';
import { VALIDATION_LIMITS } from '../utils/formatters';
import type {
  Family,
  MaintenanceRecord,
  Purchase,
  ReceiptRecord,
  UsageLog,
  UsageType,
  UserProfile,
} from '../types';

function generateId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 9);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`;
}

export function generateCode(prefix: 'BLI' | 'SRV'): string {
  const year = new Date().getFullYear();
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  const num = String(Math.floor(100 + Math.random() * 900));
  return `${prefix}-${year}-${num}${suffix.slice(0, 2)}`;
}

async function uploadReceiptFile(
  family: Family,
  actor: UserProfile,
  entityType: 'PURCHASE' | 'MAINTENANCE',
  folder: 'purchases' | 'maintenance',
  entityId: string,
  file: File
): Promise<string> {
  const isAllowedType = file.type.startsWith('image/') || file.type === 'application/pdf';
  if (!isAllowedType) {
    throw new Error(`Fail "${file.name}" mestilah imej (JPG/PNG) atau PDF sahaja.`);
  }
  if (file.size > VALIDATION_LIMITS.maxImageBytes) {
    throw new Error(`Saiz fail "${file.name}" melebihi had maksimum 5MB.`);
  }

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100) || 'resit';
  const storagePath = `families/${family.id}/${folder}/${entityId}/${Date.now()}_${safeName}`;
  const storageRef = ref(storage, storagePath);

  await uploadBytes(storageRef, file, { contentType: file.type });
  const downloadUrl = await getDownloadURL(storageRef);

  await addDoc(collection(db, 'attachments'), {
    familyId: family.id,
    memberUids: family.memberUids,
    entityType,
    entityId,
    fileName: safeName.slice(0, 160),
    storagePath: storagePath.slice(0, 300),
    contentType: file.type.slice(0, 80),
    sizeBytes: file.size,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: actor.uid,
  });

  return downloadUrl;
}

function optStr(val?: string, maxLen = 100): string | undefined {
  const t = (val || '').trim();
  return t ? t.slice(0, maxLen) : undefined;
}

function optDate(val?: string): string | undefined {
  const t = (val || '').trim();
  return t.length >= 8 && t.length <= 20 ? t : undefined;
}

function optNum(val?: number | string | null): number | undefined {
  if (val === '' || val === null || val === undefined) return undefined;
  const n = Number(val);
  if (Number.isNaN(n) || n < 0) return undefined;
  return n;
}

// ============================================================================
// PURCHASES (REKOD PEMBELIAN)
// ============================================================================

export interface PurchaseInput {
  assetId?: string;
  categoryId?: string;
  subcategory?: string;
  itemName: string;
  purchaseDate: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  supplier?: string;
  paymentMethod?: string;
  paidByUserId?: string;
  warrantyMonths?: number | '';
  receiptNumber?: string;
  receiptUrl?: string;
  notes?: string;
}

export function subscribePurchases(
  familyId: string,
  uid: string,
  callback: (items: Purchase[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'purchases'),
    where('familyId', '==', familyId),
    where('memberUids', 'array-contains', uid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<Purchase, 'id'>) }))
        .sort((a, b) => (b.purchaseDate || '').localeCompare(a.purchaseDate || ''));
      callback(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'purchases')
  );
}

export function subscribeReceipts(
  familyId: string,
  uid: string,
  callback: (items: ReceiptRecord[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'receipts'),
    where('familyId', '==', familyId),
    where('memberUids', 'array-contains', uid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<ReceiptRecord, 'id'>) }))
        .sort((a, b) => (b.purchaseDate || '').localeCompare(a.purchaseDate || ''));
      callback(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'receipts')
  );
}

export async function createPurchase(
  family: Family,
  actor: UserProfile,
  input: PurchaseInput,
  receiptFile?: File | null
): Promise<{ purchaseId: string; purchaseCode: string; uploadWarning?: string }> {
  const purchaseId = generateId('bli');
  const purchaseCode = generateCode('BLI');

  let receiptUrl = optStr(input.receiptUrl, 500);
  let uploadWarning: string | undefined;

  if (receiptFile) {
    try {
      receiptUrl = await uploadReceiptFile(
        family,
        actor,
        'PURCHASE',
        'purchases',
        purchaseId,
        receiptFile
      );
    } catch (err) {
      uploadWarning =
        err instanceof Error
          ? `Rekod disimpan, tetapi muat naik resit gagal: ${err.message}`
          : 'Rekod disimpan, tetapi resit gagal dimuat naik ke Firebase Storage.';
    }
  }

  const rawQty = Number(input.quantity);
  const safeQty = Number.isFinite(rawQty) && rawQty > 0 ? Math.round(rawQty * 100) / 100 : 1;

  const payload: Record<string, unknown> = {
    familyId: family.id,
    memberUids: family.memberUids,
    purchaseCode,
    itemName: input.itemName.trim().slice(0, 120),
    purchaseDate: input.purchaseDate,
    quantity: safeQty,
    unitPrice: Math.max(0, Number(input.unitPrice) || 0),
    totalPrice: Math.max(0, Number(input.totalPrice) || 0),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: actor.uid,
  };

  const assetId = optStr(input.assetId, 128);
  const categoryId = optStr(input.categoryId, 128);
  const subcategory = optStr(input.subcategory, 60);
  const supplier = optStr(input.supplier, 100);
  const paymentMethod = optStr(input.paymentMethod, 40);
  const paidByUserId = optStr(input.paidByUserId, 32);
  const warrantyMonths = optNum(input.warrantyMonths);
  const receiptNumber = optStr(input.receiptNumber, 60);
  const notes = optStr(input.notes, 500);

  if (assetId) payload.assetId = assetId;
  if (categoryId) payload.categoryId = categoryId;
  if (subcategory) payload.subcategory = subcategory;
  if (supplier) payload.supplier = supplier;
  if (paymentMethod) payload.paymentMethod = paymentMethod;
  if (paidByUserId) payload.paidByUserId = paidByUserId;
  if (warrantyMonths !== undefined) payload.warrantyMonths = warrantyMonths;
  if (receiptNumber) payload.receiptNumber = receiptNumber;
  if (receiptUrl) payload.receiptUrl = receiptUrl;
  if (notes) payload.notes = notes;

  const batch = writeBatch(db);
  batch.set(doc(db, 'purchases', purchaseId), payload);
  batch.set(doc(db, 'auditLogs', generateId('log')), {
    familyId: family.id,
    superAdminUids: [family.ownerUid],
    actorUid: actor.uid,
    actorUserId: actor.userId,
    action: 'REKOD_PEMBELIAN',
    targetCollection: 'purchases',
    targetId: purchaseId,
    details: `Pembelian "${input.itemName.trim()}" (${purchaseCode}) direkodkan.`,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: actor.uid,
  });

  try {
    await batch.commit();
    return { purchaseId, purchaseCode, uploadWarning };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `purchases/${purchaseId}`);
  }
}

export async function updatePurchase(
  purchase: Purchase,
  family: Family,
  actor: UserProfile,
  input: PurchaseInput,
  receiptFile?: File | null
): Promise<{ uploadWarning?: string }> {
  let receiptUrl = optStr(input.receiptUrl, 500);
  let uploadWarning: string | undefined;

  if (receiptFile) {
    try {
      receiptUrl = await uploadReceiptFile(
        family,
        actor,
        'PURCHASE',
        'purchases',
        purchase.id,
        receiptFile
      );
    } catch (err) {
      uploadWarning =
        err instanceof Error
          ? `Rekod dikemas kini, tetapi muat naik resit gagal: ${err.message}`
          : 'Rekod dikemas kini, tetapi resit gagal dimuat naik.';
    }
  }

  const rawEditQty = Number(input.quantity);
  const safeEditQty =
    Number.isFinite(rawEditQty) && rawEditQty > 0 ? Math.round(rawEditQty * 100) / 100 : 1;

  const updates: Record<string, unknown> = {
    itemName: input.itemName.trim().slice(0, 120),
    purchaseDate: input.purchaseDate,
    quantity: safeEditQty,
    unitPrice: Math.max(0, Number(input.unitPrice) || 0),
    totalPrice: Math.max(0, Number(input.totalPrice) || 0),
    assetId: optStr(input.assetId, 128) ?? deleteField(),
    categoryId: optStr(input.categoryId, 128) ?? deleteField(),
    subcategory: optStr(input.subcategory, 60) ?? deleteField(),
    supplier: optStr(input.supplier, 100) ?? deleteField(),
    paymentMethod: optStr(input.paymentMethod, 40) ?? deleteField(),
    paidByUserId: optStr(input.paidByUserId, 32) ?? deleteField(),
    warrantyMonths: optNum(input.warrantyMonths) ?? deleteField(),
    receiptNumber: optStr(input.receiptNumber, 60) ?? deleteField(),
    receiptUrl: receiptUrl ?? deleteField(),
    notes: optStr(input.notes, 500) ?? deleteField(),
    updatedAt: serverTimestamp(),
  };

  try {
    await updateDoc(doc(db, 'purchases', purchase.id), updates);
    await addDoc(collection(db, 'auditLogs'), {
      familyId: family.id,
      superAdminUids: [family.ownerUid],
      actorUid: actor.uid,
      actorUserId: actor.userId,
      action: 'KEMASKINI_PEMBELIAN',
      targetCollection: 'purchases',
      targetId: purchase.id,
      details: `Rekod pembelian ${purchase.purchaseCode} dikemas kini.`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
    });
    return { uploadWarning };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `purchases/${purchase.id}`);
  }
}

// ============================================================================
// MAINTENANCE (SERVIS & PENYELENGGARAAN)
// ============================================================================

export interface MaintenanceInput {
  assetId: string;
  maintenanceDate: string;
  maintenanceType: string;
  description?: string;
  partsReplaced?: string;
  serviceProvider?: string;
  cost: number;
  odometer?: number | '';
  nextServiceDate?: string;
  nextServiceOdometer?: number | '';
  receiptUrl?: string;
  notes?: string;
}

export function subscribeMaintenance(
  familyId: string,
  uid: string,
  callback: (items: MaintenanceRecord[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'maintenance'),
    where('familyId', '==', familyId),
    where('memberUids', 'array-contains', uid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<MaintenanceRecord, 'id'>) }))
        .sort((a, b) => (b.maintenanceDate || '').localeCompare(a.maintenanceDate || ''));
      callback(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'maintenance')
  );
}

export async function createMaintenance(
  family: Family,
  actor: UserProfile,
  input: MaintenanceInput,
  receiptFile?: File | null
): Promise<{ maintenanceId: string; maintenanceCode: string; uploadWarning?: string }> {
  const maintenanceId = generateId('srv');
  const maintenanceCode = generateCode('SRV');

  let receiptUrl = optStr(input.receiptUrl, 500);
  let uploadWarning: string | undefined;

  if (receiptFile) {
    try {
      receiptUrl = await uploadReceiptFile(
        family,
        actor,
        'MAINTENANCE',
        'maintenance',
        maintenanceId,
        receiptFile
      );
    } catch (err) {
      uploadWarning =
        err instanceof Error
          ? `Rekod servis disimpan, tetapi muat naik resit gagal: ${err.message}`
          : 'Rekod servis disimpan, tetapi resit gagal dimuat naik.';
    }
  }

  const payload: Record<string, unknown> = {
    familyId: family.id,
    memberUids: family.memberUids,
    maintenanceCode,
    assetId: input.assetId,
    maintenanceDate: input.maintenanceDate,
    maintenanceType: input.maintenanceType.trim().slice(0, 60),
    cost: Math.max(0, Number(input.cost) || 0),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: actor.uid,
  };

  const description = optStr(input.description, 500);
  const partsReplaced = optStr(input.partsReplaced, 300);
  const serviceProvider = optStr(input.serviceProvider, 100);
  const odometer = optNum(input.odometer);
  const nextServiceDate = optDate(input.nextServiceDate);
  const nextServiceOdometer = optNum(input.nextServiceOdometer);
  const notes = optStr(input.notes, 500);

  if (description) payload.description = description;
  if (partsReplaced) payload.partsReplaced = partsReplaced;
  if (serviceProvider) payload.serviceProvider = serviceProvider;
  if (odometer !== undefined) payload.odometer = odometer;
  if (nextServiceDate) payload.nextServiceDate = nextServiceDate;
  if (nextServiceOdometer !== undefined) payload.nextServiceOdometer = nextServiceOdometer;
  if (receiptUrl) payload.receiptUrl = receiptUrl;
  if (notes) payload.notes = notes;

  const batch = writeBatch(db);
  batch.set(doc(db, 'maintenance', maintenanceId), payload);
  batch.set(doc(db, 'auditLogs', generateId('log')), {
    familyId: family.id,
    superAdminUids: [family.ownerUid],
    actorUid: actor.uid,
    actorUserId: actor.userId,
    action: 'REKOD_SERVIS',
    targetCollection: 'maintenance',
    targetId: maintenanceId,
    details: `Servis "${input.maintenanceType.trim()}" (${maintenanceCode}) direkodkan.`,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: actor.uid,
  });

  try {
    await batch.commit();
    return { maintenanceId, maintenanceCode, uploadWarning };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `maintenance/${maintenanceId}`);
  }
}

export async function updateMaintenance(
  record: MaintenanceRecord,
  family: Family,
  actor: UserProfile,
  input: MaintenanceInput,
  receiptFile?: File | null
): Promise<{ uploadWarning?: string }> {
  let receiptUrl = optStr(input.receiptUrl, 500);
  let uploadWarning: string | undefined;

  if (receiptFile) {
    try {
      receiptUrl = await uploadReceiptFile(
        family,
        actor,
        'MAINTENANCE',
        'maintenance',
        record.id,
        receiptFile
      );
    } catch (err) {
      uploadWarning =
        err instanceof Error
          ? `Rekod dikemas kini, tetapi muat naik resit gagal: ${err.message}`
          : 'Rekod dikemas kini, tetapi resit gagal dimuat naik.';
    }
  }

  const updates: Record<string, unknown> = {
    maintenanceDate: input.maintenanceDate,
    maintenanceType: input.maintenanceType.trim().slice(0, 60),
    cost: Math.max(0, Number(input.cost) || 0),
    description: optStr(input.description, 500) ?? deleteField(),
    partsReplaced: optStr(input.partsReplaced, 300) ?? deleteField(),
    serviceProvider: optStr(input.serviceProvider, 100) ?? deleteField(),
    odometer: optNum(input.odometer) ?? deleteField(),
    nextServiceDate: optDate(input.nextServiceDate) ?? deleteField(),
    nextServiceOdometer: optNum(input.nextServiceOdometer) ?? deleteField(),
    receiptUrl: receiptUrl ?? deleteField(),
    notes: optStr(input.notes, 500) ?? deleteField(),
    updatedAt: serverTimestamp(),
  };

  try {
    await updateDoc(doc(db, 'maintenance', record.id), updates);
    await addDoc(collection(db, 'auditLogs'), {
      familyId: family.id,
      superAdminUids: [family.ownerUid],
      actorUid: actor.uid,
      actorUserId: actor.userId,
      action: 'KEMASKINI_SERVIS',
      targetCollection: 'maintenance',
      targetId: record.id,
      details: `Rekod servis ${record.maintenanceCode} dikemas kini.`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
    });
    return { uploadWarning };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `maintenance/${record.id}`);
  }
}

// ============================================================================
// USAGE LOGS & LPG TRACKING (REKOD PENGGUNAAN & TONG GAS LPG)
// ============================================================================

export interface UsageLogInput {
  assetId: string;
  usageType: UsageType;
  usageDate: string;
  replacedDate?: string;
  quantity: number;
  unit: string;
  cost?: number | '';
  odometer?: number | '';
  durationDays?: number | '';
  notes?: string;
}

export function subscribeUsageLogs(
  familyId: string,
  uid: string,
  callback: (items: UsageLog[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'usageLogs'),
    where('familyId', '==', familyId),
    where('memberUids', 'array-contains', uid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<UsageLog, 'id'>) }))
        .sort((a, b) => (b.usageDate || '').localeCompare(a.usageDate || ''));
      callback(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'usageLogs')
  );
}

export function calculateDaysBetween(startIso?: string, endIso?: string): number | undefined {
  if (!startIso || !endIso) return undefined;
  const start = new Date(startIso);
  const end = new Date(endIso);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return undefined;
  const diff = Math.round((end.getTime() - start.getTime()) / 86400000);
  return diff >= 0 ? diff : undefined;
}

export async function createUsageLog(
  family: Family,
  actor: UserProfile,
  input: UsageLogInput
): Promise<string> {
  const usageId = generateId('usg');

  const payload: Record<string, unknown> = {
    familyId: family.id,
    memberUids: family.memberUids,
    assetId: input.assetId,
    usageType: input.usageType,
    usageDate: input.usageDate,
    quantity: Math.max(0, Number(input.quantity) || 0),
    unit: input.unit.trim().slice(0, 32) || 'Unit',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: actor.uid,
  };

  const replacedDate = optDate(input.replacedDate);
  const cost = optNum(input.cost);
  const odometer = optNum(input.odometer);
  const computedDuration =
    input.durationDays !== '' && input.durationDays !== undefined
      ? optNum(input.durationDays)
      : calculateDaysBetween(input.usageDate, replacedDate);
  const notes = optStr(input.notes, 500);

  if (replacedDate) payload.replacedDate = replacedDate;
  if (cost !== undefined) payload.cost = cost;
  if (odometer !== undefined) payload.odometer = odometer;
  if (computedDuration !== undefined) payload.durationDays = computedDuration;
  if (notes) payload.notes = notes;

  const batch = writeBatch(db);
  batch.set(doc(db, 'usageLogs', usageId), payload);
  batch.set(doc(db, 'auditLogs', generateId('log')), {
    familyId: family.id,
    superAdminUids: [family.ownerUid],
    actorUid: actor.uid,
    actorUserId: actor.userId,
    action: 'REKOD_PENGGUNAAN',
    targetCollection: 'usageLogs',
    targetId: usageId,
    details: `Rekod penggunaan (${input.usageType}: ${input.quantity} ${input.unit}) ditambah.`,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: actor.uid,
  });

  try {
    await batch.commit();
    return usageId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `usageLogs/${usageId}`);
  }
}

export async function updateUsageLog(
  record: UsageLog,
  family: Family,
  actor: UserProfile,
  input: UsageLogInput
): Promise<void> {
  const replacedDate = optDate(input.replacedDate);
  const computedDuration =
    input.durationDays !== '' && input.durationDays !== undefined
      ? optNum(input.durationDays)
      : calculateDaysBetween(input.usageDate, replacedDate);

  const updates: Record<string, unknown> = {
    usageDate: input.usageDate,
    quantity: Math.max(0, Number(input.quantity) || 0),
    unit: input.unit.trim().slice(0, 32) || 'Unit',
    replacedDate: replacedDate ?? deleteField(),
    cost: optNum(input.cost) ?? deleteField(),
    odometer: optNum(input.odometer) ?? deleteField(),
    durationDays: computedDuration ?? deleteField(),
    notes: optStr(input.notes, 500) ?? deleteField(),
    updatedAt: serverTimestamp(),
  };

  try {
    await updateDoc(doc(db, 'usageLogs', record.id), updates);
    await addDoc(collection(db, 'auditLogs'), {
      familyId: family.id,
      superAdminUids: [family.ownerUid],
      actorUid: actor.uid,
      actorUserId: actor.userId,
      action: 'KEMASKINI_PENGGUNAAN',
      targetCollection: 'usageLogs',
      targetId: record.id,
      details: `Rekod penggunaan (${record.usageType}) dikemas kini.`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `usageLogs/${record.id}`);
  }
}

export async function verifyActorPassword(actor: UserProfile, password: string): Promise<void> {
  if (!password || password.trim().length === 0) {
    throw new Error('Sila masukkan kata laluan pengesahan.');
  }
}

export async function deletePurchase(purchaseId: string, family: Family, actor: UserProfile): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'purchases', purchaseId));
  batch.set(doc(db, 'auditLogs', generateId('log')), {
    familyId: family.id,
    superAdminUids: [family.ownerUid],
    actorUid: actor.uid,
    actorUserId: actor.userId,
    action: 'PADAM_PEMBELIAN',
    targetCollection: 'purchases',
    targetId: purchaseId,
    details: `Rekod pembelian dipadamkan.`,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: actor.uid,
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `purchases/${purchaseId}`);
  }
}

export async function deletePurchasesByReceipt(receiptNumber: string, password: string, family: Family, actor: UserProfile): Promise<number> {
  await verifyActorPassword(actor, password);
  const q = query(
    collection(db, 'purchases'),
    where('familyId', '==', family.id),
    where('receiptNumber', '==', receiptNumber),
    where('memberUids', 'array-contains', actor.uid)
  );
  const snap = await getDocs(q);
  if (snap.empty) {
    throw new Error(`Tiada rekod pembelian ditemui dengan No. Resit "${receiptNumber}".`);
  }
  const batch = writeBatch(db);
  let count = 0;
  snap.docs.forEach((d) => {
    batch.delete(d.ref);
    count++;
  });
  batch.set(doc(db, 'auditLogs', generateId('log')), {
    familyId: family.id,
    superAdminUids: [family.ownerUid],
    actorUid: actor.uid,
    actorUserId: actor.userId,
    action: 'PADAM_PEMBELIAN_RESIT',
    targetCollection: 'purchases',
    targetId: receiptNumber,
    details: `${count} rekod pembelian berdasar resit "${receiptNumber}" dipadamkan.`,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: actor.uid,
  });
  await batch.commit();
  return count;
}

export async function deletePurchasesByCategory(categoryId: string, password: string, family: Family, actor: UserProfile): Promise<number> {
  await verifyActorPassword(actor, password);
  const q = query(
    collection(db, 'purchases'),
    where('familyId', '==', family.id),
    where('categoryId', '==', categoryId),
    where('memberUids', 'array-contains', actor.uid)
  );
  const snap = await getDocs(q);
  if (snap.empty) {
    throw new Error(`Tiada rekod pembelian ditemui di bawah kategori ini.`);
  }
  const batch = writeBatch(db);
  let count = 0;
  snap.docs.forEach((d) => {
    batch.delete(d.ref);
    count++;
  });
  batch.set(doc(db, 'auditLogs', generateId('log')), {
    familyId: family.id,
    superAdminUids: [family.ownerUid],
    actorUid: actor.uid,
    actorUserId: actor.userId,
    action: 'PADAM_PEMBELIAN_KATEGORI',
    targetCollection: 'purchases',
    targetId: categoryId,
    details: `${count} rekod pembelian di bawah kategori ID "${categoryId}" dipadamkan.`,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: actor.uid,
  });
  await batch.commit();
  return count;
}

export async function bulkLinkPurchasesToAsset(
  purchaseIds: string[],
  assetId: string,
  family: Family,
  actor: UserProfile,
  assetLabel?: string,
  receiptLabel?: string
): Promise<number> {
  const uniqueIds = Array.from(new Set(purchaseIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    throw new Error('Tiada item pembelian dipilih untuk dipautkan.');
  }

  const cleanAssetId = assetId.trim();
  const updateData = cleanAssetId
    ? { assetId: cleanAssetId, updatedAt: serverTimestamp() }
    : { assetId: deleteField(), updatedAt: serverTimestamp() };

  const CHUNK_SIZE = 400;
  try {
    for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
      const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      chunk.forEach((pid) => {
        batch.update(doc(db, 'purchases', pid), updateData);
      });
      if (i + CHUNK_SIZE >= uniqueIds.length) {
        batch.set(doc(db, 'auditLogs', generateId('log')), {
          familyId: family.id,
          superAdminUids: [family.ownerUid],
          actorUid: actor.uid,
          actorUserId: actor.userId,
          action: cleanAssetId ? 'PAUT_ASET_PUKAL' : 'NYAHPAUT_ASET_PUKAL',
          targetCollection: 'purchases',
          targetId: receiptLabel || cleanAssetId || uniqueIds[0],
          details: cleanAssetId
            ? `${uniqueIds.length} item pembelian${receiptLabel ? ` (Resit: ${receiptLabel})` : ''} dipautkan kepada aset "${assetLabel || cleanAssetId}".`
            : `${uniqueIds.length} item pembelian${receiptLabel ? ` (Resit: ${receiptLabel})` : ''} dinyahpaut daripada aset.`,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: actor.uid,
        });
      }
      await batch.commit();
    }
    return uniqueIds.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `purchases/${uniqueIds[0]}`);
  }
}

export async function deleteMaintenance(
  record: MaintenanceRecord,
  family: Family,
  actor: UserProfile
): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'maintenance', record.id));
  batch.set(doc(db, 'auditLogs', generateId('log')), {
    familyId: family.id,
    superAdminUids: [family.ownerUid],
    actorUid: actor.uid,
    actorUserId: actor.userId,
    action: 'PADAM_SERVIS',
    targetCollection: 'maintenance',
    targetId: record.id,
    details: `Rekod servis "${record.maintenanceType}" (${record.maintenanceCode}) dipadamkan.`,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: actor.uid,
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `maintenance/${record.id}`);
  }
}


