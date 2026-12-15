import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { subscribeAssets } from '../services/assetService';
import {
  exportRemindersWorkbook,
  formatImportSummaryMessage,
  importRemindersFromFile,
} from '../services/excelDataService';
import { subscribeSystemSettings, updateSystemSettings } from '../services/firestoreService';
import {
  createReminder,
  detectSystemAlerts,
  subscribeReminders,
  syncAlertsToReminders,
  updateReminderAdmin,
  updateReminderQuickStatus,
  type DetectedAlertItem,
  type ReminderInput,
} from '../services/reminderService';
import { subscribeMaintenance } from '../services/transactionService';
import type {
  Asset,
  MaintenanceRecord,
  Reminder,
  ReminderPriority,
  ReminderStatus,
  SystemSetting,
} from '../types';
import { formatDateMY, toISODate } from '../utils/formatters';

const DEFAULT_REMINDER_TITLES = [
  'Servis Berkala Kenderaan / Motosikal',
  'Servis Aircond Rumah',
  'Tukar Penapis Air (Cuckoo / Coway)',
  'Pembaharuan Insurans & Cukai Jalan Kenderaan',
  'Pemeriksaan Keselamatan & Pendawaian Elektrik',
  'Servis Mesin Basuh / Peti Sejuk',
  'Pembaharuan Waranti Aset',
  'Penyelenggaraan Bateri & UPS',
  'Pemeriksaan Tangki Air / Pam',
  'Lain-lain Peringatan Keluarga',
];

type ReminderGroupTab = 'AKTIF_BERKUMPUL' | 'TERTUNGGAK' | 'HARI_INI' | 'AKAN_DATANG' | 'SELESAI_DITUNDA';
type ReminderFlashcardKey = 'OVERDUE' | 'TODAY' | 'UPCOMING' | 'ALERTS';

function addDaysISO(baseIso: string, days: number): string {
  const d = baseIso ? new Date(baseIso) : new Date();
  if (Number.isNaN(d.getTime())) return toISODate(new Date());
  d.setDate(d.getDate() + days);
  return toISODate(d);
}

function priorityLabel(p: ReminderPriority): string {
  switch (p) {
    case 'TINGGI':
      return 'Tinggi';
    case 'SEDERHANA':
      return 'Sederhana';
    case 'RENDAH':
    default:
      return 'Rendah';
  }
}

function priorityColorClass(p: ReminderPriority): string {
  switch (p) {
    case 'TINGGI':
      return 'text-red-700 font-semibold';
    case 'SEDERHANA':
      return 'text-amber-700 font-medium';
    case 'RENDAH':
    default:
      return 'text-slate-600';
  }
}

function statusLabelMy(s: ReminderStatus): string {
  switch (s) {
    case 'SELESAI':
      return 'Selesai';
    case 'DITUNDA':
      return 'Ditunda';
    case 'BELUM_SELESAI':
    default:
      return 'Belum Selesai';
  }
}

export function RemindersPage() {
  const { family, profile } = useAuth();
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [maintenance, setMaintenance] = useState<MaintenanceRecord[]>([]);
  const [settings, setSettings] = useState<SystemSetting | null>(null);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<ReminderGroupTab>('AKTIF_BERKUMPUL');
  const [searchTerm, setSearchTerm] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<'SEMUA' | ReminderPriority>('SEMUA');

  const [syncingAlerts, setSyncingAlerts] = useState(false);
  const [importingExcel, setImportingExcel] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingReminder, setEditingReminder] = useState<Reminder | null>(null);
  const [flashcardModal, setFlashcardModal] = useState<ReminderFlashcardKey | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'warning';
    message: string;
  } | null>(null);

  // Modal Form states
  const [title, setTitle] = useState('');
  const [assetId, setAssetId] = useState('');
  const [dueDate, setDueDate] = useState(toISODate(new Date()));
  const [priority, setPriority] = useState<ReminderPriority>('SEDERHANA');
  const [status, setStatus] = useState<ReminderStatus>('BELUM_SELESAI');
  const [description, setDescription] = useState('');
  const [addingCustomTitle, setAddingCustomTitle] = useState(false);
  const [customTitleInput, setCustomTitleInput] = useState('');
  const [savingCustomTitle, setSavingCustomTitle] = useState(false);

  const isAdmin = profile?.role === 'SUPER_ADMIN' || profile?.role === 'FAMILY_ADMIN';

  useEffect(() => {
    if (!family || !profile) return;
    setLoading(true);
    const unsubRem = subscribeReminders(family.id, profile.uid, (items) => {
      setReminders(items);
      setLoading(false);
    });
    const unsubAssets = subscribeAssets(family.id, profile.uid, setAssets);
    const unsubMaint = subscribeMaintenance(family.id, profile.uid, setMaintenance);
    const unsubSettings = subscribeSystemSettings(family.id, setSettings);
    return () => {
      unsubRem();
      unsubAssets();
      unsubMaint();
      unsubSettings();
    };
  }, [family, profile]);

  const assetMap = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);
  const linkableAssets = useMemo(
    () =>
      assets
        .filter((a) => a.status !== 'Diarkibkan')
        .sort((a, b) => a.name.localeCompare(b.name, 'ms')),
    [assets]
  );

  const allReminderTitles = useMemo(() => {
    const set = new Set(DEFAULT_REMINDER_TITLES);
    (settings?.customReminderTitles || []).forEach((t) => set.add(t));
    if (title && !set.has(title)) set.add(title);
    return Array.from(set);
  }, [settings?.customReminderTitles, title]);

  // Live Automated Alerts Detection (Maintenance due/overdue & Warranty expiring/expired)
  const detectedAlerts = useMemo(
    () => detectSystemAlerts({ assets, maintenance, reminders, settings }),
    [assets, maintenance, reminders, settings]
  );

  const unsavedAlerts = useMemo(
    () => detectedAlerts.filter((a) => !a.alreadySaved),
    [detectedAlerts]
  );

  const todayStr = toISODate(new Date());

  // Categorized reminders
  const categorized = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const matches = reminders.filter((r) => {
      if (priorityFilter !== 'SEMUA' && r.priority !== priorityFilter) return false;
      if (!q) return true;
      const assetName = r.assetId ? assetMap.get(r.assetId)?.name || '' : '';
      return (
        r.title.toLowerCase().includes(q) ||
        (r.description || '').toLowerCase().includes(q) ||
        assetName.toLowerCase().includes(q)
      );
    });

    const overdue = matches.filter((r) => r.status !== 'SELESAI' && r.dueDate < todayStr);
    const today = matches.filter((r) => r.status !== 'SELESAI' && r.dueDate === todayStr);
    const upcoming = matches.filter((r) => r.status !== 'SELESAI' && r.dueDate > todayStr);
    const doneOrPostponed = matches.filter(
      (r) => r.status === 'SELESAI' || r.status === 'DITUNDA'
    );

    return { overdue, today, upcoming, doneOrPostponed };
  }, [reminders, searchTerm, priorityFilter, assetMap, todayStr]);

  const handleSyncAllAlerts = async () => {
    if (!family || !profile || unsavedAlerts.length === 0) return;
    setSyncingAlerts(true);
    try {
      const count = await syncAlertsToReminders(family, profile, unsavedAlerts);
      setFeedback({
        type: 'success',
        message: `${count} peringatan servis dan waranti automatik telah disegerakkan ke senarai peringatan.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal menyegerakkan peringatan automatik.',
      });
    } finally {
      setSyncingAlerts(false);
    }
  };

  const handleSaveSingleAlert = async (alert: DetectedAlertItem) => {
    if (!family || !profile) return;
    setBusyId(alert.dedupeKey);
    try {
      await createReminder(family, profile, {
        assetId: alert.assetId,
        title: alert.title,
        description: alert.description,
        dueDate: alert.dueDate,
        priority: alert.priority,
        status: 'BELUM_SELESAI',
        dedupeKey: alert.dedupeKey,
      });
      setFeedback({
        type: 'success',
        message: `Amaran "${alert.title}" disimpan sebagai peringatan aktif.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal menyimpan peringatan.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleQuickComplete = async (reminder: Reminder) => {
    if (!family || !profile || reminder.status === 'SELESAI') return;
    setBusyId(reminder.id);
    try {
      await updateReminderQuickStatus(reminder, family, profile, 'SELESAI');
      setFeedback({
        type: 'success',
        message: `Peringatan "${reminder.title}" ditandakan selesai.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal mengemas kini status peringatan.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleQuickPostpone = async (reminder: Reminder) => {
    if (!family || !profile || reminder.status === 'SELESAI') return;
    const base = reminder.dueDate > todayStr ? reminder.dueDate : todayStr;
    const nextDate = addDaysISO(base, 7);
    setBusyId(reminder.id);
    try {
      await updateReminderQuickStatus(reminder, family, profile, 'DITUNDA', nextDate);
      setFeedback({
        type: 'success',
        message: `Peringatan "${reminder.title}" ditunda 7 hari ke ${formatDateMY(nextDate)}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal menunda peringatan.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const openCreateModal = () => {
    setEditingReminder(null);
    setTitle('');
    setAssetId('');
    setDueDate(toISODate(new Date()));
    setPriority('SEDERHANA');
    setStatus('BELUM_SELESAI');
    setDescription('');
    setAddingCustomTitle(false);
    setCustomTitleInput('');
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (r: Reminder) => {
    setEditingReminder(r);
    setTitle(r.title);
    setAssetId(r.assetId || '');
    setDueDate(r.dueDate || toISODate(new Date()));
    setPriority(r.priority);
    setStatus(r.status);
    setDescription(r.description || '');
    setAddingCustomTitle(false);
    setCustomTitleInput('');
    setFormError('');
    setModalOpen(true);
  };

  const handleSaveCustomTitle = async () => {
    if (!family || !profile) return;
    const trimmed = customTitleInput.trim();
    if (trimmed.length < 2) {
      setFormError('Tajuk peringatan baharu mestilah sekurang-kurangnya 2 aksara.');
      return;
    }
    const currentList = settings?.customReminderTitles || [];
    if (allReminderTitles.some((t) => t.toLowerCase() === trimmed.toLowerCase())) {
      const matched = allReminderTitles.find((t) => t.toLowerCase() === trimmed.toLowerCase()) || trimmed;
      setTitle(matched);
      setAddingCustomTitle(false);
      setCustomTitleInput('');
      return;
    }
    setSavingCustomTitle(true);
    setFormError('');
    try {
      const updated = [...currentList, trimmed];
      await updateSystemSettings(
        family.id,
        {
          warrantyAlertDays: settings?.warrantyAlertDays ?? 30,
          serviceAlertDays: settings?.serviceAlertDays ?? 14,
          enableAuditTrail: settings?.enableAuditTrail ?? true,
          customReminderTitles: updated,
        },
        profile,
        family.ownerUid
      );
      setTitle(trimmed);
      setAddingCustomTitle(false);
      setCustomTitleInput('');
      setFeedback({
        type: 'success',
        message: `Tajuk baharu "${trimmed}" berjaya ditambah.`,
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan tajuk baharu.');
    } finally {
      setSavingCustomTitle(false);
    }
  };

  const handleSubmitModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!family || !profile) return;

    const trimmedTitle = title.trim();
    if (trimmedTitle.length < 2) {
      setFormError('Tajuk peringatan mestilah sekurang-kurangnya 2 aksara.');
      return;
    }
    if (!dueDate || dueDate.length < 8) {
      setFormError('Sila pilih tarikh akhir peringatan yang sah.');
      return;
    }

    const input: ReminderInput = {
      title: trimmedTitle,
      assetId: assetId || undefined,
      dueDate,
      priority,
      status,
      description: description.trim() || undefined,
    };

    setSubmitting(true);
    setFormError('');
    try {
      if (editingReminder && isAdmin) {
        await updateReminderAdmin(editingReminder, family, profile, input);
        setFeedback({
          type: 'success',
          message: `Peringatan "${trimmedTitle}" berjaya dikemas kini.`,
        });
      } else {
        await createReminder(family, profile, input);
        setFeedback({
          type: 'success',
          message: `Peringatan "${trimmedTitle}" berjaya dicipta.`,
        });
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Ralat semasa menyimpan peringatan.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportReminders = () => {
    if (!family || !isAdmin) return;
    exportRemindersWorkbook(reminders, assets, family.name);
    setFeedback({
      type: 'success',
      message: `${reminders.length} rekod peringatan telah dimuat turun dalam fail Excel (.xlsx).`,
    });
  };

  const handleImportRemindersFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !family || !profile || !isAdmin) return;

    setImportingExcel(true);
    setFeedback(null);
    try {
      const summary = await importRemindersFromFile(file, family, profile, reminders, assets);
      setFeedback({
        type: summary.skipped > 0 ? 'warning' : 'success',
        message: formatImportSummaryMessage('Peringatan', summary),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal memuat naik fail Excel peringatan.',
      });
    } finally {
      setImportingExcel(false);
    }
  };

  if (!family || !profile) return null;

  const renderReminderSection = (
    heading: string,
    items: Reminder[],
    tone: 'overdue' | 'today' | 'upcoming' | 'done'
  ) => {
    const headerAccent =
      tone === 'overdue'
        ? 'text-red-700'
        : tone === 'today'
          ? 'text-amber-700'
          : tone === 'upcoming'
            ? 'text-emerald-700'
            : 'text-slate-600';

    return (
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
          <h3 className={`text-xs font-bold uppercase tracking-wider ${headerAccent}`}>
            {heading}
          </h3>
          <span className="font-mono text-xs font-semibold text-slate-600 tabular-nums">
            {items.length} rekod
          </span>
        </div>

        {items.length === 0 ? (
          <div className="px-5 py-6 text-xs text-slate-500">
            Tiada peringatan dalam kumpulan ini.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {items.map((r) => {
              const linkedAsset = r.assetId ? assetMap.get(r.assetId) : undefined;
              const isBusy = busyId === r.id;
              return (
                <div
                  key={r.id}
                  className="p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-slate-50/70"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-sm font-semibold text-slate-900">{r.title}</span>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span className={`text-xs ${priorityColorClass(r.priority)}`}>
                        Keutamaan {priorityLabel(r.priority)}
                      </span>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span className="text-xs text-slate-500">{statusLabelMy(r.status)}</span>
                    </div>

                    {r.description && (
                      <p className="text-xs text-slate-600 leading-relaxed">{r.description}</p>
                    )}

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                      <span className="font-mono font-medium text-slate-700 tabular-nums">
                        Tarikh akhir: {formatDateMY(r.dueDate)}
                      </span>
                      {linkedAsset && (
                        <span>
                          Aset:{' '}
                          <Link
                            to={`/aset/${linkedAsset.id}`}
                            className="text-emerald-700 hover:underline font-medium"
                          >
                            {linkedAsset.name}
                          </Link>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {r.status !== 'SELESAI' && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleQuickComplete(r)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold min-h-[44px]"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Selesai</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleQuickPostpone(r)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 text-xs font-medium min-h-[44px]"
                        >
                          <Clock className="w-3.5 h-3.5" />
                          <span>Tunda +7 Hari</span>
                        </button>
                      </>
                    )}
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => openEditModal(r)}
                        className="inline-flex items-center justify-center p-2.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 min-h-[44px]"
                        aria-label={`Sunting ${r.title}`}
                        title="Sunting"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">
            Peringatan &amp; Amaran Penyelenggaraan
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Pantau jadual servis tertunggak, servis akan datang, tamat tempoh waranti dan peringatan keluarga.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={handleExportReminders}
                disabled={loading}
                className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 text-xs font-semibold whitespace-nowrap min-h-[44px]"
              >
                <Download className="w-4 h-4 text-emerald-700" />
                <span>Muat Turun</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleImportRemindersFile}
                className="hidden"
                aria-label="Muat naik fail Excel peringatan"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={importingExcel}
                className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 text-xs font-semibold whitespace-nowrap min-h-[44px]"
              >
                <Upload className={`w-4 h-4 text-indigo-700 ${importingExcel ? 'animate-pulse' : ''}`} />
                <span>{importingExcel ? 'Memuat naik...' : 'Muat Naik'}</span>
              </button>
            </>
          )}
          {unsavedAlerts.length > 0 && (
            <button
              type="button"
              disabled={syncingAlerts}
              onClick={handleSyncAllAlerts}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold whitespace-nowrap min-h-[44px]"
            >
              <RefreshCw className={`w-4 h-4 ${syncingAlerts ? 'animate-spin' : ''}`} />
              <span>Segerak {unsavedAlerts.length} Amaran Automatik</span>
            </button>
          )}
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap min-h-[44px]"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Peringatan</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`p-3.5 rounded-lg border text-xs font-medium flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : feedback.type === 'warning'
                ? 'bg-amber-50 border-amber-200 text-amber-800'
                : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <span>{feedback.message}</span>
          <button type="button" onClick={() => setFeedback(null)} aria-label="Tutup mesej">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => setFlashcardModal('OVERDUE')}
          className="text-left bg-gradient-to-br from-rose-600 to-pink-700 text-white rounded-2xl p-4 shadow-sm hover:shadow-md hover:brightness-105 active:scale-[0.99] transition-all cursor-pointer flex flex-col justify-between"
        >
          <div className="text-xs font-semibold text-rose-100">Peringatan Tertunggak</div>
          <div className="font-mono text-2xl font-bold text-white mt-1 tabular-nums">
            {categorized.overdue.length}
          </div>
          <div className="text-[11px] text-rose-100/90 mt-2">Klik untuk perincian →</div>
        </button>
        <button
          type="button"
          onClick={() => setFlashcardModal('TODAY')}
          className="text-left bg-gradient-to-br from-amber-500 to-orange-600 text-white rounded-2xl p-4 shadow-sm hover:shadow-md hover:brightness-105 active:scale-[0.99] transition-all cursor-pointer flex flex-col justify-between"
        >
          <div className="text-xs font-semibold text-amber-100">Perlu Tindakan Hari Ini</div>
          <div className="font-mono text-2xl font-bold text-white mt-1 tabular-nums">
            {categorized.today.length}
          </div>
          <div className="text-[11px] text-amber-100/90 mt-2">Klik untuk perincian →</div>
        </button>
        <button
          type="button"
          onClick={() => setFlashcardModal('UPCOMING')}
          className="text-left bg-gradient-to-br from-emerald-600 to-teal-700 text-white rounded-2xl p-4 shadow-sm hover:shadow-md hover:brightness-105 active:scale-[0.99] transition-all cursor-pointer flex flex-col justify-between"
        >
          <div className="text-xs font-semibold text-emerald-100">Peringatan Akan Datang</div>
          <div className="font-mono text-2xl font-bold text-white mt-1 tabular-nums">
            {categorized.upcoming.length}
          </div>
          <div className="text-[11px] text-emerald-100/90 mt-2">Klik untuk perincian →</div>
        </button>
        <button
          type="button"
          onClick={() => setFlashcardModal('ALERTS')}
          className="text-left bg-gradient-to-br from-purple-600 to-indigo-800 text-white rounded-2xl p-4 shadow-sm hover:shadow-md hover:brightness-105 active:scale-[0.99] transition-all cursor-pointer flex flex-col justify-between"
        >
          <div className="text-xs font-semibold text-purple-100">Amaran Servis &amp; Waranti</div>
          <div className="font-mono text-2xl font-bold text-white mt-1 tabular-nums">
            {detectedAlerts.length}
          </div>
          <div className="text-[11px] text-purple-100/90 mt-2 tabular-nums">
            Servis ≤ {settings?.serviceAlertDays ?? 14}h · Waranti ≤ {settings?.warrantyAlertDays ?? 30}h · Perincian →
          </div>
        </button>
      </div>

      {/* Live Automated Alerts Panel */}
      {detectedAlerts.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                Amaran Automatik Servis &amp; Tamat Tempoh Waranti
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Dikesan secara masa nyata daripada tarikh servis seterusnya dan tarikh tamat waranti aset anda.
              </p>
            </div>
            {unsavedAlerts.length > 0 && (
              <button
                type="button"
                disabled={syncingAlerts}
                onClick={handleSyncAllAlerts}
                className="text-xs font-semibold text-emerald-700 hover:underline self-start sm:self-auto"
              >
                Simpan semua ({unsavedAlerts.length}) ke Peringatan
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-100">
            {detectedAlerts.map((alert) => (
              <div
                key={alert.dedupeKey}
                className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  {alert.source === 'SERVIS' ? (
                    <Wrench
                      className={`w-4 h-4 mt-0.5 shrink-0 ${
                        alert.severity === 'TERTUNGGAK' ? 'text-red-600' : 'text-amber-600'
                      }`}
                    />
                  ) : (
                    <ShieldAlert
                      className={`w-4 h-4 mt-0.5 shrink-0 ${
                        alert.severity === 'TERTUNGGAK' ? 'text-red-600' : 'text-amber-600'
                      }`}
                    />
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2">
                      <Link
                        to={`/aset/${alert.assetId}`}
                        className="text-xs font-bold text-slate-900 hover:text-emerald-700 hover:underline"
                      >
                        {alert.title}
                      </Link>
                      <span className="text-slate-300">·</span>
                      <span
                        className={`text-[11px] font-semibold ${
                          alert.severity === 'TERTUNGGAK' ? 'text-red-700' : 'text-amber-700'
                        }`}
                      >
                        {alert.severity === 'TERTUNGGAK' ? 'Tertunggak / Tamat' : 'Hampir Tiba'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 mt-0.5">{alert.description}</p>
                  </div>
                </div>

                <div className="shrink-0">
                  {alert.alreadySaved ? (
                    <span className="text-xs font-medium text-emerald-700">
                      Sudah dalam senarai peringatan
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={busyId === alert.dedupeKey}
                      onClick={() => handleSaveSingleAlert(alert)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-600 text-emerald-700 hover:bg-emerald-50 text-xs font-semibold min-h-[38px]"
                    >
                      <Bell className="w-3.5 h-3.5" />
                      <span>Simpan sebagai Peringatan</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tabs & Filter */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200">
          {(
            [
              { id: 'AKTIF_BERKUMPUL', label: 'Semua Aktif (Berkumpul)' },
              { id: 'TERTUNGGAK', label: `Tertunggak (${categorized.overdue.length})` },
              { id: 'HARI_INI', label: `Hari Ini (${categorized.today.length})` },
              { id: 'AKAN_DATANG', label: `Akan Datang (${categorized.upcoming.length})` },
              {
                id: 'SELESAI_DITUNDA',
                label: `Selesai & Ditunda (${categorized.doneOrPostponed.length})`,
              },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors min-h-[44px] ${
                activeTab === t.id
                  ? 'border-emerald-600 text-emerald-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-8 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Cari tajuk peringatan, aset atau catatan..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
            />
          </div>
          <div className="md:col-span-4">
            <select
              aria-label="Tapis keutamaan peringatan"
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value as 'SEMUA' | ReminderPriority)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
            >
              <option value="SEMUA">Semua Tahap Keutamaan</option>
              <option value="TINGGI">Keutamaan Tinggi</option>
              <option value="SEDERHANA">Keutamaan Sederhana</option>
              <option value="RENDAH">Keutamaan Rendah</option>
            </select>
          </div>
        </div>
      </div>

      {/* Grouped Reminders Content */}
      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
          Memuatkan senarai peringatan keluarga...
        </div>
      ) : reminders.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <Bell className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          <h3 className="text-sm font-semibold text-slate-800">Tiada Rekod Peringatan</h3>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
            Belum ada peringatan dicipta. Anda boleh menambah peringatan baharu atau menyegerakkan amaran servis dan waranti secara automatik di atas.
          </p>
        </div>
      ) : activeTab === 'AKTIF_BERKUMPUL' ? (
        <div className="space-y-5">
          {renderReminderSection('Tertunggak', categorized.overdue, 'overdue')}
          {renderReminderSection('Hari Ini', categorized.today, 'today')}
          {renderReminderSection('Akan Datang', categorized.upcoming, 'upcoming')}
        </div>
      ) : activeTab === 'TERTUNGGAK' ? (
        renderReminderSection('Peringatan Tertunggak', categorized.overdue, 'overdue')
      ) : activeTab === 'HARI_INI' ? (
        renderReminderSection('Peringatan Hari Ini', categorized.today, 'today')
      ) : activeTab === 'AKAN_DATANG' ? (
        renderReminderSection('Peringatan Akan Datang', categorized.upcoming, 'upcoming')
      ) : (
        renderReminderSection('Selesai & Ditunda', categorized.doneOrPostponed, 'done')
      )}

      {/* Create / Edit Reminder Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reminder-modal-title"
        >
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 id="reminder-modal-title" className="text-base font-bold text-slate-900">
                {editingReminder ? 'Kemaskini Peringatan' : 'Tambah Peringatan Baharu'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-2 text-slate-400 hover:text-slate-700 rounded-lg"
                aria-label="Tutup modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitModal} className="overflow-y-auto p-5 space-y-4">
              {formError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {formError}
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    Tajuk Peringatan <span className="text-red-600">*</span>
                  </label>
                  {isAdmin && !addingCustomTitle && (
                    <button
                      type="button"
                      onClick={() => {
                        setAddingCustomTitle(true);
                        setCustomTitleInput('');
                      }}
                      className="text-xs font-semibold text-emerald-700 hover:underline py-1"
                    >
                      + Tambah Tajuk Baharu
                    </button>
                  )}
                </div>

                {addingCustomTitle && (
                  <div className="mb-2.5 p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                    <label className="block text-[11px] font-semibold text-slate-700">
                      Masukkan Tajuk Peringatan Baharu
                    </label>
                    <input
                      type="text"
                      value={customTitleInput}
                      onChange={(e) => setCustomTitleInput(e.target.value)}
                      placeholder="cth: Servis Penapis Kolam / Pembersihan Tangki"
                      maxLength={120}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setAddingCustomTitle(false);
                          setCustomTitleInput('');
                        }}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 min-h-[40px]"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        disabled={savingCustomTitle}
                        onClick={handleSaveCustomTitle}
                        className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold min-h-[40px]"
                      >
                        {savingCustomTitle ? 'Menyimpan...' : 'Simpan Tajuk'}
                      </button>
                    </div>
                  </div>
                )}

                <select
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                >
                  <option value="">-- Pilih Tajuk Peringatan --</option>
                  {allReminderTitles.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tarikh Akhir <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Keutamaan
                  </label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as ReminderPriority)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  >
                    <option value="TINGGI">Tinggi</option>
                    <option value="SEDERHANA">Sederhana</option>
                    <option value="RENDAH">Rendah</option>
                  </select>
                </div>

                <div className={editingReminder ? '' : 'sm:col-span-2'}>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Pautkan ke Aset (Pilihan)
                  </label>
                  <select
                    value={assetId}
                    onChange={(e) => setAssetId(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  >
                    <option value="">-- Tiada pautan aset --</option>
                    {linkableAssets.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.assetCode})
                      </option>
                    ))}
                  </select>
                </div>

                {editingReminder && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Status
                    </label>
                    <select
                      value={status}
                      onChange={(e) => setStatus(e.target.value as ReminderStatus)}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                    >
                      <option value="BELUM_SELESAI">Belum Selesai</option>
                      <option value="DITUNDA">Ditunda</option>
                      <option value="SELESAI">Selesai</option>
                    </select>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Keterangan / Catatan
                </label>
                <textarea
                  rows={3}
                  maxLength={400}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Perincian tindakan yang perlu diambil..."
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold min-h-[44px]"
                >
                  {submitting
                    ? 'Menyimpan...'
                    : editingReminder
                      ? 'Simpan Perubahan'
                      : 'Simpan Peringatan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Modal Perincian Flashcard */}
      {flashcardModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  {flashcardModal === 'OVERDUE' && `Perincian Peringatan Tertunggak (${categorized.overdue.length})`}
                  {flashcardModal === 'TODAY' && `Perincian Perlu Tindakan Hari Ini (${categorized.today.length})`}
                  {flashcardModal === 'UPCOMING' && `Perincian Peringatan Akan Datang (${categorized.upcoming.length})`}
                  {flashcardModal === 'ALERTS' && `Perincian Amaran Servis & Waranti (${detectedAlerts.length})`}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {flashcardModal === 'ALERTS'
                    ? `Mengesan jadual servis dalam ${settings?.serviceAlertDays ?? 14} hari dan tamat waranti dalam ${settings?.warrantyAlertDays ?? 30} hari.`
                    : 'Anda boleh mengemaskini status atau membuka aset berkaitan secara terus.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFlashcardModal(null)}
                className="p-2 text-slate-400 hover:text-slate-700 rounded-lg"
                aria-label="Tutup perincian"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto p-5 space-y-3">
              {flashcardModal === 'ALERTS' ? (
                detectedAlerts.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-500">
                    Tiada amaran servis atau waranti dikesan buat masa ini.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                    {detectedAlerts.map((alert) => (
                      <div key={alert.dedupeKey} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-x-2">
                            <Link
                              to={`/aset/${alert.assetId}`}
                              onClick={() => setFlashcardModal(null)}
                              className="text-xs font-bold text-slate-900 hover:text-emerald-700 hover:underline"
                            >
                              {alert.title}
                            </Link>
                            <span
                              className={`text-[11px] font-semibold ${
                                alert.severity === 'TERTUNGGAK' ? 'text-red-700' : 'text-amber-700'
                              }`}
                            >
                              · {alert.severity === 'TERTUNGGAK' ? 'Tertunggak / Tamat' : 'Hampir Tiba'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600">{alert.description}</p>
                          <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                            Tarikh Sasaran: {formatDateMY(alert.dueDate)} · Sumber: {alert.source}
                          </div>
                        </div>
                        <div className="shrink-0">
                          {alert.alreadySaved ? (
                            <span className="text-xs font-medium text-emerald-700">Sudah disimpan</span>
                          ) : (
                            <button
                              type="button"
                              disabled={busyId === alert.dedupeKey}
                              onClick={() => handleSaveSingleAlert(alert)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-600 text-emerald-700 hover:bg-emerald-50 text-xs font-semibold min-h-[38px]"
                            >
                              <Bell className="w-3.5 h-3.5" />
                              <span>Simpan</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )
              ) : (() => {
                const list =
                  flashcardModal === 'OVERDUE'
                    ? categorized.overdue
                    : flashcardModal === 'TODAY'
                      ? categorized.today
                      : categorized.upcoming;
                if (list.length === 0) {
                  return (
                    <div className="py-8 text-center text-xs text-slate-500">
                      Tiada rekod peringatan dalam kategori ini.
                    </div>
                  );
                }
                return (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                    {list.map((r) => {
                      const linkedAsset = r.assetId ? assetMap.get(r.assetId) : undefined;
                      const isBusy = busyId === r.id;
                      return (
                        <div key={r.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-x-2">
                              <span className="text-xs font-bold text-slate-900">{r.title}</span>
                              <span className={`text-[11px] ${priorityColorClass(r.priority)}`}>
                                · {priorityLabel(r.priority)}
                              </span>
                            </div>
                            {r.description && <p className="text-xs text-slate-600">{r.description}</p>}
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                              <span className="font-mono font-medium text-slate-700 tabular-nums">
                                Tarikh Akhir: {formatDateMY(r.dueDate)}
                              </span>
                              {linkedAsset && (
                                <Link
                                  to={`/aset/${linkedAsset.id}`}
                                  onClick={() => setFlashcardModal(null)}
                                  className="text-emerald-700 hover:underline font-medium"
                                >
                                  Aset: {linkedAsset.name}
                                </Link>
                              )}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            {r.status !== 'SELESAI' && (
                              <>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleQuickComplete(r)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold min-h-[36px]"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>Selesai</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleQuickPostpone(r)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 text-xs font-medium min-h-[36px]"
                                >
                                  <Clock className="w-3.5 h-3.5" />
                                  <span>+7 Hari</span>
                                </button>
                              </>
                            )}
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() => {
                                  setFlashcardModal(null);
                                  openEditModal(r);
                                }}
                                className="inline-flex items-center justify-center px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 min-h-[36px]"
                                aria-label={`Sunting ${r.title}`}
                                title="Sunting"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end">
              <button
                type="button"
                onClick={() => setFlashcardModal(null)}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold min-h-[40px]"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
