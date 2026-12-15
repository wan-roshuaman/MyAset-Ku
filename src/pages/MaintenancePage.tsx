import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Calendar,
  Car,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  ExternalLink,
  FileText,
  Gauge,
  Plus,
  Search,
  Trash2,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import { SortableTh, toggleSort, type SortState } from '../components/SortableTh';
import { useAuth } from '../contexts/AuthContext';
import { subscribeAssets } from '../services/assetService';
import {
  exportMaintenanceWorkbook,
  formatImportSummaryMessage,
  importMaintenanceFromFile,
} from '../services/excelDataService';
import { subscribeCategories } from '../services/firestoreService';
import {
  createMaintenance,
  deleteMaintenance,
  subscribeMaintenance,
  updateMaintenance,
  type MaintenanceInput,
} from '../services/transactionService';
import type { Asset, Category, MaintenanceRecord } from '../types';
import { formatDateMY, formatRM, toISODate, VALIDATION_LIMITS } from '../utils/formatters';

type MaintSortKey = 'maintenanceDate' | 'maintenanceType' | 'serviceProvider' | 'odometer' | 'cost';
type ServiceMode = 'KENDERAAN' | 'BUKAN_KENDERAAN';

const VEHICLE_PRESET_SERVICE_TYPES = [
  'Tukar minyak enjin / minyak hitam',
  'Tukar penapis minyak & penapis udara',
  'Servis penuh berkala',
  'Tukar belting / CVT / rantai',
  'Tukar bateri kenderaan',
  'Tukar tayar / penjajaran',
  'Servis brek',
  'Servis penghawa dingin kenderaan',
  'Pemeriksaan & pembaikan am kenderaan',
];

const NON_VEHICLE_PRESET_SERVICE_TYPES = [
  'Servis penyaman udara (Aircond)',
  'Tukar penapis air / servis penapis',
  'Pembaikan peralatan elektrik',
  'Servis mesin basuh / peti sejuk',
  'Penyelenggaraan perabot & kelengkapan rumah',
  'Pemeriksaan & penyelenggaraan am',
];

const ALL_PRESET_SERVICE_TYPES = new Set([
  ...VEHICLE_PRESET_SERVICE_TYPES,
  ...NON_VEHICLE_PRESET_SERVICE_TYPES,
]);

type MaintTab = 'SEMUA' | 'KENDERAAN' | 'PERALATAN';

function addMonthsISO(baseIso: string, months: number): string {
  const d = baseIso ? new Date(baseIso) : new Date();
  if (Number.isNaN(d.getTime())) return toISODate(new Date());
  d.setMonth(d.getMonth() + months);
  return toISODate(d);
}

export function MaintenancePage() {
  const { family, profile } = useAuth();
  const [records, setRecords] = useState<MaintenanceRecord[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<MaintTab>('SEMUA');
  const [searchTerm, setSearchTerm] = useState('');
  const [assetFilter, setAssetFilter] = useState('SEMUA');
  const [yearFilter, setYearFilter] = useState('SEMUA');
  const [maintSort, setMaintSort] = useState<SortState<MaintSortKey>>({
    key: 'maintenanceDate',
    dir: 'desc',
  });
  const [vehiclePage, setVehiclePage] = useState(1);
  const [nonVehiclePage, setNonVehiclePage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<MaintenanceRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MaintenanceRecord | null>(null);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [flashcardModal, setFlashcardModal] = useState<
    'TOTAL_COST' | 'TOTAL_COUNT' | 'VEHICLE' | 'UPCOMING' | null
  >(null);
  const [submitting, setSubmitting] = useState(false);
  const [importingExcel, setImportingExcel] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [formError, setFormError] = useState('');
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'warning';
    message: string;
  } | null>(null);

  // Form states
  const [serviceMode, setServiceMode] = useState<ServiceMode>('KENDERAAN');
  const [assetId, setAssetId] = useState('');
  const [maintenanceDate, setMaintenanceDate] = useState(toISODate(new Date()));
  const [serviceTypeSelect, setServiceTypeSelect] = useState(VEHICLE_PRESET_SERVICE_TYPES[0]);
  const [customServiceType, setCustomServiceType] = useState('');
  const [cost, setCost] = useState('0');
  const [odometer, setOdometer] = useState('');
  const [nextServiceDate, setNextServiceDate] = useState('');
  const [nextServiceOdometer, setNextServiceOdometer] = useState('');
  const [partsReplaced, setPartsReplaced] = useState('');
  const [serviceProvider, setServiceProvider] = useState('');
  const [description, setDescription] = useState('');
  const [notes, setNotes] = useState('');
  const [existingReceiptUrl, setExistingReceiptUrl] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);

  const isAdmin = profile?.role === 'SUPER_ADMIN' || profile?.role === 'FAMILY_ADMIN';

  useEffect(() => {
    if (!family || !profile) return;
    setLoading(true);
    const unsubMaint = subscribeMaintenance(family.id, profile.uid, (items) => {
      setRecords(items);
      setLoading(false);
    });
    const unsubAssets = subscribeAssets(family.id, profile.uid, setAssets);
    const unsubCats = subscribeCategories(family.id, profile.uid, setCategories);
    return () => {
      unsubMaint();
      unsubAssets();
      unsubCats();
    };
  }, [family, profile]);

  const assetMap = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);
  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const vehicleCategoryIds = useMemo(() => {
    return new Set(
      categories
        .filter((c) => ['KENDERAAN', 'MOTOSIKAL'].includes(c.code.toUpperCase()))
        .map((c) => c.id)
    );
  }, [categories]);

  const isVehicleAsset = (asset?: Asset, record?: MaintenanceRecord) => {
    if (asset && vehicleCategoryIds.has(asset.categoryId)) return true;
    const catName = (asset?.categoryName || '').toLowerCase();
    const subName = (asset?.subcategory || '').toLowerCase();
    if (
      catName.includes('kenderaan') ||
      catName.includes('kereta') ||
      catName.includes('motosikal') ||
      subName.includes('kenderaan') ||
      subName.includes('kereta') ||
      subName.includes('motosikal')
    ) {
      return true;
    }
    if (record && (record.odometer !== undefined || record.nextServiceOdometer !== undefined)) {
      return true;
    }
    return false;
  };

  const linkableAssets = useMemo(
    () =>
      assets
        .filter((a) => a.status !== 'Diarkibkan')
        .sort((a, b) => a.name.localeCompare(b.name, 'ms')),
    [assets]
  );

  const linkableVehicleAssets = useMemo(
    () => linkableAssets.filter((a) => isVehicleAsset(a)),
    [linkableAssets, vehicleCategoryIds]
  );

  const linkableNonVehicleAssets = useMemo(
    () => linkableAssets.filter((a) => !isVehicleAsset(a)),
    [linkableAssets, vehicleCategoryIds]
  );

  const availableYears = useMemo(() => {
    const years = new Set<string>([String(new Date().getFullYear())]);
    records.forEach((r) => {
      if (r.maintenanceDate && r.maintenanceDate.length >= 4) {
        years.add(r.maintenanceDate.slice(0, 4));
      }
    });
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [records]);

  // Summary KPIs
  const summary = useMemo(() => {
    const todayStr = toISODate(new Date());
    const totalCost = records.reduce((sum, r) => sum + (r.cost || 0), 0);
    const vehicleRecords = records.filter((r) => isVehicleAsset(assetMap.get(r.assetId), r));
    const vehicleCost = vehicleRecords.reduce((sum, r) => sum + (r.cost || 0), 0);
    const upcomingCount = records.filter(
      (r) => r.nextServiceDate && r.nextServiceDate >= todayStr
    ).length;

    return {
      totalCost,
      totalCount: records.length,
      vehicleCost,
      vehicleCount: vehicleRecords.length,
      upcomingCount,
    };
  }, [records, assetMap, vehicleCategoryIds]);

  // Vehicle / Motorcycle per-asset overview
  const vehicleSummaries = useMemo(() => {
    const vehicles = assets.filter(
      (a) => a.status !== 'Diarkibkan' && isVehicleAsset(a)
    );
    return vehicles.map((veh) => {
      const vehLogs = records
        .filter((r) => r.assetId === veh.id)
        .sort((a, b) => (b.maintenanceDate || '').localeCompare(a.maintenanceDate || ''));
      const totalCost = vehLogs.reduce((s, r) => s + (r.cost || 0), 0);
      const latest = vehLogs[0];
      const latestOdo = vehLogs.find((r) => r.odometer !== undefined)?.odometer;
      const nextService = vehLogs.find((r) => r.nextServiceDate || r.nextServiceOdometer !== undefined);
      return {
        asset: veh,
        serviceCount: vehLogs.length,
        totalCost,
        lastServiceDate: latest?.maintenanceDate,
        lastServiceType: latest?.maintenanceType,
        latestOdometer: latestOdo,
        nextServiceDate: nextService?.nextServiceDate,
        nextServiceOdometer: nextService?.nextServiceOdometer,
      };
    });
  }, [assets, records, vehicleCategoryIds]);

  const filteredRecords = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = records.filter((r) => {
      const asset = assetMap.get(r.assetId);
      const veh = isVehicleAsset(asset, r);

      if (activeTab === 'KENDERAAN' && !veh) return false;
      if (activeTab === 'PERALATAN' && veh) return false;
      if (assetFilter !== 'SEMUA' && r.assetId !== assetFilter) return false;
      if (yearFilter !== 'SEMUA' && !(r.maintenanceDate || '').startsWith(yearFilter)) return false;

      if (!q) return true;
      return (
        r.maintenanceCode.toLowerCase().includes(q) ||
        r.maintenanceType.toLowerCase().includes(q) ||
        (asset?.name || '').toLowerCase().includes(q) ||
        (asset?.assetCode || '').toLowerCase().includes(q) ||
        (r.partsReplaced || '').toLowerCase().includes(q) ||
        (r.serviceProvider || '').toLowerCase().includes(q) ||
        (r.description || '').toLowerCase().includes(q)
      );
    });

    const dir = maintSort.dir === 'asc' ? 1 : -1;
    return list.sort((a, b) => {
      switch (maintSort.key) {
        case 'maintenanceType': {
          const assetCmp = (assetMap.get(a.assetId)?.name || '').localeCompare(
            assetMap.get(b.assetId)?.name || '',
            'ms'
          );
          if (assetCmp !== 0) return assetCmp * dir;
          return a.maintenanceType.localeCompare(b.maintenanceType, 'ms') * dir;
        }
        case 'serviceProvider':
          return (a.serviceProvider || a.partsReplaced || '').localeCompare(
            b.serviceProvider || b.partsReplaced || '',
            'ms'
          ) * dir;
        case 'odometer':
          return ((a.odometer ?? -1) - (b.odometer ?? -1)) * dir;
        case 'cost':
          return ((a.cost || 0) - (b.cost || 0)) * dir;
        case 'maintenanceDate':
        default: {
          const cmp = (a.maintenanceDate || '').localeCompare(b.maintenanceDate || '');
          if (cmp !== 0) return cmp * dir;
          return a.maintenanceCode.localeCompare(b.maintenanceCode, 'ms') * dir;
        }
      }
    });
  }, [records, activeTab, assetFilter, yearFilter, searchTerm, maintSort, assetMap, vehicleCategoryIds]);

  const vehicleFilteredRecords = useMemo(
    () => filteredRecords.filter((r) => isVehicleAsset(assetMap.get(r.assetId), r)),
    [filteredRecords, assetMap, vehicleCategoryIds]
  );

  const nonVehicleFilteredRecords = useMemo(
    () => filteredRecords.filter((r) => !isVehicleAsset(assetMap.get(r.assetId), r)),
    [filteredRecords, assetMap, vehicleCategoryIds]
  );

  const sortOrderDropdownValue: 'TERBARU' | 'TERLAMA' | 'CUSTOM' =
    maintSort.key === 'maintenanceDate'
      ? maintSort.dir === 'desc'
        ? 'TERBARU'
        : 'TERLAMA'
      : 'CUSTOM';

  useEffect(() => {
    setVehiclePage(1);
    setNonVehiclePage(1);
  }, [activeTab, assetFilter, yearFilter, searchTerm, maintSort, pageSize]);

  const filteredTotalCost = useMemo(
    () => filteredRecords.reduce((sum, r) => sum + (r.cost || 0), 0),
    [filteredRecords]
  );

  const openCreateModal = (preselectedAssetId?: string, preselectedMode?: ServiceMode) => {
    setEditingRecord(null);
    const chosenAsset = preselectedAssetId
      ? assetMap.get(preselectedAssetId)
      : assetFilter !== 'SEMUA'
        ? assetMap.get(assetFilter)
        : undefined;

    const initialMode: ServiceMode =
      preselectedMode ||
      (chosenAsset
        ? isVehicleAsset(chosenAsset)
          ? 'KENDERAAN'
          : 'BUKAN_KENDERAAN'
        : activeTab === 'PERALATAN'
          ? 'BUKAN_KENDERAAN'
          : 'KENDERAAN');

    const candidatePool =
      initialMode === 'KENDERAAN'
        ? linkableVehicleAssets.length > 0
          ? linkableVehicleAssets
          : linkableAssets
        : linkableNonVehicleAssets.length > 0
          ? linkableNonVehicleAssets
          : linkableAssets;

    const defaultAsset =
      chosenAsset && chosenAsset.status !== 'Diarkibkan'
        ? chosenAsset.id
        : candidatePool[0]?.id || linkableAssets[0]?.id || '';

    setServiceMode(initialMode);
    setAssetId(defaultAsset);
    setMaintenanceDate(toISODate(new Date()));
    setServiceTypeSelect(
      initialMode === 'KENDERAAN'
        ? VEHICLE_PRESET_SERVICE_TYPES[0]
        : NON_VEHICLE_PRESET_SERVICE_TYPES[0]
    );
    setCustomServiceType('');
    setCost('0');
    setOdometer('');
    setNextServiceDate('');
    setNextServiceOdometer('');
    setPartsReplaced('');
    setServiceProvider('');
    setDescription('');
    setNotes('');
    setExistingReceiptUrl('');
    setReceiptFile(null);
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (record: MaintenanceRecord) => {
    setEditingRecord(record);
    const asset = assetMap.get(record.assetId);
    const initialMode: ServiceMode = isVehicleAsset(asset, record) ? 'KENDERAAN' : 'BUKAN_KENDERAAN';
    const modePresets =
      initialMode === 'KENDERAAN'
        ? VEHICLE_PRESET_SERVICE_TYPES
        : NON_VEHICLE_PRESET_SERVICE_TYPES;

    setServiceMode(initialMode);
    setAssetId(record.assetId);
    setMaintenanceDate(record.maintenanceDate || toISODate(new Date()));
    if (modePresets.includes(record.maintenanceType) || ALL_PRESET_SERVICE_TYPES.has(record.maintenanceType)) {
      if (modePresets.includes(record.maintenanceType)) {
        setServiceTypeSelect(record.maintenanceType);
        setCustomServiceType('');
      } else {
        setServiceTypeSelect('LAIN');
        setCustomServiceType(record.maintenanceType);
      }
    } else {
      setServiceTypeSelect('LAIN');
      setCustomServiceType(record.maintenanceType);
    }
    setCost(String(record.cost ?? 0));
    setOdometer(
      initialMode === 'KENDERAAN' && record.odometer !== undefined && record.odometer !== null
        ? String(record.odometer)
        : ''
    );
    setNextServiceDate(record.nextServiceDate || '');
    setNextServiceOdometer(
      initialMode === 'KENDERAAN' &&
        record.nextServiceOdometer !== undefined &&
        record.nextServiceOdometer !== null
        ? String(record.nextServiceOdometer)
        : ''
    );
    setPartsReplaced(record.partsReplaced || '');
    setServiceProvider(record.serviceProvider || '');
    setDescription(record.description || '');
    setNotes(record.notes || '');
    setExistingReceiptUrl(record.receiptUrl || '');
    setReceiptFile(null);
    setFormError('');
    setModalOpen(true);
  };

  const handleServiceModeChange = (nextMode: ServiceMode) => {
    setServiceMode(nextMode);
    const presets =
      nextMode === 'KENDERAAN'
        ? VEHICLE_PRESET_SERVICE_TYPES
        : NON_VEHICLE_PRESET_SERVICE_TYPES;
    if (serviceTypeSelect !== 'LAIN' && !presets.includes(serviceTypeSelect)) {
      setServiceTypeSelect(presets[0]);
    }
    if (nextMode === 'BUKAN_KENDERAAN') {
      setOdometer('');
      setNextServiceOdometer('');
    }
    if (!editingRecord) {
      const pool =
        nextMode === 'KENDERAAN' ? linkableVehicleAssets : linkableNonVehicleAssets;
      if (pool.length > 0 && !pool.some((a) => a.id === assetId)) {
        setAssetId(pool[0].id);
      }
    }
  };

  const handleReceiptSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    e.target.value = '';
    if (!file) return;
    const isAllowed = file.type.startsWith('image/') || file.type === 'application/pdf';
    if (!isAllowed) {
      setFormError('Format resit mestilah imej (JPG, PNG, WEBP) atau PDF sahaja.');
      return;
    }
    if (file.size > VALIDATION_LIMITS.maxImageBytes) {
      setFormError('Saiz fail resit melebihi had maksimum 5MB.');
      return;
    }
    setFormError('');
    setReceiptFile(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!family || !profile) return;

    if (!assetId) {
      setFormError('Sila pilih aset yang diservis.');
      return;
    }
    const resolvedType =
      serviceTypeSelect === 'LAIN' ? customServiceType.trim() : serviceTypeSelect.trim();
    if (resolvedType.length < 2) {
      setFormError('Sila nyatakan jenis servis atau penyelenggaraan (minimum 2 aksara).');
      return;
    }
    if (!maintenanceDate || maintenanceDate.length < 8) {
      setFormError('Sila pilih tarikh servis yang sah.');
      return;
    }
    const costNum = Number(cost);
    if (Number.isNaN(costNum) || costNum < 0) {
      setFormError('Kos servis tidak boleh negatif.');
      return;
    }
    if (
      serviceMode === 'KENDERAAN' &&
      odometer !== '' &&
      (Number.isNaN(Number(odometer)) || Number(odometer) < 0)
    ) {
      setFormError('Bacaan odometer tidak sah.');
      return;
    }
    if (
      serviceMode === 'KENDERAAN' &&
      nextServiceOdometer !== '' &&
      (Number.isNaN(Number(nextServiceOdometer)) || Number(nextServiceOdometer) < 0)
    ) {
      setFormError('Bacaan odometer servis seterusnya tidak sah.');
      return;
    }

    const input: MaintenanceInput = {
      assetId,
      maintenanceDate,
      maintenanceType: resolvedType,
      cost: costNum,
      odometer: serviceMode === 'KENDERAAN' && odometer !== '' ? Number(odometer) : '',
      nextServiceDate: nextServiceDate || undefined,
      nextServiceOdometer:
        serviceMode === 'KENDERAAN' && nextServiceOdometer !== ''
          ? Number(nextServiceOdometer)
          : '',
      partsReplaced: partsReplaced.trim() || undefined,
      serviceProvider: serviceProvider.trim() || undefined,
      description: description.trim() || undefined,
      receiptUrl: existingReceiptUrl || undefined,
      notes: notes.trim() || undefined,
    };

    setSubmitting(true);
    setFormError('');
    try {
      if (editingRecord) {
        const res = await updateMaintenance(editingRecord, family, profile, input, receiptFile);
        setFeedback({
          type: res.uploadWarning ? 'warning' : 'success',
          message:
            res.uploadWarning ||
            `Rekod servis ${editingRecord.maintenanceCode} berjaya dikemas kini.`,
        });
      } else {
        const res = await createMaintenance(family, profile, input, receiptFile);
        setFeedback({
          type: res.uploadWarning ? 'warning' : 'success',
          message:
            res.uploadWarning ||
            `Rekod servis "${resolvedType}" (${res.maintenanceCode}) berjaya disimpan.`,
        });
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Ralat semasa menyimpan rekod penyelenggaraan.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportMaintenance = () => {
    if (!family || !isAdmin) return;
    const hasCustomFilter = Boolean(
      activeTab !== 'SEMUA' || searchTerm.trim() || assetFilter !== 'SEMUA' || yearFilter !== 'SEMUA'
    );
    const listToExport = hasCustomFilter ? filteredRecords : records;
    exportMaintenanceWorkbook(listToExport, assets, family.name);
    setFeedback({
      type: 'success',
      message: `${listToExport.length} rekod servis & penyelenggaraan telah dimuat turun dalam fail Excel (.xlsx).`,
    });
  };

  const handleImportMaintenanceFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !family || !profile || !isAdmin) return;

    setImportingExcel(true);
    setFeedback(null);
    try {
      const summaryRes = await importMaintenanceFromFile(file, family, profile, records, assets);
      setFeedback({
        type: summaryRes.skipped > 0 ? 'warning' : 'success',
        message: formatImportSummaryMessage('Servis & Penyelenggaraan', summaryRes),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal memuat naik fail Excel servis.',
      });
    } finally {
      setImportingExcel(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !family || !profile || !isAdmin) return;
    setDeleteSubmitting(true);
    setDeleteError('');
    try {
      await deleteMaintenance(deleteTarget, family, profile);
      setFeedback({
        type: 'success',
        message: `Rekod servis "${deleteTarget.maintenanceType}" (${deleteTarget.maintenanceCode}) berjaya dipadamkan.`,
      });
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Gagal memadamkan rekod servis.');
    } finally {
      setDeleteSubmitting(false);
    }
  };

  if (!family || !profile) return null;

  const todayIsoStr = toISODate(new Date());
  const vehicleMaintRecords = records.filter((r) => isVehicleAsset(assetMap.get(r.assetId), r));
  const upcomingMaintRecords = records
    .filter((r) => r.nextServiceDate && r.nextServiceDate >= todayIsoStr)
    .sort((a, b) => (a.nextServiceDate || '').localeCompare(b.nextServiceDate || ''));

  const selectedModalAsset = assetMap.get(assetId);
  const selectedModalCat = selectedModalAsset
    ? categoryMap.get(selectedModalAsset.categoryId)
    : undefined;
  const isModalVehicle = serviceMode === 'KENDERAAN';
  const modalSelectableAssets = useMemo(() => {
    if (serviceMode === 'KENDERAAN') {
      return linkableVehicleAssets.length > 0 ? linkableVehicleAssets : linkableAssets;
    }
    return linkableNonVehicleAssets.length > 0 ? linkableNonVehicleAssets : linkableAssets;
  }, [serviceMode, linkableVehicleAssets, linkableNonVehicleAssets, linkableAssets]);
  const modalPresetServiceTypes = isModalVehicle
    ? VEHICLE_PRESET_SERVICE_TYPES
    : NON_VEHICLE_PRESET_SERVICE_TYPES;

  const renderMaintenanceGroupSection = ({
    title,
    subtitle,
    groupRecords,
    includeOdometer,
    page,
    setPage,
    modeForCreate,
  }: {
    title: string;
    subtitle: string;
    groupRecords: MaintenanceRecord[];
    includeOdometer: boolean;
    page: number;
    setPage: React.Dispatch<React.SetStateAction<number>>;
    modeForCreate: ServiceMode;
  }) => {
    const groupTotalCost = groupRecords.reduce((sum, r) => sum + (r.cost || 0), 0);
    const totalPagesGroup = Math.max(1, Math.ceil(groupRecords.length / pageSize));
    const safePageGroup = Math.min(page, totalPagesGroup);
    const paginatedGroup = groupRecords.slice(
      (safePageGroup - 1) * pageSize,
      safePageGroup * pageSize
    );
    const startIdxGroup = groupRecords.length === 0 ? 0 : (safePageGroup - 1) * pageSize + 1;
    const endIdxGroup = Math.min(safePageGroup * pageSize, groupRecords.length);

    return (
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {/* Section Group Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <div
              className={`p-2 rounded-lg shrink-0 ${
                includeOdometer
                  ? 'bg-emerald-100 text-emerald-700'
                  : 'bg-indigo-100 text-indigo-700'
              }`}
            >
              {includeOdometer ? <Car className="w-4 h-4" /> : <Wrench className="w-4 h-4" />}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <h3 className="text-sm font-bold text-slate-900">{title}</h3>
                <span className="font-mono text-xs font-semibold text-slate-600 tabular-nums">
                  ({groupRecords.length} rekod · {formatRM(groupTotalCost)})
                </span>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">{subtitle}</p>
            </div>
          </div>

          {linkableAssets.length > 0 && (
            <button
              type="button"
              onClick={() => openCreateModal(undefined, modeForCreate)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-600 bg-white hover:bg-emerald-50 text-emerald-700 text-xs font-semibold whitespace-nowrap self-start sm:self-auto min-h-[38px]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>
                {includeOdometer ? 'Tambah Servis Kenderaan' : 'Tambah Servis Bukan Kenderaan'}
              </span>
            </button>
          )}
        </div>

        {groupRecords.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs text-slate-500">
            Tiada rekod dalam kumpulan ini yang sepadan dengan penapis semasa.
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/60 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    <SortableTh
                      label="Tarikh & Kod"
                      sortKey="maintenanceDate"
                      currentSort={maintSort}
                      onSort={(k) => setMaintSort((prev) => toggleSort(prev, k, 'desc'))}
                    />
                    <SortableTh
                      label="Aset & Jenis Servis"
                      sortKey="maintenanceType"
                      currentSort={maintSort}
                      onSort={(k) => setMaintSort((prev) => toggleSort(prev, k))}
                    />
                    <SortableTh
                      label="Alat Ganti & Bengkel"
                      sortKey="serviceProvider"
                      currentSort={maintSort}
                      onSort={(k) => setMaintSort((prev) => toggleSort(prev, k))}
                    />
                    {includeOdometer ? (
                      <SortableTh
                        label="Odometer & Servis Seterusnya"
                        sortKey="odometer"
                        currentSort={maintSort}
                        onSort={(k) => setMaintSort((prev) => toggleSort(prev, k, 'desc'))}
                      />
                    ) : (
                      <th className="py-3 px-4">Jadual Servis Seterusnya</th>
                    )}
                    <SortableTh
                      label="Kos (RM)"
                      sortKey="cost"
                      align="right"
                      currentSort={maintSort}
                      onSort={(k) => setMaintSort((prev) => toggleSort(prev, k, 'desc'))}
                    />
                    <th className="py-3 px-4">Resit</th>
                    <th className="py-3 px-4 text-right">Tindakan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {paginatedGroup.map((r) => {
                    const asset = assetMap.get(r.assetId);
                    const canEdit = isAdmin || r.createdBy === profile.uid;
                    return (
                      <tr key={r.id} className="hover:bg-slate-50/70">
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="font-mono font-medium text-slate-900 tabular-nums">
                            {formatDateMY(r.maintenanceDate)}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                            {r.maintenanceCode}
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-slate-900">
                            {asset ? (
                              <Link
                                to={`/aset/${asset.id}`}
                                className="text-emerald-700 hover:underline"
                              >
                                {asset.name}
                              </Link>
                            ) : (
                              <span>Aset dipadam</span>
                            )}
                            {asset?.categoryName ? (
                              <span className="text-slate-600 font-medium"> · {asset.categoryName}</span>
                            ) : null}
                          </div>
                          <div className="text-xs text-slate-700 mt-0.5">{r.maintenanceType}</div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="text-slate-800">{r.partsReplaced || '-'}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {r.serviceProvider || 'Bengkel / juruteknik tidak dinyatakan'}
                          </div>
                        </td>
                        {includeOdometer ? (
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <div className="font-mono text-slate-700 tabular-nums">
                              {r.odometer !== undefined
                                ? `${r.odometer.toLocaleString('en-MY')} km`
                                : 'Tiada odometer'}
                            </div>
                            {(r.nextServiceDate || r.nextServiceOdometer !== undefined) && (
                              <div className="text-[11px] text-amber-700 font-mono mt-0.5 tabular-nums">
                                Seterusnya:{' '}
                                {r.nextServiceDate ? formatDateMY(r.nextServiceDate) : ''}
                                {r.nextServiceDate && r.nextServiceOdometer !== undefined ? ' · ' : ''}
                                {r.nextServiceOdometer !== undefined
                                  ? `${r.nextServiceOdometer.toLocaleString('en-MY')} km`
                                  : ''}
                              </div>
                            )}
                          </td>
                        ) : (
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            {r.nextServiceDate ? (
                              <div className="font-mono text-amber-700 font-medium tabular-nums">
                                {formatDateMY(r.nextServiceDate)}
                              </div>
                            ) : (
                              <span className="text-slate-400">Tiada jadual</span>
                            )}
                          </td>
                        )}
                        <td className="py-3.5 px-4 text-right font-mono font-semibold text-slate-900 whitespace-nowrap tabular-nums">
                          {formatRM(r.cost)}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          {r.receiptUrl ? (
                            <a
                              href={r.receiptUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-emerald-700 hover:underline font-medium"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              <span>Resit</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          ) : (
                            <span className="text-slate-400">Tiada</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          {canEdit || isAdmin ? (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {canEdit && (
                                <button
                                  type="button"
                                  onClick={() => openEditModal(r)}
                                  className="inline-flex items-center justify-center px-2.5 py-1.5 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 text-xs font-medium min-h-[36px]"
                                  aria-label={`Sunting ${r.maintenanceCode}`}
                                  title="Sunting"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {isAdmin && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDeleteTarget(r);
                                    setDeleteError('');
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-red-200 text-red-700 hover:bg-red-50 text-xs font-medium min-h-[36px]"
                                  aria-label={`Padam rekod ${r.maintenanceCode}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Padam</span>
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400">Lihat sahaja</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="lg:hidden divide-y divide-slate-200">
              {paginatedGroup.map((r) => {
                const asset = assetMap.get(r.assetId);
                const canEdit = isAdmin || r.createdBy === profile.uid;
                return (
                  <div key={r.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900">
                          {asset ? (
                            <Link
                              to={`/aset/${asset.id}`}
                              className="text-emerald-700 hover:underline"
                            >
                              {asset.name}
                            </Link>
                          ) : (
                            <span>Aset dipadam</span>
                          )}
                          {asset?.categoryName ? (
                            <span className="text-slate-600 font-medium"> · {asset.categoryName}</span>
                          ) : null}
                        </div>
                        <div className="text-xs font-medium text-slate-800 mt-0.5">
                          {r.maintenanceType}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                          {formatDateMY(r.maintenanceDate)} · {r.maintenanceCode}
                        </div>
                      </div>
                      <div className="font-mono text-sm font-bold text-slate-900 whitespace-nowrap tabular-nums">
                        {formatRM(r.cost)}
                      </div>
                    </div>

                    <div className="text-xs text-slate-600 space-y-1">
                      {r.partsReplaced && <div>Alat ganti: {r.partsReplaced}</div>}
                      {r.serviceProvider && <div>Penyedia servis: {r.serviceProvider}</div>}
                      {includeOdometer && r.odometer !== undefined && (
                        <div className="font-mono tabular-nums">
                          Odometer: {r.odometer.toLocaleString('en-MY')} km
                        </div>
                      )}
                      {(r.nextServiceDate || (includeOdometer && r.nextServiceOdometer !== undefined)) && (
                        <div className="text-amber-700 font-mono tabular-nums">
                          Servis seterusnya:{' '}
                          {r.nextServiceDate ? formatDateMY(r.nextServiceDate) : '-'}
                          {includeOdometer && r.nextServiceOdometer !== undefined
                            ? ` (${r.nextServiceOdometer.toLocaleString('en-MY')} km)`
                            : ''}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      {r.receiptUrl ? (
                        <a
                          href={r.receiptUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 hover:underline min-h-[44px]"
                        >
                          <FileText className="w-4 h-4" />
                          <span>Buka Resit</span>
                        </a>
                      ) : (
                        <span className="text-xs text-slate-400">Tiada resit</span>
                      )}

                      {(canEdit || isAdmin) && (
                        <div className="flex items-center gap-1.5">
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => openEditModal(r)}
                              className="inline-flex items-center justify-center p-2.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 min-h-[44px]"
                              aria-label={`Sunting ${r.maintenanceCode}`}
                              title="Sunting"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                          )}
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => {
                                setDeleteTarget(r);
                                setDeleteError('');
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-200 text-xs font-medium text-red-700 hover:bg-red-50 min-h-[44px]"
                              aria-label={`Padam rekod ${r.maintenanceCode}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Padam</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Pagination */}
            <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-slate-600">
              <div className="flex items-center gap-2">
                <span className="tabular-nums">
                  Memaparkan {startIdxGroup}–{endIdxGroup} daripada {groupRecords.length} rekod
                </span>
                <select
                  aria-label={`Bilangan rekod ${title}`}
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="px-2 py-1 border border-slate-300 rounded bg-white text-xs"
                >
                  <option value={10}>10 / halaman</option>
                  <option value={20}>20 / halaman</option>
                  <option value={50}>50 / halaman</option>
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePageGroup <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 bg-white disabled:opacity-40 hover:bg-slate-50 min-h-[36px]"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Sebelum</span>
                </button>
                <span className="px-2 font-mono tabular-nums">
                  {safePageGroup} / {totalPagesGroup}
                </span>
                <button
                  type="button"
                  disabled={safePageGroup >= totalPagesGroup}
                  onClick={() => setPage((p) => Math.min(totalPagesGroup, p + 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 bg-white disabled:opacity-40 hover:bg-slate-50 min-h-[36px]"
                >
                  <span>Seterusnya</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </>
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
            Servis &amp; Penyelenggaraan
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Rekod sejarah servis kenderaan, motosikal, peralatan elektrik dan kelengkapan rumah yang diasingkan mengikut keperluan odometer.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={handleExportMaintenance}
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
                onChange={handleImportMaintenanceFile}
                className="hidden"
                aria-label="Muat naik fail Excel servis"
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
          <button
            type="button"
            disabled={linkableAssets.length === 0}
            onClick={() => openCreateModal()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap min-h-[44px]"
          >
            <Plus className="w-4 h-4" />
            <span>Rekod Servis Baharu</span>
          </button>
        </div>
      </div>

      {linkableAssets.length === 0 && !loading && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <span>
            Anda perlu mendaftarkan sekurang-kurangnya satu aset aktif sebelum merekodkan servis atau penyelenggaraan.
          </span>
          <Link
            to="/aset"
            className="font-semibold text-amber-950 underline whitespace-nowrap"
          >
            Pergi ke Pengurusan Aset
          </Link>
        </div>
      )}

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
          onClick={() => setFlashcardModal('TOTAL_COST')}
          className="text-left bg-gradient-to-br from-purple-600 to-indigo-800 text-white rounded-2xl p-4 shadow-sm hover:shadow-md hover:brightness-105 active:scale-[0.99] transition-all cursor-pointer flex flex-col justify-between"
        >
          <div className="text-xs font-semibold text-purple-100">Jumlah Kos Penyelenggaraan</div>
          <div className="font-mono text-xl font-bold text-white mt-1 tabular-nums">
            {formatRM(summary.totalCost)}
          </div>
          <div className="text-[11px] text-purple-200/90 mt-2">Klik untuk perincian →</div>
        </button>
        <button
          type="button"
          onClick={() => setFlashcardModal('TOTAL_COUNT')}
          className="text-left bg-gradient-to-br from-blue-600 to-indigo-700 text-white rounded-2xl p-4 shadow-sm hover:shadow-md hover:brightness-105 active:scale-[0.99] transition-all cursor-pointer flex flex-col justify-between"
        >
          <div className="text-xs font-semibold text-blue-100">Jumlah Rekod Servis</div>
          <div className="font-mono text-2xl font-bold text-white mt-1 tabular-nums">
            {summary.totalCount}
          </div>
          <div className="text-[11px] text-blue-100/90 mt-2">Klik untuk perincian →</div>
        </button>
        <button
          type="button"
          onClick={() => setFlashcardModal('VEHICLE')}
          className="text-left bg-gradient-to-br from-emerald-600 to-teal-700 text-white rounded-2xl p-4 shadow-sm hover:shadow-md hover:brightness-105 active:scale-[0.99] transition-all cursor-pointer flex flex-col justify-between"
        >
          <div className="text-xs font-semibold text-emerald-100">Servis Kenderaan &amp; Motosikal</div>
          <div className="font-mono text-xl font-bold text-white mt-1 tabular-nums">
            {formatRM(summary.vehicleCost)}
          </div>
          <div className="text-[11px] text-emerald-100/90 mt-2 tabular-nums">
            {summary.vehicleCount} rekod · Lihat perincian →
          </div>
        </button>
        <button
          type="button"
          onClick={() => setFlashcardModal('UPCOMING')}
          className="text-left bg-gradient-to-br from-amber-500 to-orange-600 text-white rounded-2xl p-4 shadow-sm hover:shadow-md hover:brightness-105 active:scale-[0.99] transition-all cursor-pointer flex flex-col justify-between"
        >
          <div className="text-xs font-semibold text-amber-100">Jadual Servis Akan Datang</div>
          <div className="font-mono text-2xl font-bold text-white mt-1 tabular-nums">
            {summary.upcomingCount}
          </div>
          <div className="text-[11px] text-amber-100/90 mt-2">Klik untuk perincian →</div>
        </button>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200">
        {(
          [
            { id: 'SEMUA', label: 'Semua Rekod Servis' },
            { id: 'KENDERAAN', label: 'Sejarah Servis Kenderaan & Motosikal' },
            { id: 'PERALATAN', label: 'Peralatan Elektrik & Rumah' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors min-h-[44px] ${
              activeTab === tab.id
                ? 'border-emerald-600 text-emerald-700'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Vehicle / Motorcycle Overview Cards when on KENDERAAN tab */}
      {activeTab === 'KENDERAAN' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              Ringkasan Kenderaan &amp; Motosikal Keluarga
            </h3>
            <span className="text-xs text-slate-500">
              {vehicleSummaries.length} kenderaan aktif
            </span>
          </div>

          {vehicleSummaries.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-6 text-center text-xs text-slate-500">
              Tiada aset di bawah kategori Kenderaan atau Motosikal ditemui. Anda boleh memilih kategori berkaitan semasa mendaftar aset.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {vehicleSummaries.map((v) => (
                <div
                  key={v.asset.id}
                  className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <Link
                          to={`/aset/${v.asset.id}`}
                          className="text-sm font-bold text-slate-900 hover:text-emerald-700 hover:underline"
                        >
                          {v.asset.name}
                        </Link>
                        <div className="text-[11px] text-slate-500 mt-0.5 font-mono">
                          {v.asset.assetCode}
                          {v.asset.brand ? ` · ${v.asset.brand}` : ''}
                          {v.asset.model ? ` ${v.asset.model}` : ''}
                        </div>
                      </div>
                      <Car className="w-4 h-4 text-slate-400 shrink-0" />
                    </div>

                    <dl className="grid grid-cols-2 gap-2 mt-3 pt-3 border-t border-slate-100 text-xs">
                      <div>
                        <dt className="text-[11px] text-slate-500">Jumlah Kos Servis</dt>
                        <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                          {formatRM(v.totalCost)} ({v.serviceCount}×)
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-slate-500">Odometer Terkini</dt>
                        <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                          {v.latestOdometer !== undefined
                            ? `${v.latestOdometer.toLocaleString('en-MY')} km`
                            : '-'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-slate-500">Servis Terakhir</dt>
                        <dd className="font-mono text-slate-700 tabular-nums">
                          {v.lastServiceDate ? formatDateMY(v.lastServiceDate) : 'Tiada rekod'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-slate-500">Servis Seterusnya</dt>
                        <dd className="font-mono text-amber-700 font-medium tabular-nums">
                          {v.nextServiceDate ? formatDateMY(v.nextServiceDate) : '-'}
                          {v.nextServiceOdometer !== undefined
                            ? ` / ${v.nextServiceOdometer.toLocaleString('en-MY')} km`
                            : ''}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => setAssetFilter(v.asset.id)}
                      className="text-xs font-medium text-slate-700 hover:text-emerald-700"
                    >
                      Tapis sejarah kenderaan ini
                    </button>
                    <button
                      type="button"
                      onClick={() => openCreateModal(v.asset.id)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Tambah Servis</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Cari jenis servis, alat ganti, bengkel, aset..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
            />
          </div>

          <div className="md:col-span-4">
            <select
              aria-label="Tapis mengikut aset"
              value={assetFilter}
              onChange={(e) => setAssetFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
            >
              <option value="SEMUA">Semua Aset (Sejarah Kronologi)</option>
              {assets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.assetCode})
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              aria-label="Tapis tahun servis"
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
            >
              <option value="SEMUA">Semua Tahun</option>
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  Tahun {yr}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              aria-label="Susunan kronologi"
              value={sortOrderDropdownValue}
              onChange={(e) => {
                const v = e.target.value;
                if (v === 'TERBARU' || v === 'TERLAMA') {
                  setMaintSort({
                    key: 'maintenanceDate',
                    dir: v === 'TERBARU' ? 'desc' : 'asc',
                  });
                }
              }}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
            >
              <option value="TERBARU">Tarikh: Terkini dahulu</option>
              <option value="TERLAMA">Tarikh: Terawal dahulu</option>
              <option value="CUSTOM" disabled hidden>
                Susunan Lajur Jadual
              </option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <div>
            Hasil tapisan:{' '}
            <span className="font-mono font-semibold text-slate-900 tabular-nums">
              {filteredRecords.length} rekod
            </span>{' '}
            · Jumlah Kos:{' '}
            <span className="font-mono font-semibold text-emerald-700 tabular-nums">
              {formatRM(filteredTotalCost)}
            </span>
          </div>
          {(searchTerm || assetFilter !== 'SEMUA' || yearFilter !== 'SEMUA') && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setAssetFilter('SEMUA');
                setYearFilter('SEMUA');
              }}
              className="text-xs font-medium text-emerald-700 hover:underline"
            >
              Set semula penapis
            </button>
          )}
        </div>
      </div>

      {/* Maintenance Records List — Grouped into Servis Kenderaan vs Servis Bukan Kenderaan */}
      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
          Memuatkan rekod servis &amp; penyelenggaraan...
        </div>
      ) : filteredRecords.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <Wrench className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          <h3 className="text-sm font-semibold text-slate-800">
            Tiada Rekod Servis Ditemui
          </h3>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
            {records.length === 0
              ? 'Belum ada rekod penyelenggaraan dimasukkan. Klik "Rekod Servis Baharu" untuk merekodkan servis kenderaan, motosikal atau peralatan rumah.'
              : 'Tiada rekod servis sepadan dengan penapis yang dipilih.'}
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {(activeTab === 'SEMUA' || activeTab === 'KENDERAAN') &&
            renderMaintenanceGroupSection({
              title: 'Kumpulan 1: Servis Kenderaan & Motosikal',
              subtitle: 'Rekod servis kereta, motosikal & kenderaan dengan bacaan odometer dan sasaran km servis seterusnya.',
              groupRecords: vehicleFilteredRecords,
              includeOdometer: true,
              page: vehiclePage,
              setPage: setVehiclePage,
              modeForCreate: 'KENDERAAN',
            })}

          {(activeTab === 'SEMUA' || activeTab === 'PERALATAN') &&
            renderMaintenanceGroupSection({
              title: 'Kumpulan 2: Servis Bukan Kenderaan (Peralatan Elektrik & Kelengkapan Rumah)',
              subtitle: 'Rekod penyelenggaraan aircond, penapis air, peralatan elektrik dan kelengkapan rumah tanpa odometer.',
              groupRecords: nonVehicleFilteredRecords,
              includeOdometer: false,
              page: nonVehiclePage,
              setPage: setNonVehiclePage,
              modeForCreate: 'BUKAN_KENDERAAN',
            })}
        </div>
      )}

      {/* Create / Edit Maintenance Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="maint-modal-title"
        >
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 id="maint-modal-title" className="text-base font-bold text-slate-900">
                {editingRecord
                  ? `Kemaskini Rekod Servis (${editingRecord.maintenanceCode})`
                  : 'Rekod Servis & Penyelenggaraan Baharu'}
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

            <form onSubmit={handleSubmit} className="overflow-y-auto p-5 space-y-4">
              {formError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Pilihan Jenis Servis: Servis Kenderaan vs Servis Bukan Kenderaan */}
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Kategori Kumpulan Servis <span className="text-red-600">*</span>
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => handleServiceModeChange('KENDERAAN')}
                      className={`text-left p-3 rounded-xl border transition-all flex items-start gap-2.5 min-h-[56px] ${
                        serviceMode === 'KENDERAAN'
                          ? 'border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-600'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <Car
                        className={`w-4 h-4 mt-0.5 shrink-0 ${
                          serviceMode === 'KENDERAAN' ? 'text-emerald-700' : 'text-slate-400'
                        }`}
                      />
                      <div className="min-w-0">
                        <div
                          className={`text-xs font-bold ${
                            serviceMode === 'KENDERAAN' ? 'text-emerald-900' : 'text-slate-800'
                          }`}
                        >
                          Servis Kenderaan
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          Kereta &amp; motosikal · Memerlukan bacaan odometer (km)
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleServiceModeChange('BUKAN_KENDERAAN')}
                      className={`text-left p-3 rounded-xl border transition-all flex items-start gap-2.5 min-h-[56px] ${
                        serviceMode === 'BUKAN_KENDERAAN'
                          ? 'border-indigo-600 bg-indigo-50/70 ring-1 ring-indigo-600'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <Wrench
                        className={`w-4 h-4 mt-0.5 shrink-0 ${
                          serviceMode === 'BUKAN_KENDERAAN' ? 'text-indigo-700' : 'text-slate-400'
                        }`}
                      />
                      <div className="min-w-0">
                        <div
                          className={`text-xs font-bold ${
                            serviceMode === 'BUKAN_KENDERAAN' ? 'text-indigo-900' : 'text-slate-800'
                          }`}
                        >
                          Servis Bukan Kenderaan
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          Peralatan elektrik &amp; rumah · Tanpa medan odometer
                        </div>
                      </div>
                    </button>
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Aset yang Diservis <span className="text-red-600">*</span>
                  </label>
                  <select
                    required
                    disabled={Boolean(editingRecord)}
                    value={assetId}
                    onChange={(e) => setAssetId(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white disabled:bg-slate-100 disabled:text-slate-600 focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  >
                    <option value="">-- Pilih Aset --</option>
                    {modalSelectableAssets.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.assetCode})
                      </option>
                    ))}
                  </select>
                  {editingRecord ? (
                    <p className="text-[11px] text-slate-500 mt-1">
                      Aset asal tidak boleh diubah selepas rekod servis dicipta.
                    </p>
                  ) : selectedModalCat ? (
                    <p className="text-[11px] text-slate-500 mt-1">
                      Kategori: {selectedModalCat.name}
                    </p>
                  ) : null}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tarikh Servis <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={maintenanceDate}
                    onChange={(e) => setMaintenanceDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kos Servis (RM) <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={cost}
                    onChange={(e) => setCost(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono font-semibold border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Jenis Servis / Penyelenggaraan <span className="text-red-600">*</span>
                  </label>
                  <select
                    value={serviceTypeSelect}
                    onChange={(e) => setServiceTypeSelect(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  >
                    {modalPresetServiceTypes.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                    <option value="LAIN">Lain-lain (Nyatakan secara manual)</option>
                  </select>
                  {serviceTypeSelect === 'LAIN' && (
                    <input
                      type="text"
                      required
                      maxLength={60}
                      value={customServiceType}
                      onChange={(e) => setCustomServiceType(e.target.value)}
                      placeholder="Nyatakan jenis servis..."
                      className="w-full mt-2 px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                    />
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {isModalVehicle ? 'Alat Ganti Ditukar (Jika ada)' : 'Komponen / Alat Ganti (Jika ada)'}
                  </label>
                  <input
                    type="text"
                    maxLength={300}
                    value={partsReplaced}
                    onChange={(e) => setPartsReplaced(e.target.value)}
                    placeholder={
                      isModalVehicle
                        ? 'Contoh: Minyak enjin 4L, Penapis minyak, Belting'
                        : 'Contoh: Kapasitor, Penapis HEPA, Pemampat'
                    }
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {isModalVehicle ? 'Bengkel / Pusat Servis' : 'Juruteknik / Penyedia Servis'}
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={serviceProvider}
                    onChange={(e) => setServiceProvider(e.target.value)}
                    placeholder={
                      isModalVehicle
                        ? 'Contoh: Pusat Servis Perodua / Bengkel Motosikal'
                        : 'Contoh: Pakar Servis Aircond / Juruteknik Elektrik'
                    }
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  />
                </div>

                {/* Odometer (Vehicle only) & Next Service Schedule */}
                <div className="sm:col-span-2 p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                    {isModalVehicle ? (
                      <Gauge className="w-4 h-4 text-emerald-700" />
                    ) : (
                      <Calendar className="w-4 h-4 text-indigo-700" />
                    )}
                    <span>
                      {isModalVehicle
                        ? 'Bacaan Odometer & Jadual Servis Kenderaan Seterusnya'
                        : 'Jadual Penyelenggaraan Berkala Seterusnya'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {isModalVehicle && (
                      <>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Bacaan Odometer Semasa (km)
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={odometer}
                            onChange={(e) => setOdometer(e.target.value)}
                            placeholder="Contoh: 54200"
                            className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white min-h-[44px]"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Odometer Servis Seterusnya (km)
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={nextServiceOdometer}
                            onChange={(e) => setNextServiceOdometer(e.target.value)}
                            placeholder="Contoh: 64200"
                            className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white min-h-[44px]"
                          />
                          {odometer !== '' && Number(odometer) >= 0 && (
                            <div className="flex items-center gap-3 mt-1">
                              <button
                                type="button"
                                onClick={() => setNextServiceOdometer(String(Number(odometer) + 5000))}
                                className="text-xs text-emerald-700 hover:underline font-medium py-1"
                              >
                                +5,000 km
                              </button>
                              <button
                                type="button"
                                onClick={() => setNextServiceOdometer(String(Number(odometer) + 10000))}
                                className="text-xs text-emerald-700 hover:underline font-medium py-1"
                              >
                                +10,000 km
                              </button>
                            </div>
                          )}
                        </div>
                      </>
                    )}

                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Tarikh Servis Seterusnya
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="date"
                          value={nextServiceDate}
                          onChange={(e) => setNextServiceDate(e.target.value)}
                          className="w-full sm:w-auto px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white min-h-[44px]"
                        />
                        <button
                          type="button"
                          onClick={() => setNextServiceDate(addMonthsISO(maintenanceDate, 3))}
                          className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100 min-h-[44px]"
                        >
                          +3 Bulan
                        </button>
                        <button
                          type="button"
                          onClick={() => setNextServiceDate(addMonthsISO(maintenanceDate, 6))}
                          className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100 min-h-[44px]"
                        >
                          +6 Bulan
                        </button>
                        <button
                          type="button"
                          onClick={() => setNextServiceDate(addMonthsISO(maintenanceDate, 12))}
                          className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100 min-h-[44px]"
                        >
                          +12 Bulan
                        </button>
                        {nextServiceDate && (
                          <button
                            type="button"
                            onClick={() => setNextServiceDate('')}
                            className="px-3 py-2 text-xs font-medium text-red-600 hover:underline min-h-[44px]"
                          >
                            Kosongkan
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Butiran Kerja / Kerosakan
                  </label>
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Keterangan lanjut kerja penyelenggaraan atau pemeriksaan..."
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Muat Naik Resit / Bil Servis (Gambar atau PDF, maks 5MB)
                  </label>
                  <div className="border border-dashed border-slate-300 rounded-lg p-3.5 bg-slate-50/60 space-y-2">
                    <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer min-h-[44px]">
                      <Upload className="w-4 h-4 text-slate-500" />
                      <span>{receiptFile ? 'Tukar Fail Resit' : 'Pilih Fail Resit'}</span>
                      <input
                        type="file"
                        accept="image/*,application/pdf"
                        onChange={handleReceiptSelect}
                        className="sr-only"
                      />
                    </label>
                    {receiptFile && (
                      <div className="flex items-center justify-between text-xs text-emerald-700 bg-emerald-50 px-3 py-1.5 rounded">
                        <span className="truncate">{receiptFile.name}</span>
                        <button
                          type="button"
                          onClick={() => setReceiptFile(null)}
                          className="text-slate-500 hover:text-red-600 ml-2"
                        >
                          Batal
                        </button>
                      </div>
                    )}
                    {!receiptFile && existingReceiptUrl && (
                      <div className="flex items-center justify-between text-xs text-slate-600">
                        <a
                          href={existingReceiptUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-emerald-700 hover:underline inline-flex items-center gap-1"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>Resit servis sedia ada</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => setExistingReceiptUrl('')}
                          className="text-red-600 hover:underline"
                        >
                          Alih keluar resit
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Catatan Tambahan
                  </label>
                  <input
                    type="text"
                    maxLength={500}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Contoh: Jaminan bateri 12 bulan"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  />
                </div>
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
                    : editingRecord
                      ? 'Simpan Perubahan'
                      : 'Simpan Rekod Servis'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Maintenance Confirmation Modal (Admin Only) */}
      {deleteTarget && isAdmin && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="maint-delete-title"
        >
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 space-y-4 shadow-xl">
            <h3 id="maint-delete-title" className="font-display text-base font-bold text-slate-900">
              Sahkan Pemadaman Rekod Servis
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Adakah anda pasti ingin memadamkan rekod servis{' '}
              <strong className="text-slate-900">{deleteTarget.maintenanceType}</strong> (
              <span className="font-mono">{deleteTarget.maintenanceCode}</span>)?
            </p>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
              <div>
                <span className="text-slate-500">Aset: </span>
                <span className="font-semibold text-slate-800">
                  {assetMap.get(deleteTarget.assetId)?.name || 'Tidak diketahui'}
                </span>
              </div>
              <div>
                <span className="text-slate-500">Tarikh &amp; Kos: </span>
                <span className="font-mono font-semibold text-slate-800">
                  {formatDateMY(deleteTarget.maintenanceDate)} · {formatRM(deleteTarget.cost)}
                </span>
              </div>
            </div>
            {deleteError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                {deleteError}
              </div>
            )}
            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="w-full sm:w-auto px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px]"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deleteSubmitting}
                onClick={handleConfirmDelete}
                className="w-full sm:w-auto px-5 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold shadow-sm min-h-[44px]"
              >
                {deleteSubmitting ? 'Memadam...' : 'Ya, Padam Rekod'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Flashcard Detail Modal */}
      {flashcardModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  {flashcardModal === 'TOTAL_COST'
                    ? 'Perincian Jumlah Kos Penyelenggaraan'
                    : flashcardModal === 'TOTAL_COUNT'
                      ? 'Perincian Semua Rekod Servis'
                      : flashcardModal === 'VEHICLE'
                        ? 'Perincian Servis Kenderaan & Motosikal'
                        : 'Perincian Jadual Servis Akan Datang'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {flashcardModal === 'TOTAL_COST'
                    ? `Jumlah keseluruhan ${formatRM(summary.totalCost)} daripada ${summary.totalCount} rekod servis`
                    : flashcardModal === 'TOTAL_COUNT'
                      ? `${summary.totalCount} rekod (${summary.vehicleCount} kenderaan · ${summary.totalCount - summary.vehicleCount} peralatan/rumah)`
                      : flashcardModal === 'VEHICLE'
                        ? `Jumlah kos ${formatRM(summary.vehicleCost)} merangkumi ${summary.vehicleCount} rekod servis`
                        : `${upcomingMaintRecords.length} jadual servis akan datang bermula hari ini`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFlashcardModal(null)}
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 min-h-[44px] min-w-[44px] flex items-center justify-center"
                aria-label="Tutup perincian"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto p-5 space-y-4">
              {(() => {
                const listToRender =
                  flashcardModal === 'VEHICLE'
                    ? vehicleMaintRecords
                    : flashcardModal === 'UPCOMING'
                      ? upcomingMaintRecords
                      : flashcardModal === 'TOTAL_COST'
                        ? [...records].sort((a, b) => (b.cost || 0) - (a.cost || 0))
                        : records;

                if (listToRender.length === 0) {
                  return (
                    <div className="py-8 text-center text-xs text-slate-500">
                      Tiada rekod ditemui dalam kategori ini.
                    </div>
                  );
                }

                return (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                    {listToRender.map((r) => {
                      const asset = assetMap.get(r.assetId);
                      return (
                        <div key={r.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white hover:bg-slate-50">
                          <div className="min-w-0 space-y-0.5">
                            <div className="text-xs font-semibold text-slate-900">
                              {asset ? (
                                <Link
                                  to={`/aset/${asset.id}`}
                                  onClick={() => setFlashcardModal(null)}
                                  className="text-emerald-700 hover:underline"
                                >
                                  {asset.name}
                                </Link>
                              ) : (
                                'Aset tidak diketahui'
                              )}
                              {asset?.categoryName ? (
                                <span className="text-slate-600 font-medium"> · {asset.categoryName}</span>
                              ) : null}
                            </div>
                            <div className="text-xs text-slate-700">
                              {r.maintenanceType}
                              {r.serviceProvider ? ` · ${r.serviceProvider}` : ''}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                              Tarikh servis: {formatDateMY(r.maintenanceDate)} · {r.maintenanceCode}
                              {r.nextServiceDate ? ` · Seterusnya: ${formatDateMY(r.nextServiceDate)}` : ''}
                              {r.odometer !== undefined ? ` · ${r.odometer.toLocaleString('en-MY')} km` : ''}
                            </div>
                          </div>
                          <div className="font-mono text-xs font-bold text-slate-900 shrink-0 tabular-nums">
                            {formatRM(r.cost)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>

            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end">
              <button
                type="button"
                onClick={() => setFlashcardModal(null)}
                className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold min-h-[44px]"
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
