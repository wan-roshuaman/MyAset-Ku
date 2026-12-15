import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  FileCheck2,
  KeyRound,
  Save,
  Search,
  ShieldCheck,
  Upload,
  Users,
} from 'lucide-react';
import { SortableTh, toggleSort, type SortState } from '../components/SortableTh';
import { useAuth } from '../contexts/AuthContext';
import {
  activeFirestoreDatabaseId,
  isAppCheckConfigured,
} from '../lib/firebase';
import {
  exportAllModulesWorkbook,
  importAllModulesFromFile,
} from '../services/excelDataService';
import { exportSingleSheetWorkbook } from '../services/exportService';
import {
  changeOwnPassword,
  subscribeAuditLogs,
  subscribeDashboardData,
  subscribeSystemSettings,
  updateFamilyProfile,
  updateSystemSettings,
} from '../services/firestoreService';
import type {
  Asset,
  AuditLog,
  Category,
  MaintenanceRecord,
  Purchase,
  Reminder,
  UsageLog,
} from '../types';
import { formatTimestampMY, VALIDATION_LIMITS } from '../utils/formatters';

type AdminTab = 'TETAPAN' | 'LOG_AUDIT';
type AuditLogSortKey = 'createdAt' | 'actor' | 'action' | 'collection';

export function SettingsPage() {
  const { family, profile, refreshProfile } = useAuth();

  const [activeTab, setActiveTab] = useState<AdminTab>('TETAPAN');

  const [familyName, setFamilyName] = useState('');
  const [familyCode, setFamilyCode] = useState('');
  const [address, setAddress] = useState('');

  const [warrantyAlertDays, setWarrantyAlertDays] = useState(30);
  const [serviceAlertDays, setServiceAlertDays] = useState(14);
  const [enableAuditTrail, setEnableAuditTrail] = useState(true);

  const [savingFamily, setSavingFamily] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [ownNewPassword, setOwnNewPassword] = useState('');
  const [ownConfirmPassword, setOwnConfirmPassword] = useState('');
  const [savingOwnPassword, setSavingOwnPassword] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // All 6 modules data for Bulk Export / Import
  const [categories, setCategories] = useState<Category[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [maintenance, setMaintenance] = useState<MaintenanceRecord[]>([]);
  const [usageLogs, setUsageLogs] = useState<UsageLog[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [bulkImporting, setBulkImporting] = useState(false);
  const bulkFileInputRef = useRef<HTMLInputElement>(null);

  // Audit Logs state (SUPER_ADMIN only)
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [logSearch, setLogSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('SEMUA');
  const [collectionFilter, setCollectionFilter] = useState('SEMUA');
  const [logSort, setLogSort] = useState<SortState<AuditLogSortKey>>({
    key: 'createdAt',
    dir: 'desc',
  });
  const [logPage, setLogPage] = useState(1);
  const [logPageSize, setLogPageSize] = useState(15);

  const isSuperAdmin = profile?.role === 'SUPER_ADMIN';
  const isAdmin = profile?.role === 'SUPER_ADMIN' || profile?.role === 'FAMILY_ADMIN';

  useEffect(() => {
    if (family) {
      setFamilyName(family.name);
      setFamilyCode(family.code);
      setAddress(family.address || '');
    }
  }, [family]);

  useEffect(() => {
    if (!family) return;
    const unsub = subscribeSystemSettings(family.id, (setting) => {
      if (setting) {
        setWarrantyAlertDays(setting.warrantyAlertDays ?? 30);
        setServiceAlertDays(setting.serviceAlertDays ?? 14);
        setEnableAuditTrail(setting.enableAuditTrail ?? true);
      }
    });
    return () => unsub();
  }, [family]);

  useEffect(() => {
    if (!family || !profile || !isSuperAdmin) return;
    setLoadingLogs(true);
    const unsub = subscribeAuditLogs(family.id, profile.uid, (items) => {
      setAuditLogs(items);
      setLoadingLogs(false);
    });
    return () => unsub();
  }, [family, profile, isSuperAdmin]);

  useEffect(() => {
    if (!family || !profile) return;
    const unsub = subscribeDashboardData(family.id, profile.uid, {
      onCategories: setCategories,
      onAssets: setAssets,
      onPurchases: setPurchases,
      onMaintenance: setMaintenance,
      onUsageLogs: setUsageLogs,
      onReminders: setReminders,
    });
    return () => unsub();
  }, [family, profile]);

  const distinctActions = useMemo(
    () => Array.from(new Set(auditLogs.map((l) => l.action))).sort(),
    [auditLogs]
  );

  const distinctCollections = useMemo(
    () =>
      Array.from(
        new Set(auditLogs.map((l) => l.targetCollection).filter((c): c is string => Boolean(c)))
      ).sort(),
    [auditLogs]
  );

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return auditLogs.filter((l) => {
      if (actionFilter !== 'SEMUA' && l.action !== actionFilter) return false;
      if (collectionFilter !== 'SEMUA' && (l.targetCollection || '') !== collectionFilter) {
        return false;
      }
      if (!q) return true;
      return (
        l.action.toLowerCase().includes(q) ||
        (l.actorUserId || '').toLowerCase().includes(q) ||
        (l.details || '').toLowerCase().includes(q) ||
        (l.targetCollection || '').toLowerCase().includes(q) ||
        (l.targetId || '').toLowerCase().includes(q)
      );
    });
  }, [auditLogs, actionFilter, collectionFilter, logSearch]);

  const sortedLogs = useMemo(() => {
    const dir = logSort.dir === 'asc' ? 1 : -1;
    return [...filteredLogs].sort((a, b) => {
      switch (logSort.key) {
        case 'actor':
          return (
            (a.actorUserId || a.actorUid).localeCompare(b.actorUserId || b.actorUid, 'ms') * dir
          );
        case 'action':
          return a.action.localeCompare(b.action, 'ms') * dir;
        case 'collection':
          return (a.targetCollection || '').localeCompare(b.targetCollection || '', 'ms') * dir;
        case 'createdAt':
        default: {
          const aSec = a.createdAt?.seconds ?? 0;
          const bSec = b.createdAt?.seconds ?? 0;
          return (aSec - bSec) * dir;
        }
      }
    });
  }, [filteredLogs, logSort]);

  useEffect(() => {
    setLogPage(1);
  }, [logSearch, actionFilter, collectionFilter, logPageSize, logSort]);

  const totalLogPages = Math.max(1, Math.ceil(sortedLogs.length / logPageSize));
  const safeLogPage = Math.min(logPage, totalLogPages);
  const paginatedLogs = useMemo(() => {
    const start = (safeLogPage - 1) * logPageSize;
    return sortedLogs.slice(start, start + logPageSize);
  }, [sortedLogs, safeLogPage, logPageSize]);

  const handleSaveOwnPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setMessage(null);
    if (ownNewPassword.length < 8) {
      setMessage({ type: 'error', text: 'Kata laluan baharu mestilah sekurang-kurangnya 8 aksara.' });
      return;
    }
    if (ownNewPassword !== ownConfirmPassword) {
      setMessage({ type: 'error', text: 'Pengesahan kata laluan tidak sepadan.' });
      return;
    }
    setSavingOwnPassword(true);
    try {
      const res = await changeOwnPassword(ownNewPassword, profile.userId);
      setOwnNewPassword('');
      setOwnConfirmPassword('');
      setMessage({
        type: 'success',
        text:
          res.method === 'linked'
            ? `Kata laluan berjaya dipautkan untuk ID Pengguna "${profile.userId}". Anda kini boleh log masuk terus dengan ID Pengguna ini.`
            : `Kata laluan untuk ID Pengguna "${profile.userId}" berjaya dikemas kini.`,
      });
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengemas kini kata laluan akaun anda.',
      });
    } finally {
      setSavingOwnPassword(false);
    }
  };

  const handleSaveFamily = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!family || !profile) return;
    setMessage(null);
    setSavingFamily(true);
    try {
      await updateFamilyProfile(
        family.id,
        { name: familyName, code: familyCode, address },
        profile,
        family.ownerUid
      );
      await refreshProfile();
      setMessage({ type: 'success', text: 'Profil keluarga berjaya dikemas kini.' });
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengemas kini profil keluarga.',
      });
    } finally {
      setSavingFamily(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!family || !profile) return;
    setMessage(null);
    setSavingSettings(true);
    try {
      await updateSystemSettings(
        family.id,
        { warrantyAlertDays, serviceAlertDays, enableAuditTrail },
        profile,
        family.ownerUid
      );
      setMessage({ type: 'success', text: 'Tetapan sistem berjaya disimpan.' });
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan tetapan sistem.',
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleExportAuditLogs = () => {
    if (!isSuperAdmin) return;
    exportSingleSheetWorkbook({
      sheetName: 'Log_Audit_Sistem',
      fileNamePrefix: 'Log_Audit_MyAsetKu',
      rows: sortedLogs.map((l) => ({
        Masa: formatTimestampMY(l.createdAt),
        Pelaku: l.actorUserId || l.actorUid,
        Tindakan: l.action,
        Koleksi: l.targetCollection || '-',
        'ID Sasaran': l.targetId || '-',
        Perincian: l.details || '-',
      })),
      emptyLabel: 'Tiada rekod log audit.',
    });
  };

  const handleBulkExportAllModules = () => {
    if (!family || !isAdmin) return;
    exportAllModulesWorkbook({
      familyName: family.name,
      categories,
      assets,
      purchases,
      maintenance,
      usageLogs,
      reminders,
    });
    const totalCount =
      categories.length +
      assets.length +
      purchases.length +
      maintenance.length +
      usageLogs.length +
      reminders.length;
    setMessage({
      type: 'success',
      text: `Fail Excel lengkap (6 helaian modul, ${totalCount} jumlah rekod) berjaya dimuat turun.`,
    });
  };

  const handleBulkImportAllModules = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !family || !profile || !isAdmin) return;

    setBulkImporting(true);
    setMessage(null);
    try {
      const res = await importAllModulesFromFile({
        file,
        family,
        actor: profile,
        existingCategories: categories,
        existingAssets: assets,
        existingPurchases: purchases,
        existingMaintenance: maintenance,
        existingUsageLogs: usageLogs,
        existingReminders: reminders,
      });

      const totalCreated =
        res.categories.created +
        res.assets.created +
        res.purchases.created +
        res.maintenance.created +
        res.usageLogs.created +
        res.reminders.created;
      const totalUpdated =
        res.categories.updated +
        res.assets.updated +
        res.purchases.updated +
        res.maintenance.updated +
        res.usageLogs.updated +
        res.reminders.updated;
      const totalSkipped =
        res.categories.skipped +
        res.assets.skipped +
        res.purchases.skipped +
        res.maintenance.skipped +
        res.usageLogs.skipped +
        res.reminders.skipped;

      const breakdown = [
        `Kategori (${res.categories.created}+/${res.categories.updated}~)`,
        `Aset (${res.assets.created}+/${res.assets.updated}~)`,
        `Pembelian (${res.purchases.created}+/${res.purchases.updated}~)`,
        `Servis (${res.maintenance.created}+/${res.maintenance.updated}~)`,
        `Penggunaan (${res.usageLogs.created}+/${res.usageLogs.updated}~)`,
        `Peringatan (${res.reminders.created}+/${res.reminders.updated}~)`,
      ].join(', ');

      setMessage({
        type: 'success',
        text: `Muat naik pukal semua modul selesai: ${totalCreated} baharu, ${totalUpdated} dikemas kini${
          totalSkipped > 0 ? `, ${totalSkipped} dilangkau` : ''
        }. Pecahan: ${breakdown}.`,
      });
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memuat naik fail Excel pukal semua modul.',
      });
    } finally {
      setBulkImporting(false);
    }
  };

  if (!family || !profile) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">
            Panel Pentadbir, Tetapan &amp; Log Audit
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Urus profil keluarga, ambang peringatan, konfigurasi keselamatan dan semak rekod jejak audit sistem.
          </p>
        </div>
        <Link
          to="/pengguna"
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold min-h-[44px] self-start sm:self-auto"
        >
          <Users className="w-4 h-4" />
          <span>Urus Ahli Keluarga</span>
        </Link>
      </div>

      {message && (
        <div
          role="status"
          className={`p-3.5 rounded-lg border text-xs font-medium ${
            message.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {message.text}
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200">
        <button
          type="button"
          onClick={() => setActiveTab('TETAPAN')}
          className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors min-h-[44px] ${
            activeTab === 'TETAPAN'
              ? 'border-emerald-600 text-emerald-700'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          Tetapan Keluarga &amp; Keselamatan
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('LOG_AUDIT')}
          className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors min-h-[44px] ${
            activeTab === 'LOG_AUDIT'
              ? 'border-emerald-600 text-emerald-700'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          Log Audit Sistem {isSuperAdmin ? `(${auditLogs.length})` : ''}
        </button>
      </div>

      {activeTab === 'TETAPAN' ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Profil Keluarga */}
            <form
              onSubmit={handleSaveFamily}
              className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
            >
              <div className="pb-3 border-b border-slate-100">
                <h3 className="font-display text-base font-bold text-slate-900">Profil Keluarga</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Maklumat pengenalan utama akaun keluarga ini.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nama Keluarga
                </label>
                <input
                  type="text"
                  value={familyName}
                  onChange={(e) => setFamilyName(e.target.value)}
                  maxLength={VALIDATION_LIMITS.familyNameMax}
                  required
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Kod Keluarga
                </label>
                <input
                  type="text"
                  value={familyCode}
                  onChange={(e) => setFamilyCode(e.target.value.toUpperCase())}
                  maxLength={VALIDATION_LIMITS.familyCodeMax}
                  required
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-mono min-h-[44px]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Alamat</label>
                <textarea
                  rows={2}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  maxLength={VALIDATION_LIMITS.familyAddressMax}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={savingFamily}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold min-h-[44px]"
              >
                <Save className="w-4 h-4" />
                <span>{savingFamily ? 'Menyimpan...' : 'Simpan Profil Keluarga'}</span>
              </button>
            </form>

            {/* Tetapan Peringatan & Sistem */}
            <form
              onSubmit={handleSaveSettings}
              className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
            >
              <div className="pb-3 border-b border-slate-100">
                <h3 className="font-display text-base font-bold text-slate-900">
                  Tetapan Peringatan dan Audit
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Konfigurasi ambang amaran automatik untuk aset dan servis.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Amaran Waranti Hampir Tamat (Hari Sebelum)
                </label>
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={warrantyAlertDays}
                  onChange={(e) => setWarrantyAlertDays(Number(e.target.value))}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-mono min-h-[44px]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Amaran Servis Akan Datang (Hari Sebelum)
                </label>
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={serviceAlertDays}
                  onChange={(e) => setServiceAlertDays(Number(e.target.value))}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-mono min-h-[44px]"
                />
              </div>

              <label className="flex items-center gap-2.5 pt-1 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enableAuditTrail}
                  onChange={(e) => setEnableAuditTrail(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                />
                <span>Aktifkan Rakaman Jejak Audit (Audit Trail)</span>
              </label>

              <div className="text-xs text-slate-500 pt-1">
                Format Tarikh: <span className="font-mono font-medium text-slate-700">DD/MM/YYYY</span> · Mata Wang:{' '}
                <span className="font-mono font-medium text-slate-700">RM (MYR)</span>
              </div>

              <button
                type="submit"
                disabled={savingSettings}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold min-h-[44px]"
              >
                <Save className="w-4 h-4" />
                <span>{savingSettings ? 'Menyimpan...' : 'Simpan Tetapan Sistem'}</span>
              </button>
            </form>
          </div>

          {/* Akses Log Masuk & Kata Laluan Saya */}
          <form
            onSubmit={handleSaveOwnPassword}
            className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
              <KeyRound className="w-4 h-4 text-emerald-700" />
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Akses Log Masuk &amp; Kata Laluan Saya
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tetapkan atau tukar kata laluan untuk log masuk terus menggunakan ID Pengguna{' '}
                  <span className="font-mono font-semibold text-slate-800">{profile.userId}</span>.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  ID Pengguna Semasa
                </label>
                <input
                  type="text"
                  value={profile.userId}
                  disabled
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-200 bg-slate-100 text-slate-700 text-sm font-mono min-h-[44px]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Kata Laluan Baharu (min. 8 aksara)
                </label>
                <input
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  value={ownNewPassword}
                  onChange={(e) => setOwnNewPassword(e.target.value)}
                  placeholder="Sekurang-kurangnya 8 aksara"
                  required
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Sahkan Kata Laluan Baharu
                </label>
                <input
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  value={ownConfirmPassword}
                  onChange={(e) => setOwnConfirmPassword(e.target.value)}
                  placeholder="Ulang kata laluan baharu"
                  required
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={savingOwnPassword}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold min-h-[44px]"
            >
              <KeyRound className="w-4 h-4" />
              <span>{savingOwnPassword ? 'Mengemaskini...' : 'Simpan Kata Laluan Saya'}</span>
            </button>
          </form>

          {/* Muat Turun & Muat Naik Pukal Semua Modul (Admin Sahaja) */}
          {isAdmin && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-3 border-b border-slate-100">
                <div className="flex items-start gap-2.5">
                  <Database className="w-5 h-5 text-emerald-700 mt-0.5 shrink-0" />
                  <div>
                    <h3 className="font-display text-sm font-bold text-slate-900">
                      Muat Turun &amp; Muat Naik Data Pukal (Semua 6 Modul)
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Eksport atau import sekali gus untuk Kategori Aset, Pengurusan Aset, Rekod Pembelian, Servis &amp; Penyelenggaraan, Rekod Penggunaan dan Peringatan dalam satu fail Excel (.xlsx).
                    </p>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 w-full sm:w-auto shrink-0">
                  <button
                    type="button"
                    onClick={handleBulkExportAllModules}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap min-h-[44px]"
                  >
                    <Download className="w-4 h-4" />
                    <span>Muat Turun Semua Modul (.xlsx)</span>
                  </button>
                  <input
                    ref={bulkFileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleBulkImportAllModules}
                    className="hidden"
                    aria-label="Muat naik fail Excel pukal semua modul"
                  />
                  <button
                    type="button"
                    onClick={() => bulkFileInputRef.current?.click()}
                    disabled={bulkImporting}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap min-h-[44px]"
                  >
                    <Upload className={`w-4 h-4 ${bulkImporting ? 'animate-pulse' : ''}`} />
                    <span>{bulkImporting ? 'Memuat naik...' : 'Muat Naik Semua Modul (.xlsx)'}</span>
                  </button>
                </div>
              </div>

              <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <dt className="text-slate-500 truncate">Kategori</dt>
                  <dd className="font-mono font-bold text-slate-900 mt-1 tabular-nums">{categories.length}</dd>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <dt className="text-slate-500 truncate">Pengurusan Aset</dt>
                  <dd className="font-mono font-bold text-slate-900 mt-1 tabular-nums">{assets.length}</dd>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <dt className="text-slate-500 truncate">Rekod Pembelian</dt>
                  <dd className="font-mono font-bold text-slate-900 mt-1 tabular-nums">{purchases.length}</dd>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <dt className="text-slate-500 truncate">Servis &amp; Selenggara</dt>
                  <dd className="font-mono font-bold text-slate-900 mt-1 tabular-nums">{maintenance.length}</dd>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <dt className="text-slate-500 truncate">Rekod Penggunaan</dt>
                  <dd className="font-mono font-bold text-slate-900 mt-1 tabular-nums">{usageLogs.length}</dd>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <dt className="text-slate-500 truncate">Peringatan</dt>
                  <dd className="font-mono font-bold text-slate-900 mt-1 tabular-nums">{reminders.length}</dd>
                </div>
              </dl>
            </div>
          )}

          {/* Ringkasan Konfigurasi Keselamatan & Infrastruktur */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
              <ShieldCheck className="w-4 h-4 text-emerald-700" />
              <h3 className="font-display text-sm font-bold text-slate-900">
                Konfigurasi Keselamatan &amp; Infrastruktur Semasa
              </h3>
            </div>

            <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                <dt className="text-slate-500">Firebase App Check (reCAPTCHA v3)</dt>
                <dd className="font-semibold text-slate-900 mt-1">
                  {isAppCheckConfigured ? 'Kunci Tapak Dikonfigurasi' : 'Belum Dikonfigurasi (Pilihan)'}
                </dd>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                <dt className="text-slate-500">Pangkalan Data Firestore</dt>
                <dd className="font-mono font-semibold text-slate-900 mt-1 truncate">
                  {activeFirestoreDatabaseId}
                </dd>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                <dt className="text-slate-500">Pengesahan Log Masuk</dt>
                <dd className="font-semibold text-slate-900 mt-1">
                  ID Pengguna &amp; Kata Laluan Terus
                </dd>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                <dt className="text-slate-500">Pengasingan Keluarga &amp; Ahli</dt>
                <dd className="font-mono font-semibold text-slate-900 mt-1 tabular-nums">
                  {family.memberUids.length} / 25 ahli berdaftar
                </dd>
              </div>
            </dl>
          </div>
        </div>
      ) : !isSuperAdmin ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
          <FileCheck2 className="w-9 h-9 text-slate-300 mx-auto" />
          <h3 className="text-sm font-bold text-slate-900">Akses Log Audit Terhad</h3>
          <p className="text-xs text-slate-600 max-w-md mx-auto">
            Selaras dengan peraturan keselamatan sistem, rekod Log Audit hanya boleh diakses oleh Super Admin keluarga ini.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Filter Bar */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-5 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  placeholder="Cari ID pengguna, tindakan, perincian atau ID rekod..."
                  className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg min-h-[44px]"
                />
              </div>

              <div className="md:col-span-3">
                <select
                  aria-label="Tapis tindakan audit"
                  value={actionFilter}
                  onChange={(e) => setActionFilter(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white min-h-[44px]"
                >
                  <option value="SEMUA">Semua Tindakan</option>
                  {distinctActions.map((act) => (
                    <option key={act} value={act}>
                      {act}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <select
                  aria-label="Tapis koleksi sasaran"
                  value={collectionFilter}
                  onChange={(e) => setCollectionFilter(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white min-h-[44px]"
                >
                  <option value="SEMUA">Semua Koleksi</option>
                  {distinctCollections.map((col) => (
                    <option key={col} value={col}>
                      {col}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2 flex justify-end">
                <button
                  type="button"
                  disabled={filteredLogs.length === 0}
                  onClick={handleExportAuditLogs}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-600 text-emerald-700 hover:bg-emerald-50 disabled:opacity-40 text-xs font-semibold min-h-[44px]"
                >
                  <Download className="w-4 h-4" />
                  <span>Eksport (.xlsx)</span>
                </button>
              </div>
            </div>
          </div>

          {loadingLogs ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
              Memuatkan rekod log audit...
            </div>
          ) : filteredLogs.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
              Tiada rekod log audit yang sepadan dengan penapis anda.
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="hidden lg:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                      <SortableTh
                        label="Tarikh & Masa"
                        sortKey="createdAt"
                        currentSort={logSort}
                        onSort={(k) => setLogSort((prev) => toggleSort(prev, k, 'desc'))}
                      />
                      <SortableTh
                        label="Pelaku"
                        sortKey="actor"
                        currentSort={logSort}
                        onSort={(k) => setLogSort((prev) => toggleSort(prev, k))}
                      />
                      <SortableTh
                        label="Tindakan"
                        sortKey="action"
                        currentSort={logSort}
                        onSort={(k) => setLogSort((prev) => toggleSort(prev, k))}
                      />
                      <SortableTh
                        label="Koleksi"
                        sortKey="collection"
                        currentSort={logSort}
                        onSort={(k) => setLogSort((prev) => toggleSort(prev, k))}
                      />
                      <th className="py-3 px-4">Perincian</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paginatedLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50/60">
                        <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap tabular-nums">
                          {formatTimestampMY(log.createdAt)}
                        </td>
                        <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                          {log.actorUserId || log.actorUid}
                        </td>
                        <td className="py-3 px-4 font-mono text-emerald-800 whitespace-nowrap">
                          {log.action}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                          {log.targetCollection || '-'}
                        </td>
                        <td className="py-3 px-4 text-slate-700">{log.details || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="lg:hidden divide-y divide-slate-200">
                {paginatedLogs.map((log) => (
                  <div key={log.id} className="p-4 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-slate-900">{log.action}</span>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {formatTimestampMY(log.createdAt)}
                      </span>
                    </div>
                    <div className="text-slate-600">
                      Oleh <span className="font-mono font-semibold">{log.actorUserId || log.actorUid}</span>
                      {log.targetCollection ? ` · ${log.targetCollection}` : ''}
                    </div>
                    {log.details && <div className="text-slate-700">{log.details}</div>}
                  </div>
                ))}
              </div>

              <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-slate-600">
                <div className="flex items-center gap-2">
                  <span className="tabular-nums">
                    {(safeLogPage - 1) * logPageSize + 1}–
                    {Math.min(safeLogPage * logPageSize, filteredLogs.length)} daripada{' '}
                    {filteredLogs.length} log
                  </span>
                  <select
                    aria-label="Saiz halaman log audit"
                    value={logPageSize}
                    onChange={(e) => setLogPageSize(Number(e.target.value))}
                    className="px-2 py-1 border border-slate-300 rounded bg-white text-xs"
                  >
                    <option value={15}>15 / halaman</option>
                    <option value={30}>30 / halaman</option>
                    <option value={50}>50 / halaman</option>
                  </select>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safeLogPage <= 1}
                    onClick={() => setLogPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 bg-white disabled:opacity-40 min-h-[36px]"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>Sebelum</span>
                  </button>
                  <span className="px-2 font-mono tabular-nums">
                    {safeLogPage} / {totalLogPages}
                  </span>
                  <button
                    type="button"
                    disabled={safeLogPage >= totalLogPages}
                    onClick={() => setLogPage((p) => Math.min(totalLogPages, p + 1))}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 bg-white disabled:opacity-40 min-h-[36px]"
                  >
                    <span>Seterusnya</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
