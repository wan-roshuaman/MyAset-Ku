import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Lock, ShieldCheck, User } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

export function LoginPage() {
  const {
    firebaseUser,
    profile,
    needsOnboarding,
    loading,
    authError,
    clearAuthError,
    loginWithUserId,
    bootstrapAdmin,
    loginWithGoogle,
  } = useAuth();
  const navigate = useNavigate();

  const [mode, setMode] = useState<'login' | 'bootstrap'>('login');
  const [userId, setUserId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Medan pendaftaran Super Admin awal (sekali sahaja jika sistem kosong)
  const [familyName, setFamilyName] = useState('');
  const [familyCode, setFamilyCode] = useState('');
  const [displayName, setDisplayName] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && firebaseUser) {
      if (needsOnboarding) {
        navigate('/persediaan-keluarga', { replace: true });
      } else if (profile) {
        navigate('/dashboard', { replace: true });
      }
    }
  }, [loading, firebaseUser, profile, needsOnboarding, navigate]);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    clearAuthError();

    if (userId.trim().length < 3 || password.length < 6) {
      setFormError('Sila masukkan ID Pengguna dan kata laluan yang sah.');
      return;
    }

    setSubmitting(true);
    try {
      await loginWithUserId(userId, password);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Log masuk gagal.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleBootstrapSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    clearAuthError();

    if (familyName.trim().length < 2 || displayName.trim().length < 2 || userId.trim().length < 3 || password.length < 8) {
      setFormError('Sila lengkapkan semua maklumat wajib. Kata laluan minimum 8 aksara.');
      return;
    }

    setSubmitting(true);
    try {
      await bootstrapAdmin({
        familyName,
        familyCode: familyCode || 'KELUARGA_UTAMA',
        userId,
        displayName,
        password,
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Pendaftaran awal gagal.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleLogin = async () => {
    setFormError(null);
    clearAuthError();
    setSubmitting(true);
    try {
      await loginWithGoogle();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Log masuk Google dibatalkan atau gagal.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const activeError = formError || authError;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Panel Kiri: Identiti & Ringkasan */}
      <div className="lg:w-[46%] bg-[#0F172A] text-white px-6 py-10 lg:px-14 lg:py-16 flex flex-col justify-between">
        <div>
          <div className="font-display text-2xl font-bold tracking-tight text-white">
            MyAset-Ku
          </div>
          <p className="text-sm text-slate-300 mt-1">
            Sistem Pengurusan Aset, Pembelian, Penggunaan dan Penyelenggaraan Keluarga
          </p>
        </div>

        <div className="my-10 lg:my-0 max-w-md">
          <h1 className="font-display text-3xl lg:text-4xl font-bold leading-tight text-balance">
            Rekod aset keluarga tersusun, terjamin dan mudah dipantau.
          </h1>
          <p className="mt-4 text-sm lg:text-base text-slate-300 leading-relaxed">
            Pantau inventori rumah, rekod pembelian, jadual servis kenderaan, penggantian tong gas dan tempoh waranti dalam satu pangkalan data keluarga yang selamat.
          </p>

          <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-4 pt-6 border-t border-slate-800">
            <div>
              <div className="text-xs font-medium text-emerald-400">Kawalan Akses Berperanan</div>
              <div className="text-sm text-slate-200 mt-1">Super Admin, Pentadbir & Ahli Keluarga</div>
            </div>
            <div>
              <div className="text-xs font-medium text-emerald-400">Mata Wang & Tarikh Tempatan</div>
              <div className="text-sm text-slate-200 mt-1">Ringgit Malaysia (RM) & DD/MM/YYYY</div>
            </div>
          </div>
        </div>

        <div className="text-xs text-slate-400">
          Hak Cipta Terpelihara · Pengurusan Aset Keluarga Berpusat
        </div>
      </div>

      {/* Panel Kanan: Borang Log Masuk */}
      <div className="flex-1 flex items-center justify-center px-4 py-10 lg:px-12">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
          <div className="flex items-center justify-between gap-4 mb-6">
            <div>
              <h2 className="font-display text-xl font-bold text-slate-900">
                {mode === 'login' ? 'Log Masuk Akaun' : 'Persediaan Super Admin Awal'}
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                {mode === 'login'
                  ? 'Masukkan ID Pengguna dan kata laluan yang ditetapkan.'
                  : 'Digunakan sekali sahaja apabila sistem masih belum mempunyai pentadbir.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg mb-6">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setFormError(null);
              }}
              className={`flex-1 py-2 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                mode === 'login'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Log Masuk ID Pengguna
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('bootstrap');
                setFormError(null);
              }}
              className={`flex-1 py-2 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                mode === 'bootstrap'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Daftar Pentadbir Pertama
            </button>
          </div>

          {activeError && (
            <div
              role="alert"
              className="mb-5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 leading-relaxed"
            >
              {activeError}
            </div>
          )}

          {mode === 'login' ? (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div>
                <label htmlFor="userId" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  ID Pengguna
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="userId"
                    type="text"
                    autoComplete="username"
                    value={userId}
                    onChange={(e) => setUserId(e.target.value)}
                    placeholder="cth: ahmad_ketua"
                    className="w-full pl-9 pr-3.5 py-2.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                    required
                  />
                </div>
              </div>

              <div>
                <label htmlFor="password" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Kata Laluan
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan kata laluan"
                    className="w-full pl-9 pr-10 py-2.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                    aria-label={showPassword ? 'Sembunyikan kata laluan' : 'Tunjukkan kata laluan'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors min-h-[44px]"
              >
                {submitting ? 'Mengesahkan...' : 'Log Masuk'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleBootstrapSubmit} className="space-y-3.5">
              <div>
                <label htmlFor="famName" className="block text-xs font-semibold text-slate-700 mb-1">
                  Nama Keluarga
                </label>
                <input
                  id="famName"
                  type="text"
                  value={familyName}
                  onChange={(e) => setFamilyName(e.target.value)}
                  placeholder="cth: Keluarga Encik Ahmad"
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="famCode" className="block text-xs font-semibold text-slate-700 mb-1">
                    Kod Keluarga
                  </label>
                  <input
                    id="famCode"
                    type="text"
                    value={familyCode}
                    onChange={(e) => setFamilyCode(e.target.value.toUpperCase())}
                    placeholder="AHMAD_01"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label htmlFor="bootUserId" className="block text-xs font-semibold text-slate-700 mb-1">
                    ID Pengguna
                  </label>
                  <input
                    id="bootUserId"
                    type="text"
                    value={userId}
                    onChange={(e) => setUserId(e.target.value)}
                    placeholder="ahmad_admin"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                    required
                  />
                </div>
              </div>
              <div>
                <label htmlFor="bootDisplayName" className="block text-xs font-semibold text-slate-700 mb-1">
                  Nama Penuh
                </label>
                <input
                  id="bootDisplayName"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Ahmad bin Abdullah"
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  required
                />
              </div>
              <div>
                <label htmlFor="bootPassword" className="block text-xs font-semibold text-slate-700 mb-1">
                  Kata Laluan (Min. 8 Aksara)
                </label>
                <input
                  id="bootPassword"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Sekurang-kurangnya 8 aksara"
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  required
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 rounded-lg bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-semibold transition-colors min-h-[44px]"
              >
                {submitting ? 'Mendaftarkan...' : 'Daftar Super Admin Pertama'}
              </button>
            </form>
          )}

          <div className="my-6 flex items-center gap-3">
            <div className="flex-1 h-px bg-slate-200" />
            <span className="text-xs text-slate-400">atau</span>
            <div className="flex-1 h-px bg-slate-200" />
          </div>

          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={submitting}
            className="w-full flex items-center justify-center gap-2.5 py-2.5 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-medium transition-colors min-h-[44px]"
          >
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <span>Log Masuk dengan Akaun Google</span>
          </button>
          <p className="mt-3 text-[11px] text-slate-500 text-center leading-relaxed">
            Pendaftaran pentadbir awam adalah dihadkan. Ahli keluarga baharu perlu didaftarkan oleh pentadbir keluarga.
          </p>
        </div>
      </div>
    </div>
  );
}
