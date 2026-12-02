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
