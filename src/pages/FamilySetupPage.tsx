import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckSquare, LogOut } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { createFamilyAndInitialAdmin } from '../services/firestoreService';
import { VALIDATION_LIMITS } from '../utils/formatters';

export function FamilySetupPage() {
  const { firebaseUser, profile, needsOnboarding, loading, refreshProfile, logout } = useAuth();
  const navigate = useNavigate();

  const [familyName, setFamilyName] = useState('');
  const [familyCode, setFamilyCode] = useState('KELUARGA_01');
  const [address, setAddress] = useState('');
  const [userId, setUserId] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [relation, setRelation] = useState('Ketua Keluarga');
  const [seedDefaults, setSeedDefaults] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !firebaseUser) {
      navigate('/log-masuk', { replace: true });
    } else if (!loading && profile && !needsOnboarding) {
      navigate('/dashboard', { replace: true });
    }
  }, [loading, firebaseUser, profile, needsOnboarding, navigate]);

  useEffect(() => {
    if (firebaseUser) {
      setDisplayName((prev) => prev || firebaseUser.displayName || 'Pentadbir Keluarga');
      const emailPrefix = firebaseUser.email?.split('@')[0]?.replace(/[^a-zA-Z0-9_.-]/g, '_') || '';
      if (emailPrefix && !userId) {
        setUserId(emailPrefix.toLowerCase().slice(0, 24));
      }
    }
  }, [firebaseUser, userId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setError(null);

    const cleanUserId = userId.trim().toLowerCase();
    if (!VALIDATION_LIMITS.userIdPattern.test(cleanUserId) || cleanUserId.length < 3) {
      setError('ID Pengguna mesti mengandungi 3–32 aksara sah (huruf, nombor, _, ., -).');
      return;
    }
    if (familyName.trim().length < 2 || displayName.trim().length < 2) {
      setError('Nama keluarga dan nama penuh diperlukan.');
      return;
    }

    setSubmitting(true);
    try {
      await createFamilyAndInitialAdmin({
        uid: firebaseUser.uid,
        email: firebaseUser.email,
        familyName,
        familyCode,
        address,
        userId: cleanUserId,
        displayName,
        relation,
        seedDefaults,
      });
      await refreshProfile();
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan profil keluarga.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 sm:p-6">
      <div className="max-w-xl w-full bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
        <div className="flex items-start justify-between gap-4 pb-5 border-b border-slate-200">
          <div>
            <div className="text-xs font-semibold text-emerald-700 mb-1">
              Persediaan Akaun Pertama · MyAset-Ku
            </div>
            <h1 className="font-display text-xl font-bold text-slate-900">
              Lengkapkan Profil Keluarga Anda
            </h1>
            <p className="text-xs text-slate-600 mt-1">
              Akaun semasa anda ({firebaseUser?.email || firebaseUser?.uid}) belum dipautkan kepada mana-mana keluarga. Cipta ruang keluarga baharu sebagai Super Admin.
            </p>
          </div>
          <button
            type="button"
            onClick={() => logout()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar</span>
          </button>
        </div>

        {error && (
          <div role="alert" className="mt-5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="setupFamilyName" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nama Keluarga
              </label>
              <input
                id="setupFamilyName"
                type="text"
                value={familyName}
                onChange={(e) => setFamilyName(e.target.value)}
                placeholder="cth: Keluarga Wan Aman"
                maxLength={VALIDATION_LIMITS.familyNameMax}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                required
              />
            </div>

            <div>
              <label htmlFor="setupFamilyCode" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Kod Rujukan Keluarga
              </label>
              <input
                id="setupFamilyCode"
                type="text"
                value={familyCode}
                onChange={(e) => setFamilyCode(e.target.value.toUpperCase())}
                placeholder="KELUARGA_01"
                maxLength={VALIDATION_LIMITS.familyCodeMax}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                required
              />
            </div>
          </div>

          <div>
            <label htmlFor="setupAddress" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Alamat Kediaman (Pilihan)
            </label>
            <input
              id="setupAddress"
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="cth: No. 12, Jalan Harmoni, Shah Alam"
              maxLength={VALIDATION_LIMITS.familyAddressMax}
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="setupUserId" className="block text-xs font-semibold text-slate-700 mb-1.5">
                ID Pengguna
              </label>
              <input
                id="setupUserId"
                type="text"
                value={userId}
                onChange={(e) => setUserId(e.target.value)}
                placeholder="wan_aman"
                maxLength={VALIDATION_LIMITS.userIdMax}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                required
              />
            </div>
            <div>
              <label htmlFor="setupDisplayName" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nama Penuh
              </label>
              <input
                id="setupDisplayName"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                maxLength={VALIDATION_LIMITS.displayNameMax}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                required
              />
            </div>
            <div>
              <label htmlFor="setupRelation" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Peranan / Hubungan
              </label>
              <input
                id="setupRelation"
                type="text"
                value={relation}
                onChange={(e) => setRelation(e.target.value)}
                maxLength={40}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
              />
            </div>
          </div>

          <label className="flex items-start gap-3 p-3.5 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={seedDefaults}
              onChange={(e) => setSeedDefaults(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
            />
            <div className="text-xs text-slate-700 leading-relaxed">
              <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                <CheckSquare className="w-3.5 h-3.5 text-emerald-600" />
                Sertakan 6 Kategori Aset Cadangan Awal
              </div>
              Elektrik, Elektronik, Kenderaan, Motosikal, Gas dan Peralatan Rumah beserta subkategorinya (boleh diubah suai pada bila-bila masa).
            </div>
          </label>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors min-h-[44px]"
          >
            {submitting ? 'Menyimpan Persediaan Keluarga...' : 'Cipta Keluarga dan Masuk ke Dashboard'}
          </button>
        </form>
      </div>
    </div>
  );
}
