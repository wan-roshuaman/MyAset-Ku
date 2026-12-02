import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  subscribeSystemSettings,
  updateFamilyProfile,
  updateSystemSettings,
} from '../services/firestoreService';
import { VALIDATION_LIMITS } from '../utils/formatters';

export function SettingsPage() {
  const { family, profile, refreshProfile } = useAuth();

  const [familyName, setFamilyName] = useState('');
  const [familyCode, setFamilyCode] = useState('');
  const [address, setAddress] = useState('');

  const [warrantyAlertDays, setWarrantyAlertDays] = useState(30);
  const [serviceAlertDays, setServiceAlertDays] = useState(14);
  const [enableAuditTrail, setEnableAuditTrail] = useState(true);

  const [savingFamily, setSavingFamily] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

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

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h2 className="font-display text-xl font-bold text-slate-900">
          Admin dan Tetapan Sistem
        </h2>
        <p className="text-sm text-slate-600 mt-0.5">
          Kemas kini profil keluarga, tempoh amaran peringatan dan keutamaan jejak audit.
        </p>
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
            <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Keluarga</label>
            <input
              type="text"
              value={familyName}
              onChange={(e) => setFamilyName(e.target.value)}
              maxLength={VALIDATION_LIMITS.familyNameMax}
              required
              className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Kod Keluarga</label>
            <input
              type="text"
              value={familyCode}
              onChange={(e) => setFamilyCode(e.target.value.toUpperCase())}
              maxLength={VALIDATION_LIMITS.familyCodeMax}
              required
              className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-mono"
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
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold"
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
              className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-mono"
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
              className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-mono"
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
            Format Tarikh: <span className="font-mono font-medium text-slate-700">DD/MM/YYYY</span> · Mata Wang: <span className="font-mono font-medium text-slate-700">RM (MYR)</span>
          </div>

          <button
            type="submit"
            disabled={savingSettings}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
          >
            <Save className="w-4 h-4" />
            <span>{savingSettings ? 'Menyimpan...' : 'Simpan Tetapan Sistem'}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
