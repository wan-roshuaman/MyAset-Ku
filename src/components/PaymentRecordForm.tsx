import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, FileText, Repeat, Trash2, Upload } from 'lucide-react';
import type {
  Asset,
  Family,
  PaymentCategory,
  PaymentMethodBill,
  PaymentRecord,
  PaymentStatus,
  RecurrenceFrequency,
  UserProfile,
} from '../types';
import {
  BILL_PAYMENT_METHOD_OPTIONS,
  PAYMENT_STATUS_OPTIONS,
  RECURRENCE_FREQUENCY_OPTIONS,
} from '../utils/paymentCategoriesDefaults';
import { formatDateMY, formatRM, toISODate } from '../utils/formatters';
import {
  createPaymentRecord,
  findDuplicatePaymentRecord,
  updatePaymentRecord,
} from '../services/paymentRecordService';

export interface MemberOptionItem {
  userId: string;
  displayName: string;
  label: string; // e.g., "Ahmad (USR001)"
  status: 'AKTIF' | 'TIDAK_AKTIF';
}

interface PaymentRecordFormProps {
  family: Family;
  profile: UserProfile;
  categories: PaymentCategory[];
  assets?: Asset[];
  existingRecords: PaymentRecord[];
  memberOptions: MemberOptionItem[];
  editingRecord?: PaymentRecord | null;
  onSuccess: (message: string) => void;
  onCancel?: () => void;
}

export function PaymentRecordForm({
  family,
  profile,
  categories,
  assets = [],
  existingRecords,
  memberOptions,
  editingRecord,
  onSuccess,
  onCancel,
}: PaymentRecordFormProps) {
  const isEditing = Boolean(editingRecord);
  const todayStr = toISODate(new Date());

  const activeCategories = useMemo(
    () =>
      categories.filter(
        (c) => c.isActive || (editingRecord && c.name === editingRecord.category)
      ),
    [categories, editingRecord]
  );

  const [paymentName, setPaymentName] = useState(editingRecord?.paymentName || '');
  const [category, setCategory] = useState(
    editingRecord?.category || activeCategories[0]?.name || ''
  );
  const [subcategory, setSubcategory] = useState(editingRecord?.subcategory || '');
  const [customSubcategory, setCustomSubcategory] = useState(false);
  const [provider, setProvider] = useState(editingRecord?.provider || '');
  const [accountNumber, setAccountNumber] = useState(editingRecord?.accountNumber || '');
  const [billingMonth, setBillingMonth] = useState(
    editingRecord?.billingMonth || todayStr.slice(0, 7)
  );
  const [amount, setAmount] = useState(
    editingRecord ? String(editingRecord.amount) : ''
  );
  const [paidAmount, setPaidAmount] = useState(
    editingRecord?.paidAmount !== undefined ? String(editingRecord.paidAmount) : ''
  );
  const [billDate, setBillDate] = useState(editingRecord?.billDate || '');
  const [dueDate, setDueDate] = useState(editingRecord?.dueDate || todayStr);
  const [paymentDate, setPaymentDate] = useState(editingRecord?.paymentDate || '');
  const [status, setStatus] = useState<PaymentStatus>(editingRecord?.status || 'Belum Bayar');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodBill>(
    editingRecord?.paymentMethod || 'FPX'
  );
  const [paidByUserId, setPaidByUserId] = useState(
    editingRecord?.paidByUserId || profile.userId || ''
  );
  const [assetId, setAssetId] = useState(editingRecord?.assetId || '');
  const [notes, setNotes] = useState(editingRecord?.notes || '');
  const [isRecurring, setIsRecurring] = useState(Boolean(editingRecord?.isRecurring));
  const [recurrenceFrequency, setRecurrenceFrequency] = useState<RecurrenceFrequency>(
    editingRecord?.recurrenceFrequency || 'Bulanan'
  );
  const [customIntervalDays, setCustomIntervalDays] = useState(
    editingRecord?.customIntervalDays ? String(editingRecord.customIntervalDays) : '30'
  );

  const [proofFile, setProofFile] = useState<File | null>(null);
  const [removeExistingProof, setRemoveExistingProof] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [duplicateWarning, setDuplicateWarning] = useState<PaymentRecord | null>(null);

  // Pastikan kategori/subkategori lalai tersedia apabila data dimuatkan
  useEffect(() => {
    if (!category && activeCategories.length > 0) {
      setCategory(activeCategories[0].name);
      if (activeCategories[0].subcategories.length > 0) {
        setSubcategory(activeCategories[0].subcategories[0]);
      }
    }
  }, [activeCategories, category]);

  const availableSubcategories = useMemo(() => {
    const found = categories.find((c) => c.name === category);
    const list = found?.subcategories ? [...found.subcategories] : [];
    if (
      editingRecord?.subcategory &&
      editingRecord.category === category &&
      !list.includes(editingRecord.subcategory)
    ) {
      list.push(editingRecord.subcategory);
    }
    return list;
  }, [categories, category, editingRecord]);

  // Dropdown ahli keluarga: pengguna TIDAK_AKTIF tidak boleh dipilih bagi rekod baharu,
  // namun rekod lama kekal mengekalkan pembayar asal walaupun dinyahaktifkan/dipadam secara logik.
  const selectablePayers = useMemo(() => {
    const activeOnly = memberOptions.filter((m) => m.status === 'AKTIF');
    const result = [...activeOnly];

    const historicalId = (editingRecord?.paidByUserId || '').trim();
    if (historicalId && !result.some((m) => m.userId === historicalId)) {
      const foundInactive = memberOptions.find((m) => m.userId === historicalId);
      if (foundInactive) {
        result.push({
          ...foundInactive,
          label: `${foundInactive.displayName} (${foundInactive.userId}) — Tidak Aktif`,
        });
      } else {
        result.push({
          userId: historicalId,
          displayName: historicalId,
          label: `${historicalId} (Rekod Lama)`,
          status: 'TIDAK_AKTIF',
        });
      }
    }

    return result.sort((a, b) => a.label.localeCompare(b.label, 'ms'));
  }, [memberOptions, editingRecord]);

  // Senarai aset aktif keluarga (autosort menaik A-Z) untuk pautan pilihan
  const selectableAssets = useMemo(() => {
    return assets
      .filter(
        (a) =>
          (a.status !== 'Diarkibkan' && a.status !== 'Dilupuskan') ||
          a.id === editingRecord?.assetId
      )
      .sort((a, b) => a.name.localeCompare(b.name, 'ms'));
  }, [assets, editingRecord]);

  const handleCategoryChange = (nextCat: string) => {
    setCategory(nextCat);
    setCustomSubcategory(false);
    const found = categories.find((c) => c.name === nextCat);
    if (found && found.subcategories.length > 0) {
      setSubcategory(found.subcategories[0]);
    } else {
      setSubcategory('');
    }
  };

  const handleStatusChange = (nextStatus: PaymentStatus) => {
    setStatus(nextStatus);
    if (nextStatus === 'Sudah Bayar' && !paymentDate) {
      setPaymentDate(todayStr);
    }
  };

  const executeSubmit = async (ignoreDuplicate = false) => {
    setError('');

    const amtNum = Number(amount);
    if (!Number.isFinite(amtNum) || amtNum < 0) {
      setError('Sila masukkan Jumlah Bil / Ansuran (RM) yang sah.');
      return;
    }

    if (!isEditing) {
      const selectedPayer = memberOptions.find((m) => m.userId === paidByUserId);
      if (selectedPayer && selectedPayer.status !== 'AKTIF') {
        setError('Pengguna tidak aktif tidak boleh dipilih untuk rekod pembayaran baharu.');
        return;
      }
    }

    if (!ignoreDuplicate) {
      const dup = findDuplicatePaymentRecord(
        existingRecords,
        {
          paymentName,
          provider,
          accountNumber,
          billingMonth,
          dueDate,
          isRecurring,
          recurrenceFrequency,
        },
        editingRecord?.id
      );
      if (dup) {
        setDuplicateWarning(dup);
        return;
      }
    }

    setDuplicateWarning(null);
    setSaving(true);
    try {
      const payload = {
        assetId: assetId || undefined,
        paymentName,
        category,
        subcategory,
        provider,
        accountNumber,
        billingMonth,
        amount: amtNum,
        paidAmount:
          status === 'Separa Bayar' && paidAmount !== ''
            ? Number(paidAmount)
            : status === 'Sudah Bayar'
            ? amtNum
            : undefined,
        billDate,
        dueDate,
        paymentDate: status === 'Sudah Bayar' || status === 'Separa Bayar' ? paymentDate : '',
        status,
        paymentMethod,
        paidByUserId: paidByUserId || profile.userId,
        notes,
        isRecurring,
        recurrenceFrequency: isRecurring ? recurrenceFrequency : undefined,
        customIntervalDays:
          isRecurring && recurrenceFrequency === 'Tersuai'
            ? Number(customIntervalDays) || 30
            : undefined,
      };

      if (editingRecord) {
        const res = await updatePaymentRecord(
          editingRecord,
          family,
          profile,
          payload,
          proofFile,
          removeExistingProof
        );
        const msg = res.uploadWarning
          ? `${res.uploadWarning}`
          : `Rekod ${editingRecord.paymentId} berjaya dikemas kini.`;
        onSuccess(msg);
      } else {
        const res = await createPaymentRecord(family, profile, payload, proofFile);
        const msg = res.uploadWarning
          ? `${res.uploadWarning}`
          : `Rekod pembayaran baharu (${res.paymentId}) berjaya disimpan.`;
        if (!onCancel) {
          // Reset form jika kekal pada tab Tambah Pembayaran
          setPaymentName('');
          setProvider('');
          setAccountNumber('');
          setAmount('');
          setPaidAmount('');
          setBillDate('');
          setPaymentDate('');
          setStatus('Belum Bayar');
          setAssetId('');
          setNotes('');
          setProofFile(null);
          setIsRecurring(false);
        }
        onSuccess(msg);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan rekod pembayaran.');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    executeSubmit(false);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {error && (
        <div className="p-3.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700 font-medium">
          {error}
        </div>
      )}

      {duplicateWarning && (
        <div className="p-4 rounded-xl border border-amber-300 bg-amber-50 space-y-2.5">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-900 space-y-1">
              <div className="font-bold">Rekod Pembayaran Serupa Dikesan!</div>
              <p>
                Rekod <span className="font-mono font-semibold">{duplicateWarning.paymentId}</span> (
                {duplicateWarning.paymentName} · {duplicateWarning.provider} · Tempoh{' '}
                {duplicateWarning.billingMonth} · Akhir {formatDateMY(duplicateWarning.dueDate)} ·{' '}
                {formatRM(duplicateWarning.amount)}) sudah wujud.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 pl-6">
            <button
              type="button"
              onClick={() => setDuplicateWarning(null)}
              className="px-3 py-1.5 rounded-lg border border-amber-300 bg-white text-xs font-semibold text-amber-900 hover:bg-amber-100 min-h-[36px]"
            >
              Semak Semula
            </button>
            <button
              type="button"
              onClick={() => executeSubmit(true)}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold min-h-[36px]"
            >
              Simpan Juga Sebagai Rekod Baharu
            </button>
          </div>
        </div>
      )}

      {/* Baris 1: Maklumat Asas Bil / Ansuran */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {editingRecord && (
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              ID Rekod (Automatik)
            </label>
            <input
              type="text"
              readOnly
              value={editingRecord.paymentId}
              className="w-full px-3 py-2 text-xs font-mono bg-slate-100 border border-slate-200 rounded-lg text-slate-700 min-h-[44px]"
            />
          </div>
        )}

        <div className={editingRecord ? 'lg:col-span-2' : 'md:col-span-2 lg:col-span-2'}>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Nama Pembayaran <span className="text-red-600">*</span>
          </label>
          <input
            type="text"
            required
            maxLength={150}
            value={paymentName}
            onChange={(e) => setPaymentName(e.target.value)}
            placeholder="Contoh: Bil Elektrik TNB Rumah / Ansuran Kereta Myvi"
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Bulan &amp; Tahun Pembayaran <span className="text-red-600">*</span>
          </label>
          <input
            type="month"
            required
            value={billingMonth}
            onChange={(e) => setBillingMonth(e.target.value)}
            className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Kategori Utama <span className="text-red-600">*</span>
          </label>
          <select
            required
            value={category}
            onChange={(e) => handleCategoryChange(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
          >
            <option value="">-- Pilih Kategori Utama --</option>
            {activeCategories.map((c) => (
              <option key={c.id} value={c.name}>
                {c.code}. {c.name}
                {!c.isActive ? ' (Tidak Aktif)' : ''}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Subkategori <span className="text-red-600">*</span>
          </label>
          <select
            required={!customSubcategory}
            value={customSubcategory ? '__CUSTOM__' : subcategory}
            onChange={(e) => {
              if (e.target.value === '__CUSTOM__') {
                setCustomSubcategory(true);
                setSubcategory('');
              } else {
                setCustomSubcategory(false);
                setSubcategory(e.target.value);
              }
            }}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
          >
            <option value="">-- Pilih Subkategori --</option>
            {availableSubcategories.map((sub) => (
              <option key={sub} value={sub}>
                {sub}
              </option>
            ))}
            <option value="__CUSTOM__">Taip Subkategori Lain...</option>
          </select>
          {(customSubcategory ||
            (subcategory && !availableSubcategories.includes(subcategory))) && (
            <input
              type="text"
              required
              maxLength={80}
              value={subcategory}
              onChange={(e) => setSubcategory(e.target.value)}
              placeholder="Masukkan subkategori..."
              className="w-full mt-2 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white min-h-[44px]"
            />
          )}
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Nama Penyedia <span className="text-red-600">*</span>
          </label>
          <input
            type="text"
            required
            maxLength={120}
            value={provider}
            onChange={(e) => setProvider(e.target.value)}
            placeholder="Contoh: TNB / Air Selangor / Maybank / Unifi"
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Nombor Akaun / Rujukan
          </label>
          <input
            type="text"
            maxLength={80}
            value={accountNumber}
            onChange={(e) => setAccountNumber(e.target.value)}
            placeholder="Contoh: 220012345678 / No. Pinjaman"
            className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Jumlah Bil / Ansuran (RM) <span className="text-red-600">*</span>
          </label>
          <input
            type="number"
            required
            min="0"
            step="0.01"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0.00"
            className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Status Pembayaran <span className="text-red-600">*</span>
          </label>
          <select
            required
            value={status}
            onChange={(e) => handleStatusChange(e.target.value as PaymentStatus)}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
          >
            {PAYMENT_STATUS_OPTIONS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        {status === 'Separa Bayar' && (
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Jumlah Sudah Dibayar (RM)
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              inputMode="decimal"
              value={paidAmount}
              onChange={(e) => setPaidAmount(e.target.value)}
              placeholder="0.00"
              className="w-full px-3 py-2 text-xs font-mono border border-amber-300 rounded-lg bg-amber-50/40 focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
            />
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Tarikh Bil
          </label>
          <input
            type="date"
            value={billDate}
            onChange={(e) => setBillDate(e.target.value)}
            className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Tarikh Akhir Pembayaran <span className="text-red-600">*</span>
          </label>
          <input
            type="date"
            required
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Tarikh Pembayaran {status === 'Sudah Bayar' && <span className="text-red-600">*</span>}
          </label>
          <input
            type="date"
            required={status === 'Sudah Bayar'}
            value={paymentDate}
            onChange={(e) => setPaymentDate(e.target.value)}
            className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Kaedah Pembayaran <span className="text-red-600">*</span>
          </label>
          <select
            required
            value={paymentMethod}
            onChange={(e) => setPaymentMethod(e.target.value as PaymentMethodBill)}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
          >
            {BILL_PAYMENT_METHOD_OPTIONS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Dibayar Oleh (ID Pengguna) <span className="text-red-600">*</span>
          </label>
          <select
            required
            value={paidByUserId}
            onChange={(e) => setPaidByUserId(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
          >
            <option value="">-- Pilih Ahli Keluarga --</option>
            {selectablePayers.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.label}
              </option>
            ))}
          </select>
          <p className="text-[11px] text-slate-500 mt-1">
            Disegerakkan secara langsung daripada Pengurusan Pengguna.
          </p>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Pautkan ke Aset (Pilihan)
          </label>
          <select
            value={assetId}
            onChange={(e) => setAssetId(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
          >
            <option value="">-- Tiada pautan aset --</option>
            {selectableAssets.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.assetCode})
              </option>
            ))}
          </select>
          <p className="text-[11px] text-slate-500 mt-1">
            Rekod akan dipaparkan dalam Sejarah Lengkap Aset berkaitan.
          </p>
        </div>
      </div>

      {/* Bukti Pembayaran & Pembayaran Berulang */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/50 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
              <Upload className="w-3.5 h-3.5 text-emerald-700" />
              <span>Bukti Pembayaran (Gambar atau PDF, maks 5MB)</span>
            </label>
          </div>

          <input
            type="file"
            accept="image/*,application/pdf"
            onChange={(e) => {
              const f = e.target.files?.[0] || null;
              setProofFile(f);
              if (f) setRemoveExistingProof(false);
            }}
            className="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-emerald-50 file:text-emerald-700 hover:file:bg-emerald-100 min-h-[44px]"
          />

          {proofFile && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
              <span className="truncate font-medium">Fail dipilih: {proofFile.name}</span>
              <button
                type="button"
                onClick={() => setProofFile(null)}
                className="text-emerald-700 hover:text-emerald-900 shrink-0 font-semibold"
              >
                Buang
              </button>
            </div>
          )}

          {editingRecord?.receiptUrl && !removeExistingProof && !proofFile && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white border border-slate-200 text-xs">
              <span className="flex items-center gap-1.5 text-slate-700 truncate">
                <FileText className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span className="truncate">
                  {editingRecord.receiptFileName || 'Bukti pembayaran sedia ada'}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setRemoveExistingProof(true)}
                className="inline-flex items-center gap-1 text-red-600 hover:text-red-700 font-semibold shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Tanggalkan</span>
              </button>
            </div>
          )}
        </div>

        <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/50 space-y-3">
          <div className="flex items-center justify-between">
            <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-900 cursor-pointer min-h-[28px]">
              <input
                type="checkbox"
                checked={isRecurring}
                onChange={(e) => setIsRecurring(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600 w-4 h-4"
              />
              <Repeat className="w-3.5 h-3.5 text-blue-700" />
              <span>Tetapkan Sebagai Pembayaran Berulang</span>
            </label>
          </div>

          {isRecurring ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Kekerapan Berulang
                </label>
                <select
                  value={recurrenceFrequency}
                  onChange={(e) => setRecurrenceFrequency(e.target.value as RecurrenceFrequency)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white min-h-[44px]"
                >
                  {RECURRENCE_FREQUENCY_OPTIONS.map((freq) => (
                    <option key={freq} value={freq}>
                      {freq}
                    </option>
                  ))}
                </select>
              </div>
              {recurrenceFrequency === 'Tersuai' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Selang Hari (Tersuai)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={3650}
                    value={customIntervalDays}
                    onChange={(e) => setCustomIntervalDays(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white min-h-[44px]"
                  />
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-slate-500 leading-relaxed">
              Aktifkan pilihan ini untuk bil atau ansuran berkala (mingguan, bulanan, suku tahun, atau tahunan) supaya rekod tempoh seterusnya boleh dijana secara automatik tanpa pendua.
            </p>
          )}
        </div>
      </div>

      {/* Catatan */}
      <div>
        <label className="block text-xs font-semibold text-slate-700 mb-1">
          Catatan Tambahan
        </label>
        <textarea
          rows={2}
          maxLength={600}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Nota rujukan bil, baki ansuran, atau maklumat tambahan..."
          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
        />
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 min-h-[44px]"
          >
            Batal
          </button>
        )}
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold min-h-[44px] disabled:opacity-60"
        >
          <Check className="w-4 h-4" />
          <span>
            {saving
              ? 'Menyimpan...'
              : editingRecord
              ? 'Simpan Kemas Kini'
              : 'Simpan Rekod Pembayaran'}
          </span>
        </button>
      </div>
    </form>
  );
}
