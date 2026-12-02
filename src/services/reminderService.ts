import {
  addDoc,
  collection,
  deleteField,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { formatDateMY, toISODate } from '../utils/formatters';
import type {
  Asset,
  Family,
  MaintenanceRecord,
  Reminder,
  ReminderPriority,
  ReminderStatus,
  SystemSetting,
  UserProfile,
} from '../types';

function generateId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 9);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`;
}

export interface ReminderInput {
  assetId?: string;
  title: string;
  description?: string;
  dueDate: string;
  priority: ReminderPriority;
  status: ReminderStatus;
  dedupeKey?: string;
}

export interface DetectedAlertItem {
  dedupeKey: string;
  source: 'SERVIS' | 'WARANTI';
  severity: 'TERTUNGGAK' | 'SEGERA';
  assetId: string;
  assetName: string;
  title: string;
  description: string;
  dueDate: string;
  priority: ReminderPriority;
  alreadySaved: boolean;
}

export function subscribeReminders(
  familyId: string,
  uid: string,
  callback: (items: Reminder[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'reminders'),
    where('familyId', '==', familyId),
    where('memberUids', 'array-contains', uid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<Reminder, 'id'>) }))
        .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
      callback(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'reminders')
  );
}

export async function createReminder(
  family: Family,
  actor: UserProfile,
  input: ReminderInput
): Promise<string> {
  const reminderId = generateId('rem');
  const payload: Record<string, unknown> = {
    familyId: family.id,
    memberUids: family.memberUids,
    title: input.title.trim().slice(0, 120),
    dueDate: input.dueDate,
    priority: input.priority,
    status: input.status || 'BELUM_SELESAI',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: actor.uid,
  };

  const assetId = (input.assetId || '').trim();
  const desc = (input.description || '').trim().slice(0, 400);
  const dedupeKey = (input.dedupeKey || '').trim().slice(0, 120);

  if (assetId) payload.assetId = assetId.slice(0, 128);
  if (desc) payload.description = desc;
  if (dedupeKey) payload.dedupeKey = dedupeKey;

  const batch = writeBatch(db);
  batch.set(doc(db, 'reminders', reminderId), payload);
  batch.set(doc(db, 'auditLogs', generateId('log')), {
    familyId: family.id,
    superAdminUids: [family.ownerUid],
    actorUid: actor.uid,
    actorUserId: actor.userId,
    action: 'CIPTA_PERINGATAN',
    targetCollection: 'reminders',
    targetId: reminderId,
    details: `Peringatan "${payload.title}" (${formatDateMY(input.dueDate)}) dicipta.`,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: actor.uid,
  });

  try {
    await batch.commit();
    return reminderId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `reminders/${reminderId}`);
  }
}

export async function updateReminderAdmin(
  reminder: Reminder,
  family: Family,
  actor: UserProfile,
  input: ReminderInput
): Promise<void> {
  const updates: Record<string, unknown> = {
    title: input.title.trim().slice(0, 120),
    dueDate: input.dueDate,
    priority: input.priority,
    status: input.status,
    assetId: (input.assetId || '').trim().slice(0, 128) || deleteField(),
    description: (input.description || '').trim().slice(0, 400) || deleteField(),
    updatedAt: serverTimestamp(),
  };

  try {
    await updateDoc(doc(db, 'reminders', reminder.id), updates);
    await addDoc(collection(db, 'auditLogs'), {
      familyId: family.id,
      superAdminUids: [family.ownerUid],
      actorUid: actor.uid,
      actorUserId: actor.userId,
      action: 'KEMASKINI_PERINGATAN',
      targetCollection: 'reminders',
      targetId: reminder.id,
      details: `Peringatan "${updates.title}" dikemas kini (${input.status}).`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `reminders/${reminder.id}`);
  }
}

export async function updateReminderQuickStatus(
  reminder: Reminder,
  family: Family,
  actor: UserProfile,
  nextStatus: ReminderStatus,
  nextDueDate?: string
): Promise<void> {
  const updates: Record<string, unknown> = {
    status: nextStatus,
    updatedAt: serverTimestamp(),
  };
  if (nextDueDate && nextDueDate.length >= 8) {
    updates.dueDate = nextDueDate;
  }

  try {
    await updateDoc(doc(db, 'reminders', reminder.id), updates);
    await addDoc(collection(db, 'auditLogs'), {
      familyId: family.id,
      superAdminUids: [family.ownerUid],
      actorUid: actor.uid,
      actorUserId: actor.userId,
      action: 'STATUS_PERINGATAN',
      targetCollection: 'reminders',
      targetId: reminder.id,
      details: `Status peringatan "${reminder.title}" ditukar kepada ${nextStatus}.`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `reminders/${reminder.id}`);
  }
}

export function detectSystemAlerts(params: {
  assets: Asset[];
  maintenance: MaintenanceRecord[];
  reminders: Reminder[];
  settings: SystemSetting | null;
}): DetectedAlertItem[] {
  const { assets, maintenance, reminders, settings } = params;
  const now = new Date();
  const todayStr = toISODate(now);

  const serviceAlertDays = settings?.serviceAlertDays ?? 14;
  const warrantyAlertDays = settings?.warrantyAlertDays ?? 30;

  const serviceLimit = new Date(now);
  serviceLimit.setDate(serviceLimit.getDate() + serviceAlertDays);
  const serviceLimitStr = toISODate(serviceLimit);

  const warrantyLimit = new Date(now);
  warrantyLimit.setDate(warrantyLimit.getDate() + warrantyAlertDays);
  const warrantyLimitStr = toISODate(warrantyLimit);

  const warrantyPastCutoff = new Date(now);
  warrantyPastCutoff.setDate(warrantyPastCutoff.getDate() - 90);
  const warrantyPastStr = toISODate(warrantyPastCutoff);

  const existingKeys = new Set(
    reminders.map((r) => r.dedupeKey).filter((k): k is string => Boolean(k))
  );
  const assetMap = new Map(assets.map((a) => [a.id, a]));
  const alerts: DetectedAlertItem[] = [];

  // 1. Latest maintenance schedule per asset (to avoid flagging old completed service schedules)
  const latestNextServiceByAsset = new Map<string, MaintenanceRecord>();
  const sortedMaint = [...maintenance].sort((a, b) =>
    (b.maintenanceDate || '').localeCompare(a.maintenanceDate || '')
  );
  for (const m of sortedMaint) {
    if (!latestNextServiceByAsset.has(m.assetId) && m.nextServiceDate) {
      latestNextServiceByAsset.set(m.assetId, m);
    } else if (!latestNextServiceByAsset.has(m.assetId)) {
      // Latest maintenance already done after older schedule without a new nextServiceDate
      latestNextServiceByAsset.set(m.assetId, m);
    }
  }

  for (const [assetId, m] of latestNextServiceByAsset.entries()) {
    if (!m.nextServiceDate) continue;
    const asset = assetMap.get(assetId);
    if (!asset || asset.status === 'Diarkibkan' || asset.status === 'Dilupuskan') continue;

    if (m.nextServiceDate <= serviceLimitStr) {
      const isOverdue = m.nextServiceDate < todayStr;
      const dedupeKey = `SRV_${asset.id}_${m.nextServiceDate}`;
      alerts.push({
        dedupeKey,
        source: 'SERVIS',
        severity: isOverdue ? 'TERTUNGGAK' : 'SEGERA',
        assetId: asset.id,
        assetName: asset.name,
        title: `Servis Berkala: ${asset.name}`,
        description: `Jadual servis (${m.maintenanceType}) pada ${formatDateMY(m.nextServiceDate)}${
          m.nextServiceOdometer !== undefined
            ? ` atau ${m.nextServiceOdometer.toLocaleString('en-MY')} km`
            : ''
        }.`,
        dueDate: m.nextServiceDate,
        priority: isOverdue ? 'TINGGI' : 'SEDERHANA',
        alreadySaved: existingKeys.has(dedupeKey),
      });
    }
  }

  // 2. Warranty expiry alerts
  for (const asset of assets) {
    if (asset.status === 'Diarkibkan' || asset.status === 'Dilupuskan') continue;
    if (!asset.warrantyExpiryDate) continue;

    if (
      asset.warrantyExpiryDate >= warrantyPastStr &&
      asset.warrantyExpiryDate <= warrantyLimitStr
    ) {
      const isExpired = asset.warrantyExpiryDate < todayStr;
      const dedupeKey = `WRT_${asset.id}_${asset.warrantyExpiryDate}`;
      alerts.push({
        dedupeKey,
        source: 'WARANTI',
        severity: isExpired ? 'TERTUNGGAK' : 'SEGERA',
        assetId: asset.id,
        assetName: asset.name,
        title: `Tamat Waranti: ${asset.name}`,
        description: `Tempoh waranti bagi ${asset.name} (${asset.assetCode}) ${
          isExpired ? 'telah tamat' : 'bakal tamat'
        } pada ${formatDateMY(asset.warrantyExpiryDate)}.`,
        dueDate: asset.warrantyExpiryDate,
        priority: isExpired ? 'TINGGI' : 'SEDERHANA',
        alreadySaved: existingKeys.has(dedupeKey),
      });
    }
  }

  return alerts.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

export async function syncAlertsToReminders(
  family: Family,
  actor: UserProfile,
  alerts: DetectedAlertItem[]
): Promise<number> {
  const pending = alerts.filter((a) => !a.alreadySaved);
  if (pending.length === 0) return 0;

  const batch = writeBatch(db);
  for (const item of pending.slice(0, 50)) {
    const remId = generateId('rem');
    batch.set(doc(db, 'reminders', remId), {
      familyId: family.id,
      memberUids: family.memberUids,
      assetId: item.assetId,
      title: item.title.slice(0, 120),
      description: item.description.slice(0, 400),
      dueDate: item.dueDate,
      priority: item.priority,
      status: 'BELUM_SELESAI',
      dedupeKey: item.dedupeKey.slice(0, 120),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
    });
  }

  batch.set(doc(db, 'auditLogs', generateId('log')), {
    familyId: family.id,
    superAdminUids: [family.ownerUid],
    actorUid: actor.uid,
    actorUserId: actor.userId,
    action: 'SEGERAK_PERINGATAN_AUTOMATIK',
    targetCollection: 'reminders',
    targetId: family.id,
    details: `${Math.min(50, pending.length)} peringatan automatik servis dan waranti disegerakkan.`,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: actor.uid,
  });

  try {
    await batch.commit();
    return Math.min(50, pending.length);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'reminders');
  }
}
