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
import { VALIDATION_LIMITS } from '../utils/formatters';
import type {
  Asset,
  AssetStatus,
  Family,
  MaintenanceRecord,
  PaymentRecord,
  Purchase,
  UsageLog,
  UserProfile,
} from '../types';

export interface AssetInput {
  name: string;
  categoryId: string;
  categoryName: string;
  subcategory?: string;
  brand?: string;
  model?: string;
  serialNumber?: string;
  purchaseDate?: string;
  purchasePrice: number;
  warrantyStartDate?: string;
  warrantyExpiryDate?: string;
  supplier?: string;
  location?: string;
  ownerName?: string;
  description?: string;
  notes?: string;
  status: AssetStatus;
  photoUrls?: string[];
}

export interface AttachmentRecord {
  id: string;
  familyId: string;
  entityType: 'ASSET' | 'PURCHASE' | 'MAINTENANCE';
  entityId: string;
  fileName: string;
  storagePath: string;
  contentType?: string;
  sizeBytes?: number;
  createdBy: string;
}

function generateId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 9);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`;
}

export function generateAssetCode(): string {
  const year = new Date().getFullYear();
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  const num = String(Math.floor(100 + Math.random() * 900));
  return `AST-${year}-${num}${suffix.slice(0, 2)}`;
}

export function subscribeAssets(
  familyId: string,
  uid: string,
  callback: (assets: Asset[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'assets'),
    where('familyId', '==', familyId),
    where('memberUids', 'array-contains', uid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<Asset, 'id'>),
      }));
      callback(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'assets')
  );
}

export function subscribeSingleAsset(
  assetId: string,
  callback: (asset: Asset | null) => void
): Unsubscribe {
  const path = `assets/${assetId}`;
  return onSnapshot(
    doc(db, 'assets', assetId),
    (snap) => {
      if (!snap.exists()) {
        callback(null);
        return;
      }
      callback({ id: snap.id, ...(snap.data() as Omit<Asset, 'id'>) });
    },
    (error) => handleFirestoreError(error, OperationType.GET, path)
  );
}

export function subscribeAssetHistory(
  familyId: string,
  uid: string,
  assetId: string,
  handlers: {
    onPurchases: (items: Purchase[]) => void;
    onMaintenance: (items: MaintenanceRecord[]) => void;
    onUsageLogs: (items: UsageLog[]) => void;
    onAttachments: (items: AttachmentRecord[]) => void;
    onPayments?: (items: PaymentRecord[]) => void;
  }
): () => void {
  const unsubs: Unsubscribe[] = [];

  const qPurchases = query(
    collection(db, 'purchases'),
    where('familyId', '==', familyId),
    where('memberUids', 'array-contains', uid),
    where('assetId', '==', assetId)
  );
  unsubs.push(
    onSnapshot(
      qPurchases,
      (snap) => {
        handlers.onPurchases(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Purchase, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'purchases')
    )
  );

  const qMaint = query(
    collection(db, 'maintenance'),
    where('familyId', '==', familyId),
    where('memberUids', 'array-contains', uid),
    where('assetId', '==', assetId)
  );
  unsubs.push(
    onSnapshot(
      qMaint,
      (snap) => {
        handlers.onMaintenance(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MaintenanceRecord, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'maintenance')
    )
  );

  const qUsage = query(
    collection(db, 'usageLogs'),
    where('familyId', '==', familyId),
    where('memberUids', 'array-contains', uid),
    where('assetId', '==', assetId)
  );
  unsubs.push(
    onSnapshot(
      qUsage,
      (snap) => {
        handlers.onUsageLogs(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<UsageLog, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'usageLogs')
    )
  );

  const qAttach = query(
    collection(db, 'attachments'),
    where('familyId', '==', familyId),
    where('memberUids', 'array-contains', uid),
    where('entityType', '==', 'ASSET'),
    where('entityId', '==', assetId)
  );
  unsubs.push(
    onSnapshot(
      qAttach,
      (snap) => {
        handlers.onAttachments(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AttachmentRecord, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'attachments')
    )
  );

  if (handlers.onPayments) {
    const qPayments = query(
      collection(db, 'paymentRecords'),
      where('familyId', '==', familyId),
      where('memberUids', 'array-contains', uid),
      where('assetId', '==', assetId),
      limit(200)
    );
    unsubs.push(
      onSnapshot(
        qPayments,
        (snap) => {
          const items = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<PaymentRecord, 'id'>) }))
            .filter((r) => !r.isDeleted);
          handlers.onPayments?.(items);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'paymentRecords')
      )
    );
  }

  return () => unsubs.forEach((u) => u());
}

export async function uploadAssetImages(
  family: Family,
  actor: UserProfile,
  assetId: string,
  files: File[]
): Promise<string[]> {
  const uploadedUrls: string[] = [];

  for (const file of files) {
    if (!file.type.startsWith('image/')) {
      throw new Error(`Fail "${file.name}" bukan format gambar yang disokong.`);
    }
    if (file.size > VALIDATION_LIMITS.maxImageBytes) {
      throw new Error(`Saiz fail "${file.name}" melebihi had maksimum 5MB.`);
    }

    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100) || 'foto.jpg';
    const storagePath = `families/${family.id}/assets/${assetId}/${Date.now()}_${safeName}`;
    const storageRef = ref(storage, storagePath);

    await uploadBytes(storageRef, file, { contentType: file.type });
    const downloadUrl = await getDownloadURL(storageRef);
    uploadedUrls.push(downloadUrl);

    await addDoc(collection(db, 'attachments'), {
      familyId: family.id,
      memberUids: family.memberUids,
      entityType: 'ASSET',
      entityId: assetId,
      fileName: safeName.slice(0, 160),
      storagePath: storagePath.slice(0, 300),
      contentType: file.type.slice(0, 80),
      sizeBytes: file.size,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
    });
  }

  return uploadedUrls;
}

function buildOptionalString(val?: string, maxLen = 100): string | undefined {
  const trimmed = (val || '').trim();
  return trimmed ? trimmed.slice(0, maxLen) : undefined;
}

function buildOptionalDate(val?: string): string | undefined {
  const trimmed = (val || '').trim();
  return trimmed.length >= 8 && trimmed.length <= 20 ? trimmed : undefined;
}

export async function createAsset(
  family: Family,
  actor: UserProfile,
  input: AssetInput,
  newImageFiles: File[] = []
): Promise<{ assetId: string; assetCode: string; uploadWarning?: string }> {
  const assetId = generateId('ast');
  const assetCode = generateAssetCode();

  let uploadedUrls: string[] = [];
  let uploadWarning: string | undefined;

  if (newImageFiles.length > 0) {
    try {
      uploadedUrls = await uploadAssetImages(family, actor, assetId, newImageFiles);
    } catch (err) {
      uploadWarning =
        err instanceof Error
          ? `Aset disimpan, tetapi muat naik gambar gagal: ${err.message}`
          : 'Aset disimpan, tetapi gambar gagal dimuat naik ke Firebase Storage.';
    }
  }

  const allPhotos = [...(input.photoUrls || []), ...uploadedUrls].slice(
    0,
    VALIDATION_LIMITS.assetMaxPhotos
  );

  const payload: Record<string, unknown> = {
    familyId: family.id,
    memberUids: family.memberUids,
    assetCode,
    name: input.name.trim().slice(0, VALIDATION_LIMITS.assetNameMax),
    categoryId: input.categoryId,
    categoryName: input.categoryName.trim().slice(0, VALIDATION_LIMITS.categoryNameMax),
    purchasePrice: Math.max(0, Number(input.purchasePrice) || 0),
    status: input.status,
    photoUrls: allPhotos,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: actor.uid,
  };

  const optFields: Array<[string, string | undefined]> = [
    ['subcategory', buildOptionalString(input.subcategory, 60)],
    ['brand', buildOptionalString(input.brand, VALIDATION_LIMITS.assetBrandMax)],
    ['model', buildOptionalString(input.model, VALIDATION_LIMITS.assetModelMax)],
    ['serialNumber', buildOptionalString(input.serialNumber, VALIDATION_LIMITS.assetSerialMax)],
    ['purchaseDate', buildOptionalDate(input.purchaseDate)],
    ['warrantyStartDate', buildOptionalDate(input.warrantyStartDate)],
    ['warrantyExpiryDate', buildOptionalDate(input.warrantyExpiryDate)],
    ['supplier', buildOptionalString(input.supplier, VALIDATION_LIMITS.assetSupplierMax)],
    ['location', buildOptionalString(input.location, VALIDATION_LIMITS.assetLocationMax)],
    ['ownerName', buildOptionalString(input.ownerName, VALIDATION_LIMITS.assetOwnerMax)],
    ['description', buildOptionalString(input.description, VALIDATION_LIMITS.assetDescMax)],
    ['notes', buildOptionalString(input.notes, VALIDATION_LIMITS.assetNotesMax)],
  ];

  for (const [k, v] of optFields) {
    if (v !== undefined) payload[k] = v;
  }

  const batch = writeBatch(db);
  batch.set(doc(db, 'assets', assetId), payload);
  batch.set(doc(db, 'auditLogs', generateId('log')), {
    familyId: family.id,
    superAdminUids: [family.ownerUid],
    actorUid: actor.uid,
    actorUserId: actor.userId,
    action: 'DAFTAR_ASET',
    targetCollection: 'assets',
    targetId: assetId,
    details: `Aset "${input.name.trim()}" (${assetCode}) didaftarkan.`,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: actor.uid,
  });

  try {
    await batch.commit();
    return { assetId, assetCode, uploadWarning };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `assets/${assetId}`);
  }
}

export async function updateAsset(
  asset: Asset,
  family: Family,
  actor: UserProfile,
  input: AssetInput,
  newImageFiles: File[] = []
): Promise<{ uploadWarning?: string }> {
  let uploadedUrls: string[] = [];
  let uploadWarning: string | undefined;

  if (newImageFiles.length > 0) {
    try {
      uploadedUrls = await uploadAssetImages(family, actor, asset.id, newImageFiles);
    } catch (err) {
      uploadWarning =
        err instanceof Error
          ? `Maklumat aset dikemas kini, tetapi muat naik gambar gagal: ${err.message}`
          : 'Maklumat aset dikemas kini, tetapi gambar baharu gagal dimuat naik.';
    }
  }

  const allPhotos = [...(input.photoUrls || []), ...uploadedUrls].slice(
    0,
    VALIDATION_LIMITS.assetMaxPhotos
  );

  const updates: Record<string, unknown> = {
    name: input.name.trim().slice(0, VALIDATION_LIMITS.assetNameMax),
    categoryId: input.categoryId,
    categoryName: input.categoryName.trim().slice(0, VALIDATION_LIMITS.categoryNameMax),
    purchasePrice: Math.max(0, Number(input.purchasePrice) || 0),
    status: input.status,
    photoUrls: allPhotos,
    updatedAt: serverTimestamp(),
  };

  const optEntries: Array<[string, string | undefined]> = [
    ['subcategory', buildOptionalString(input.subcategory, 60)],
    ['brand', buildOptionalString(input.brand, VALIDATION_LIMITS.assetBrandMax)],
    ['model', buildOptionalString(input.model, VALIDATION_LIMITS.assetModelMax)],
    ['serialNumber', buildOptionalString(input.serialNumber, VALIDATION_LIMITS.assetSerialMax)],
    ['purchaseDate', buildOptionalDate(input.purchaseDate)],
    ['warrantyStartDate', buildOptionalDate(input.warrantyStartDate)],
    ['warrantyExpiryDate', buildOptionalDate(input.warrantyExpiryDate)],
    ['supplier', buildOptionalString(input.supplier, VALIDATION_LIMITS.assetSupplierMax)],
    ['location', buildOptionalString(input.location, VALIDATION_LIMITS.assetLocationMax)],
    ['ownerName', buildOptionalString(input.ownerName, VALIDATION_LIMITS.assetOwnerMax)],
    ['description', buildOptionalString(input.description, VALIDATION_LIMITS.assetDescMax)],
    ['notes', buildOptionalString(input.notes, VALIDATION_LIMITS.assetNotesMax)],
  ];

  for (const [key, val] of optEntries) {
    updates[key] = val !== undefined ? val : deleteField();
  }

  try {
    await updateDoc(doc(db, 'assets', asset.id), updates);

    await addDoc(collection(db, 'auditLogs'), {
      familyId: family.id,
      superAdminUids: [family.ownerUid],
      actorUid: actor.uid,
      actorUserId: actor.userId,
      action: 'KEMASKINI_ASET',
      targetCollection: 'assets',
      targetId: asset.id,
      details: `Rekod aset "${input.name.trim()}" (${asset.assetCode}) dikemas kini.`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
    });

    return { uploadWarning };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `assets/${asset.id}`);
  }
}

export async function archiveOrRestoreAsset(
  asset: Asset,
  family: Family,
  actor: UserProfile,
  nextStatus: AssetStatus
): Promise<void> {
  try {
    await updateDoc(doc(db, 'assets', asset.id), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });

    await addDoc(collection(db, 'auditLogs'), {
      familyId: family.id,
      superAdminUids: [family.ownerUid],
      actorUid: actor.uid,
      actorUserId: actor.userId,
      action: nextStatus === 'Diarkibkan' ? 'ARKIB_ASET' : 'PULIH_ASET',
      targetCollection: 'assets',
      targetId: asset.id,
      details: `Status aset "${asset.name}" (${asset.assetCode}) ditukar kepada ${nextStatus}.`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `assets/${asset.id}`);
  }
}
