import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, KeyRound, ShieldCheck, UserPlus, Users } from 'lucide-react';
import { GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { useAuth } from '../contexts/AuthContext';
import { auth } from '../lib/firebase';
import { callAdminCreateUser } from '../services/firestoreService';

export function AdminRecoveryPage() {
  const { firebaseUser, profile, family, loading, needsOnboarding } = useAuth();
  const navigate = useNavigate();

  const [authenticating, setAuthenticating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [newAdminUserId, setNewAdminUserId] = useState('');
  const [newAdminName, setNewAdminName] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [creatingAdmin, setCreatingAdmin] = useState(false);
  const [createdSuccess, setCreatedSuccess] = useState<string | null>(null);

  const isAdmin = profile?.role === 'SUPER_ADMIN' || profile?.role === 'FAMILY_ADMIN';

  const handleRecoverSession = async () => {
    setError(null);
    setAuthenticating(true);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, provider);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user') {
        setError('Tetingkap pengesahan ditutup sebelum selesai.');
      } else if (code === 'auth/popup-blocked') {
        setError('Tetingkap pop-up disekat oleh pelayar. Sila benarkan pop-up untuk tapak ini.');
      } else {
        setError(err instanceof Error ? err.message : 'Pengesahan pentadbir gagal.');
      }
    } finally {
      setAuthenticating(false);
    }
  };

  const handleCreateAdminId = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setCreatedSuccess(null);
    setCreatingAdmin(true);
    try {
      const res = await callAdminCreateUser({
        userId: newAdminUserId,
        displayName: newAdminName,
        password: newAdminPassword,
        role: profile?.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'FAMILY_ADMIN',
        relation: 'Pentadbir Keluarga',
      });
      setCreatedSuccess(
        `ID Pentadbir "${res.userId}" berjaya dicipta! Anda kini boleh log masuk terus menggunakan ID Pengguna "${res.userId}" dan kata laluan tersebut.`
      );
      setNewAdminUserId('');
      setNewAdminName('');
      setNewAdminPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mencipta ID Pentadbir baharu.');
    } finally {
      setCreatingAdmin(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl p-6 sm:p-8 shadow-sm space-y-6">
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 mb-1">
              <ShieldCheck className="w-4 h-4" />
              <span>Pemulihan Akses Pentadbir · MyAset-Ku</span>
            </div>
            <h1 className="font-display text-xl font-bold text-slate-900">
              Pulihkan Sesi Pentadbir Keluarga
            </h1>
            <p className="text-xs text-slate-600 mt-1 leading-relaxed">
              Gunakan halaman ini jika pentadbir utama telah log keluar dan belum menetapkan ID Pengguna berkatalaluan.
            </p>
          </div>
          <Link
            to="/log-masuk"
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Log Masuk</span>
          </Link>
        </div>

        {error && (
          <div
            role="alert"
            className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 leading-relaxed"
          >
            {error}
          </div>
        )}

        {createdSuccess && (
          <div
            role="status"
            className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 leading-relaxed flex items-start gap-2"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <span>{createdSuccess}</span>
          </div>
        )}

        {loading ? (
          <div className="py-8 text-center text-xs text-slate-500">
            Menyemak status sesi pengguna...
          </div>
        ) : !firebaseUser ? (
          <div className="space-y-4">
            <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed">
              Klik butang di bawah untuk mengesahkan identiti e-mel pentadbir asal keluarga anda, kemudian anda boleh terus masuk ke Pengurusan Pengguna atau mencipta ID Pentadbir berkatalaluan.
            </div>
            <button
              type="button"
              onClick={handleRecoverSession}
              disabled={authenticating}
              className="w-full py-2.5 px-4 rounded-lg bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-semibold min-h-[44px]"
            >
              {authenticating ? 'Mengesahkan...' : 'Sahkan Akaun Pentadbir Asal'}
            </button>
          </div>
        ) : needsOnboarding || !profile ? (
          <div className="space-y-4">
            <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
              Akaun yang disahkan ({firebaseUser.email || firebaseUser.uid}) belum mempunyai profil keluarga.
            </div>
            <button
              type="button"
              onClick={() => navigate('/persediaan-keluarga')}
              className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold min-h-[44px]"
            >
              Teruskan ke Persediaan Keluarga
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1">
              <div className="font-semibold">
                Sesi berjaya dipulihkan: {profile.displayName} ({profile.userId})
              </div>
              <div className="text-emerald-800">
                Keluarga: {family?.name || profile.familyId} · Peranan: {profile.role}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => navigate('/pengguna')}
                  className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold min-h-[44px]"
                >
                  <Users className="w-4 h-4" />
                  <span>Buka Pengurusan Pengguna</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => navigate('/dashboard')}
                className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold min-h-[44px]"
              >
                <span>Masuk ke Dashboard</span>
              </button>
            </div>

            {isAdmin && (
              <form
                onSubmit={handleCreateAdminId}
                className="pt-5 border-t border-slate-200 space-y-3.5"
              >
                <div className="flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-emerald-700" />
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      Cipta ID Pentadbir untuk Log Masuk Terus
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      Supaya anda boleh log masuk terus di skrin Log Masuk Akaun menggunakan ID Pengguna dan kata laluan.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      ID Pengguna Baharu
                    </label>
                    <input
                      type="text"
                      required
                      minLength={3}
                      maxLength={32}
                      value={newAdminUserId}
                      onChange={(e) => setNewAdminUserId(e.target.value)}
                      placeholder="cth: admin_aman"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono min-h-[42px]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Nama Penuh
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      maxLength={80}
                      value={newAdminName}
                      onChange={(e) => setNewAdminName(e.target.value)}
                      placeholder="cth: Wan Aman"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm min-h-[42px]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kata Laluan (Min. 8 Aksara)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newAdminPassword}
                    onChange={(e) => setNewAdminPassword(e.target.value)}
                    placeholder="Sekurang-kurangnya 8 aksara"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm min-h-[42px]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={creatingAdmin}
                  className="inline-flex items-center justify-center gap-2 w-full py-2.5 px-4 rounded-lg bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold min-h-[44px]"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{creatingAdmin ? 'Mencipta ID...' : 'Cipta ID Pentadbir Baharu'}</span>
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
