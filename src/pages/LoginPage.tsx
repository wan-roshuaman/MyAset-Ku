import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Lock, User } from 'lucide-react';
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
  } = useAuth();
  const navigate = useNavigate();

  const [userId, setUserId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    const savedId = localStorage.getItem('myaset_saved_userid');
    const savedPwd = localStorage.getItem('myaset_saved_pwd');
    if (savedId) {
      setUserId(savedId);
      setRememberMe(true);
    }
    if (savedPwd) {
      setPassword(savedPwd);
    }
  }, []);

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

    if (rememberMe) {
      localStorage.setItem('myaset_saved_userid', userId.trim());
      localStorage.setItem('myaset_saved_pwd', password);
    } else {
      localStorage.removeItem('myaset_saved_userid');
      localStorage.removeItem('myaset_saved_pwd');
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
              <div className="text-sm text-slate-200 mt-1">Super Admin, Pentadbir &amp; Ahli Keluarga</div>
            </div>
            <div>
              <div className="text-xs font-medium text-emerald-400">Mata Wang &amp; Tarikh Tempatan</div>
              <div className="text-sm text-slate-200 mt-1">Ringgit Malaysia (RM) &amp; DD/MM/YYYY</div>
            </div>
          </div>
        </div>

        <div className="text-xs text-slate-400">
          Hak Cipta Terpelihara · Pengurusan Aset Keluarga Berpusat
        </div>
      </div>

      {/* Panel Kanan: Borang Log Masuk */}
      <div className="flex-1 flex items-center justify-center px-4 py-10 lg:px-12">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 sm:p-8 shadow-sm">
          <div className="mb-6">
            <h2 className="font-display text-xl font-bold text-slate-900">
              Log Masuk Akaun
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Masukkan ID Pengguna dan kata laluan yang telah didaftarkan oleh pentadbir keluarga.
            </p>
          </div>

          {activeError && (
            <div
              role="alert"
              className="mb-5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 leading-relaxed"
            >
              {activeError}
            </div>
          )}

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
                  placeholder="cth: siti_ibu"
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

            <div className="flex items-center">
              <label className="flex items-center gap-2 cursor-pointer select-none text-xs">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 w-4 h-4"
                />
                <span className="text-slate-700 font-medium">Ingat ID Pengguna &amp; Kata Laluan</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors min-h-[44px]"
            >
              {submitting ? 'Mengesahkan...' : 'Log Masuk'}
            </button>
          </form>

          <p className="mt-6 pt-5 border-t border-slate-100 text-[11px] text-slate-500 text-center leading-relaxed">
            Ahli keluarga baharu perlu didaftarkan oleh pentadbir keluarga melalui modul Pengurusan Pengguna.{' '}
            <Link to="/pemulihan-pentadbir" className="font-semibold text-emerald-700 hover:underline">
              Pulihkan akses pentadbir
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
