import React, { useState } from 'react';
import { Check, Edit3, Plus, Power, PowerOff, X } from 'lucide-react';
import type { Family, PaymentCategory, UserProfile } from '../types';
import {
  createPaymentCategory,
  togglePaymentCategoryActive,
  updatePaymentCategory,
} from '../services/paymentRecordService';

interface PaymentCategoryModalProps {
  open: boolean;
  onClose: () => void;
  family: Family;
  profile: UserProfile;
  categories: PaymentCategory[];
}

export function PaymentCategoryModal({
  open,
  onClose,
  family,
  profile,
  categories,
}: PaymentCategoryModalProps) {
  const [editingCat, setEditingCat] = useState<PaymentCategory | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [sortOrder, setSortOrder] = useState('10');
  const [subcategoriesText, setSubcategoriesText] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  if (!open) return null;

  const openCreate = () => {
    setEditingCat(null);
    setName('');
    setCode('');
    setSortOrder(String((categories.length + 1) * 1));
    setSubcategoriesText('');
    setIsActive(true);
    setError('');
    setShowForm(true);
  };

  const openEdit = (cat: PaymentCategory) => {
    setEditingCat(cat);
    setName(cat.name);
    setCode(cat.code);
    setSortOrder(String(cat.sortOrder ?? 1));
    setSubcategoriesText((cat.subcategories || []).join('\n'));
    setIsActive(cat.isActive);
    setError('');
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');

    const subs = subcategoriesText
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (name.trim().length < 2) {
      setError('Nama kategori mestilah sekurang-kurangnya 2 aksara.');
      return;
    }
    if (subs.length === 0) {
      setError('Sila masukkan sekurang-kurangnya satu subkategori.');
      return;
    }
    if (subs.length > 60) {
      setError('Maksimum 60 subkategori dibenarkan bagi setiap kategori.');
      return;
    }

    setSaving(true);
    try {
      if (editingCat) {
        await updatePaymentCategory(editingCat.id, family, profile, {
          code: code.trim() || editingCat.code,
          name: name.trim(),
          subcategories: subs,
          isActive,
          sortOrder: Number(sortOrder) || 1,
        });
        setNotice(`Kategori "${name.trim()}" berjaya dikemas kini.`);
      } else {
        await createPaymentCategory(family, profile, {
          code: code.trim(),
          name: name.trim(),
          subcategories: subs,
          isActive,
          sortOrder: Number(sortOrder) || 50,
        });
        setNotice(`Kategori baharu "${name.trim()}" berjaya ditambah.`);
      }
      setShowForm(false);
      setEditingCat(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan kategori pembayaran.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (cat: PaymentCategory) => {
    setError('');
    setNotice('');
    try {
      await togglePaymentCategoryActive(cat, family, profile);
      setNotice(
        `Kategori "${cat.name}" telah ${cat.isActive ? 'dinyahaktifkan' : 'diaktifkan semula'}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menukar status kategori.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white border border-slate-200 rounded-xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">
              Pengurusan Kategori Pembayaran
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Tambah, sunting, aktifkan atau nyahaktifkan kategori dan subkategori bil serta ansuran.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-lg border border-slate-200 bg-white flex items-center justify-center text-slate-600 hover:bg-slate-100 shrink-0"
            aria-label="Tutup pengurusan kategori"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-6 overflow-y-auto space-y-4">
          {error && (
            <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
              {error}
            </div>
          )}
          {notice && (
            <div className="p-3 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-emerald-800">
              {notice}
            </div>
          )}

          {showForm ? (
            <form onSubmit={handleSave} className="border border-slate-200 rounded-xl p-4 bg-slate-50/70 space-y-4">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-slate-900">
                  {editingCat ? `Sunting Kategori: ${editingCat.name}` : 'Tambah Kategori Pembayaran Baharu'}
                </h4>
                <button
                  type="button"
                  onClick={() => {
                    setShowForm(false);
                    setEditingCat(null);
                  }}
                  className="text-xs font-medium text-slate-600 hover:text-slate-900"
                >
                  Batal
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Kategori <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Contoh: Langganan Digital Keluarga"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kod / Susunan
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      maxLength={32}
                      value={code}
                      onChange={(e) => setCode(e.target.value.toUpperCase())}
                      placeholder="G"
                      className="w-20 px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white min-h-[44px]"
                    />
                    <input
                      type="number"
                      min={0}
                      max={9999}
                      value={sortOrder}
                      onChange={(e) => setSortOrder(e.target.value)}
                      className="flex-1 px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white min-h-[44px]"
                      aria-label="Susunan"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Senarai Subkategori (Satu baris setiap item atau pisahkan dengan koma) <span className="text-red-600">*</span>
                </label>
                <textarea
                  rows={5}
                  required
                  value={subcategoriesText}
                  onChange={(e) => setSubcategoriesText(e.target.value)}
                  placeholder={'Contoh:\nBil Elektrik\nBil Air\nBil Internet'}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Maksimum 60 subkategori bagi setiap kategori utama.
                </p>
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                />
                <span>Kategori aktif dan boleh dipilih dalam borang baharu</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowForm(false);
                    setEditingCat(null);
                  }}
                  className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 min-h-[40px]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold min-h-[40px] disabled:opacity-60"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{saving ? 'Menyimpan...' : 'Simpan Kategori'}</span>
                </button>
              </div>
            </form>
          ) : (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={openCreate}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold min-h-[44px]"
              >
                <Plus className="w-4 h-4" />
                <span>Tambah Kategori Baharu</span>
              </button>
            </div>
          )}

          <div className="space-y-2.5">
            {categories.map((cat) => (
              <div
                key={cat.id}
                className={`border rounded-xl p-4 transition-colors ${
                  cat.isActive ? 'border-slate-200 bg-white' : 'border-slate-200 bg-slate-50 opacity-75'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-slate-900 text-white font-mono text-[11px] font-bold">
                        {cat.code}
                      </span>
                      <span className="font-display text-sm font-bold text-slate-900">
                        {cat.name}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                          cat.isActive
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {cat.isActive ? 'Aktif' : 'Tidak Aktif'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      {(cat.subcategories || []).length} subkategori:{' '}
                      <span className="text-slate-700">
                        {(cat.subcategories || []).slice(0, 6).join(', ')}
                        {(cat.subcategories || []).length > 6
                          ? ` ... (+${cat.subcategories.length - 6} lagi)`
                          : ''}
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEdit(cat)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 min-h-[36px]"
                      title="Sunting kategori"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Sunting</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggle(cat)}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border text-xs font-medium min-h-[36px] ${
                        cat.isActive
                          ? 'border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800'
                          : 'border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {cat.isActive ? (
                        <>
                          <PowerOff className="w-3.5 h-3.5" />
                          <span>Nyahaktif</span>
                        </>
                      ) : (
                        <>
                          <Power className="w-3.5 h-3.5" />
                          <span>Aktifkan</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
