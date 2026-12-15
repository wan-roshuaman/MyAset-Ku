import type { Timestamp } from 'firebase/firestore';

export type UserRole = 'SUPER_ADMIN' | 'FAMILY_ADMIN' | 'FAMILY_MEMBER';
export type RecordStatus = 'AKTIF' | 'TIDAK_AKTIF';
export type AssetStatus = 'Aktif' | 'Tidak aktif' | 'Dalam pembaikan' | 'Dilupuskan' | 'Diarkibkan';
export type UsageType = 'GAS_LPG' | 'KENDERAAN' | 'PERALATAN' | 'LAIN';
export type ReminderPriority = 'RENDAH' | 'SEDERHANA' | 'TINGGI';
export type ReminderStatus = 'BELUM_SELESAI' | 'SELESAI' | 'DITUNDA';
export type DashboardDateRangePreset = 'HARI_INI' | 'BULAN_INI' | 'TAHUN_INI' | 'TERSUI';

export interface FamilyMemberSummary {
  userId: string;
  displayName: string;
  status: RecordStatus;
}

export interface Family {
  id: string;
  name: string;
  code: string;
  address?: string;
  ownerUid: string;
  memberUids: string[];
  memberUserIds?: string[];
  memberDirectory?: FamilyMemberSummary[];
  currency: 'MYR';
  status: RecordStatus;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy: string;
}

export interface UserProfile {
  uid: string;
  userId: string;
  displayName: string;
  familyId: string;
  familyOwnerUid: string;
  familyAdminUids: string[];
  role: UserRole;
  status: RecordStatus;
  email?: string;
  phone?: string;
  relation?: string;
  tempPassword?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy: string;
}

export interface Category {
  id: string;
  familyId: string;
  memberUids: string[];
  name: string;
  code: string;
  description?: string;
  icon?: string;
  subcategories: string[];
  isArchived: boolean;
  sortOrder: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy: string;
}

export interface Asset {
  id: string;
  familyId: string;
  memberUids: string[];
  assetCode: string;
  name: string;
  categoryId: string;
  categoryName?: string;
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
  photoUrls?: string[];
  status: AssetStatus;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy: string;
}

export interface Purchase {
  id: string;
  familyId: string;
  memberUids: string[];
  purchaseCode: string;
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
  warrantyMonths?: number;
  receiptNumber?: string;
  receiptUrl?: string;
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy: string;
}

export interface ReceiptRecord {
  id: string;
  familyId: string;
  memberUids: string[];
  storeName: string;
  receiptNumber?: string;
  purchaseDate: string;
  subtotal: number;
  tax: number;
  discount: number;
  grandTotal: number;
  paymentMethod?: string;
  paidByUserId?: string;
  receiptImageUrl?: string;
  notes?: string;
  status?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy: string;
}

export interface MaintenanceRecord {
  id: string;
  familyId: string;
  memberUids: string[];
  maintenanceCode: string;
  assetId: string;
  maintenanceDate: string;
  maintenanceType: string;
  description?: string;
  partsReplaced?: string;
  serviceProvider?: string;
  cost: number;
  odometer?: number;
  nextServiceDate?: string;
  nextServiceOdometer?: number;
  receiptUrl?: string;
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy: string;
}

export interface UsageLog {
  id: string;
  familyId: string;
  memberUids: string[];
  assetId: string;
  usageType: UsageType;
  usageDate: string;
  replacedDate?: string;
  quantity: number;
  unit: string;
  cost?: number;
  odometer?: number;
  durationDays?: number;
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy: string;
}

export interface Reminder {
  id: string;
  familyId: string;
  memberUids: string[];
  assetId?: string;
  title: string;
  description?: string;
  dueDate: string;
  priority: ReminderPriority;
  status: ReminderStatus;
  dedupeKey?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy: string;
}

export interface SystemSetting {
  familyId: string;
  memberUids: string[];
  warrantyAlertDays: number;
  serviceAlertDays: number;
  enableAuditTrail: boolean;
  defaultDateFormat: 'DD/MM/YYYY';
  customReminderTitles?: string[];
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy: string;
}

export interface AuditLog {
  id: string;
  familyId: string;
  superAdminUids: string[];
  actorUid: string;
  actorUserId?: string;
  action: string;
  targetCollection?: string;
  targetId?: string;
  details?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy: string;
}

export type PaymentStatus = 'Belum Bayar' | 'Sudah Bayar' | 'Lewat Bayar' | 'Separa Bayar';

export type PaymentMethodBill =
  | 'FPX'
  | 'DuitNow'
  | 'Kad Debit'
  | 'Kad Kredit'
  | 'Tunai'
  | 'Pindahan Bank'
  | 'Lain-lain';

export type RecurrenceFrequency =
  | 'Mingguan'
  | 'Bulanan'
  | 'Setiap 3 Bulan'
  | 'Setiap 6 Bulan'
  | 'Tahunan'
  | 'Tersuai';

export interface PaymentCategory {
  id: string;
  familyId: string;
  memberUids: string[];
  code: string;
  name: string;
  subcategories: string[];
  isActive: boolean;
  isSystemDefault?: boolean;
  sortOrder: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy: string;
}

export interface PaymentRecord {
  id: string;
  familyId: string;
  memberUids: string[];
  paymentId: string;
  assetId?: string;
  paymentName: string;
  category: string;
  subcategory: string;
  provider: string;
  accountNumber?: string;
  billingMonth: string; // YYYY-MM
  amount: number;
  paidAmount?: number;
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
  customIntervalDays?: number;
  recurrenceParentId?: string;
  isDeleted: boolean;
  deletedAt?: Timestamp;
  deletedBy?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy: string;
}

