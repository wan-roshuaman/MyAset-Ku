import React, { useEffect, useMemo, useState } from 'react';
import { ImagePlus, Trash2, Upload, X } from 'lucide-react';
import { createAsset, updateAsset } from '../services/assetService';
import type { Asset, AssetStatus, Category, Family, UserProfile } from '../types';
import { VALIDATION_LIMITS } from '../utils/formatters';

interface AssetFormModalProps {
  open: boolean;
  onClose: () => void;
  family: Family;
  profile: UserProfile;
  categories: Category[];
  editingAsset?: Asset | null;
  onSuccess: (message: string, warning?: string) => void;
}

const ASSET_STATUSES: AssetStatus[] = [
  'Aktif',
  'Tidak aktif',
  'Dalam pembaikan',
  'Dilupuskan',
  'Diarkibkan',
];

export function AssetFormModal({
  open,
  onClose,
  family,
  profile,
  categories,
  editingAsset,
  onSuccess,
}: AssetFormModalProps) {
  const isAdmin = profile.role === 'SUPER_ADMIN' || profile.role === 'FAMILY_ADMIN';
  const activeCategories = useMemo(
    () => categories.filter((c) => !c.isArchived || c.id === editingAsset?.categoryId),
    [categories, editingAsset]
  );

  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [subcategory, setSubcategory] = useState('');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [purchaseDate, setPurchaseDate] = useState('');
  const [purchasePrice, setPurchasePrice] = useState('0');
  const [warrantyStartDate, setWarrantyStartDate] = useState('');
  const [warrantyExpiryDate, setWarrantyExpiryDate] = useState('');
  const [supplier, setSupplier] = useState('');
  const [location, setLocation] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [status, setStatus] = useState<AssetStatus>('Aktif');
  const [description, setDescription] = useState('');
  const [notes, setNotes] = useState('');

  const [existingPhotos, setExistingPhotos] = useState<string[]>([]);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [pendingPreviews, setPendingPreviews] = useState<string[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);

    if (editingAsset) {
      setName(editingAsset.name);
      setCategoryId(editingAsset.categoryId);
      setSubcategory(editingAsset.subcategory || '');
      setBrand(editingAsset.brand || '');
      setModel(editingAsset.model || '');
      setSerialNumber(editingAsset.serialNumber || '');
      setPurchaseDate(editingAsset.purchaseDate || '');
      setPurchasePrice(String(editingAsset.purchasePrice ?? 0));
      setWarrantyStartDate(editingAsset.warrantyStartDate || '');
      setWarrantyExpiryDate(editingAsset.warrantyExpiryDate || '');
      setSupplier(editingAsset.supplier || '');
      setLocation(editingAsset.location || '');
      setOwnerName(editingAsset.ownerName || '');
      setStatus(editingAsset.status);
      setDescription(editingAsset.description || '');
      setNotes(editingAsset.notes || '');
      setExistingPhotos(editingAsset.photoUrls || []);
    } else {
      setName('');
      setCategoryId(activeCategories[0]?.id || '');
      setSubcategory('');
      setBrand('');
      setModel('');
      setSerialNumber('');
      setPurchaseDate('');
      setPurchasePrice('0');
      setWarrantyStartDate('');
      setWarrantyExpiryDate('');
      setSupplier('');
      setLocation('');
      setOwnerName(profile.displayName);
      setStatus('Aktif');
      setDescription('');
      setNotes('');
      setExistingPhotos([]);
    }
    setPendingFiles([]);
    setPendingPreviews([]);
  }, [open, editingAsset, activeCategories, profile.displayName]);

  useEffect(() => {
    return () => {
      pendingPreviews.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [pendingPreviews]);

  const selectedCategory = useMemo(
    () => activeCategories.find((c) => c.id === categoryId),
    [activeCategories, categoryId]
  );

  const availableSubcategories = selectedCategory?.subcategories || [];

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const totalAllowed =
      VALIDATION_LIMITS.assetMaxPhotos - existingPhotos.length - pendingFiles.length;
    if (totalAllowed <= 0) {
      setError(`Maksimum ${VALIDATION_LIMITS.assetMaxPhotos} gambar dibenarkan bagi setiap aset.`);
      return;
    }

    const accepted: File[] = [];
    const previews: string[] = [];
    for (const file of files.slice(0, totalAllowed)) {
      if (!file.type.startsWith('image/')) {
        setError(`Fail "${file.name}" diabaikan kerana bukan format gambar.`);
        continue;
      }
      if (file.size > VALIDATION_LIMITS.maxImageBytes) {
        setError(`Fail "${file.name}" melebihi had saiz 5MB.`);
        continue;
      }
      accepted.push(file);
      previews.push(URL.createObjectURL(file));
    }

    setPendingFiles((prev) => [...prev, ...accepted]);
    setPendingPreviews((prev) => [...prev, ...previews]);
    e.target.value = '';
  };

  const removeExistingPhoto = (index: number) => {
    setExistingPhotos((prev) => prev.filter((_, i) => i !== index));
  };

  const removePendingFile = (index: number) => {
    URL.revokeObjectURL(pendingPreviews[index]);
    setPendingFiles((prev) => prev.filter((_, i) => i !== index));
    setPendingPreviews((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (name.trim().length < 2) {
      setError('Nama aset mesti sekurang-kurangnya 2 aksara.');
      return;
    }
    if (!categoryId || !selectedCategory) {
      setError('Sila pilih kategori aset terlebih dahulu.');
      return;
    }
    const priceNum = Number(purchasePrice);
    if (Number.isNaN(priceNum) || priceNum < 0) {
      setError('Harga pembelian mestilah nombor RM yang sah (>= 0).');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        name,
        categoryId: selectedCategory.id,
        categoryName: selectedCategory.name,
        subcategory,
        brand,
        model,
        serialNumber,
        purchaseDate,
        purchasePrice: priceNum,
        warrantyStartDate,
        warrantyExpiryDate,
        supplier,
        location,
        ownerName,
        description,
        notes,
        status,
        photoUrls: existingPhotos,
      };

      if (editingAsset) {
        const res = await updateAsset(editingAsset, family, profile, payload, pendingFiles);
        onSuccess(
          `Aset "${name.trim()}" (${editingAsset.assetCode}) berjaya dikemas kini.`,
          res.uploadWarning
        );
      } else {
        const res = await createAsset(family, profile, payload, pendingFiles);
        onSuccess(
          `Aset "${name.trim()}" (${res.assetCode}) berjaya didaftarkan.`,
          res.uploadWarning
        );
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan rekod aset.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white border border-slate-200 rounded-xl max-w-3xl w-full max-h-[92vh] flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="font-display text-lg font-bold text-slate-900">
              {editingAsset ? `Sunting Aset · ${editingAsset.assetCode}` : 'Daftar Aset Baharu'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Lengkapkan maklumat terperinci aset keluarga dan lampirkan gambar sokongan.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
            aria-label="Tutup borang aset"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
          {error && (
            <div role="alert" className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {error}
            </div>
          )}

          {activeCategories.length === 0 && (
            <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
              Tiada kategori aktif ditemui. Sila wujudkan kategori di modul Kategori dan Subkategori sebelum mendaftarkan aset.
            </div>
          )}

          {/* Maklumat Asas */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nama Aset *
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={VALIDATION_LIMITS.assetNameMax}
                placeholder="cth: Peti Sejuk Inverter 2 Pintu / Perodua Myvi 1.5"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Kategori *
              </label>
              <select
                value={categoryId}
                onChange={(e) => {
                  setCategoryId(e.target.value);
                  setSubcategory('');
                }}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                required
              >
                <option value="" disabled>
                  Pilih kategori
                </option>
                {activeCategories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Subkategori
              </label>
              {availableSubcategories.length > 0 ? (
                <select
                  value={subcategory}
                  onChange={(e) => setSubcategory(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                >
                  <option value="">Tiada / Pilih subkategori</option>
                  {availableSubcategories.map((sub) => (
                    <option key={sub} value={sub}>
                      {sub}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={subcategory}
                  onChange={(e) => setSubcategory(e.target.value)}
                  maxLength={60}
                  placeholder="cth: Peti sejuk"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
                />
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Jenama</label>
              <input
                type="text"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                maxLength={VALIDATION_LIMITS.assetBrandMax}
                placeholder="cth: Panasonic / Perodua"
                className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Model</label>
              <input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                maxLength={VALIDATION_LIMITS.assetModelMax}
                placeholder="cth: NR-BX421 / Advance AV"
                className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nombor Siri / No. Pendaftaran
              </label>
              <input
                type="text"
                value={serialNumber}
                onChange={(e) => setSerialNumber(e.target.value)}
                maxLength={VALIDATION_LIMITS.assetSerialMax}
                placeholder="cth: SN-882910 atau WYY 1234"
                className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Status *</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as AssetStatus)}
                className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {ASSET_STATUSES.filter((s) => isAdmin || s !== 'Diarkibkan').map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Pembelian & Waranti */}
          <div className="pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Tarikh Pembelian
              </label>
              <input
                type="date"
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Harga Pembelian (RM) *
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={purchasePrice}
                onChange={(e) => setPurchasePrice(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Mula Waranti
              </label>
              <input
                type="date"
                value={warrantyStartDate}
                onChange={(e) => setWarrantyStartDate(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Tamat Waranti
              </label>
              <input
                type="date"
                value={warrantyExpiryDate}
                onChange={(e) => setWarrantyExpiryDate(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
              />
            </div>
          </div>

          {/* Lokasi, Pembekal & Pemilik */}
          <div className="pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Pembekal / Kedai
              </label>
              <input
                type="text"
                value={supplier}
                onChange={(e) => setSupplier(e.target.value)}
                maxLength={VALIDATION_LIMITS.assetSupplierMax}
                placeholder="cth: Harvey Norman / Senheng"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Lokasi Penyimpanan
              </label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                maxLength={VALIDATION_LIMITS.assetLocationMax}
                placeholder="cth: Dapur / Ruang Tamu / Garaj"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Pemilik / Penjaga Bertanggungjawab
              </label>
              <input
                type="text"
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                maxLength={VALIDATION_LIMITS.assetOwnerMax}
                placeholder="Nama ahli keluarga"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
          </div>

          {/* Penerangan & Nota */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Penerangan</label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={VALIDATION_LIMITS.assetDescMax}
                placeholder="Spesifikasi ringkas atau ciri aset"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nota Tambahan</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={VALIDATION_LIMITS.assetNotesMax}
                placeholder="Catatan tambahan atau nombor polisi insurans"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
          </div>

          {/* Muat Naik Berbilang Gambar */}
          <div className="pt-4 border-t border-slate-100">
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <ImagePlus className="w-4 h-4 text-emerald-600" />
                <span>Foto Aset ({existingPhotos.length + pendingFiles.length}/10)</span>
              </label>
              <span className="text-[11px] text-slate-500">Format imej sahaja · Maks 5MB/fail</span>
            </div>

            <label className="flex flex-col items-center justify-center border border-dashed border-slate-300 rounded-xl p-4 bg-slate-50 hover:bg-slate-100/70 cursor-pointer transition-colors">
              <Upload className="w-5 h-5 text-slate-500 mb-1" />
              <span className="text-xs font-medium text-slate-700">
                Klik untuk memilih satu atau lebih gambar aset
              </span>
              <input
                type="file"
                accept="image/*"
                multiple
                onChange={handleFileChange}
                className="hidden"
              />
            </label>

            {(existingPhotos.length > 0 || pendingPreviews.length > 0) && (
              <div className="mt-3 grid grid-cols-3 sm:grid-cols-5 gap-2.5">
                {existingPhotos.map((url, idx) => (
                  <div
                    key={`exist-${idx}`}
                    className="relative aspect-square rounded-lg overflow-hidden border border-slate-200 bg-slate-100"
                  >
                    <img
                      src={url}
                      alt={`Foto aset ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => removeExistingPhoto(idx)}
                      className="absolute top-1 right-1 p-1 rounded bg-slate-900/75 text-white hover:bg-red-600"
                      aria-label="Buang foto"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}

                {pendingPreviews.map((url, idx) => (
                  <div
                    key={`pend-${idx}`}
                    className="relative aspect-square rounded-lg overflow-hidden border border-emerald-300 bg-emerald-50"
                  >
                    <img
                      src={url}
                      alt={`Pratonton baharu ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => removePendingFile(idx)}
                      className="absolute top-1 right-1 p-1 rounded bg-slate-900/75 text-white hover:bg-red-600"
                      aria-label="Batalkan gambar baharu"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[40px]"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting || activeCategories.length === 0}
              className="px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold min-h-[40px]"
            >
              {submitting
                ? 'Menyimpan...'
                : editingAsset
                  ? 'Kemaskini Aset'
                  : 'Daftar Aset'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
