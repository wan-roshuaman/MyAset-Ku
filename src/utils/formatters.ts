export const VALIDATION_LIMITS = {
  familyNameMax: 100,
  familyCodeMax: 32,
  familyAddressMax: 250,
  userIdMin: 3,
  userIdMax: 32,
  userIdPattern: /^[a-zA-Z0-9_.-]+$/,
  displayNameMax: 80,
  categoryNameMax: 60,
  categoryCodeMax: 24,
  categoryCodePattern: /^[A-Z0-9_-]+$/,
  categoryDescMax: 200,
  subcategoryMaxCount: 30,
  assetNameMax: 120,
  assetCodeMax: 32,
  assetBrandMax: 60,
  assetModelMax: 80,
  assetSerialMax: 80,
  assetSupplierMax: 100,
  assetLocationMax: 100,
  assetOwnerMax: 80,
  assetDescMax: 500,
  assetNotesMax: 500,
  assetMaxPhotos: 10,
  maxImageBytes: 5 * 1024 * 1024,
};

export function formatRM(value: number | undefined | null): string {
  const num = typeof value === 'number' && !Number.isNaN(value) ? value : 0;
  return `RM ${num.toLocaleString('en-MY', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatDateMY(dateStr?: string | null): string {
  if (!dateStr) return '-';
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  const day = String(parsed.getDate()).padStart(2, '0');
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const year = parsed.getFullYear();
  return `${day}/${month}/${year}`;
}

export function formatTimestampMY(ts?: { toDate?: () => Date } | null): string {
  if (!ts || typeof ts.toDate !== 'function') return '-';
  const d = ts.toDate();
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  const hours = String(d.getHours()).padStart(2, '0');
  const mins = String(d.getMinutes()).padStart(2, '0');
  return `${day}/${month}/${year} ${hours}:${mins}`;
}

export function toISODate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function roleLabel(role: string): string {
  switch (role) {
    case 'SUPER_ADMIN':
      return 'Super Admin';
    case 'FAMILY_ADMIN':
      return 'Pentadbir Keluarga';
    case 'FAMILY_MEMBER':
      return 'Ahli Keluarga';
    default:
      return role;
  }
}

export function statusLabel(status: string): string {
  switch (status) {
    case 'AKTIF':
      return 'Aktif';
    case 'TIDAK_AKTIF':
      return 'Tidak Aktif';
    default:
      return status;
  }
}
