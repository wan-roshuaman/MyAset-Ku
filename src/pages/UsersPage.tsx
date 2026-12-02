import React, { useEffect, useState } from 'react';
import { KeyRound, UserPlus, Users, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  callAdminCreateUser,
  callAdminResetPassword,
  callAdminUpdateUserStatus,
  subscribeFamilyUsers,
  updateUserRoleOrDetails,
} from '../services/firestoreService';
import type { RecordStatus, UserProfile, UserRole } from '../types';
import { roleLabel, statusLabel } from '../utils/formatters';

export function UsersPage() {
  const { family, profile } = useAuth();
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [userId, setUserId] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('FAMILY_MEMBER');
  const [relation, setRelation] = useState('Ahli Keluarga');
  const [phone, setPhone] = useState('');

  const [resetTarget, setResetTarget] = useState<UserProfile | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const isSuperAdmin = profile?.role === 'SUPER_ADMIN';

  useEffect(() => {
    if (!family || !profile) return;
    setLoading(true);
    const unsub = subscribeFamilyUsers(family.id, profile.uid, (list) => {
      setUsers(list);
      setLoading(false);
    });
    return () => unsub();
  }, [family, profile]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSubmitting(true);
    try {
      await callAdminCreateUser({
        userId,
        displayName,
        password,
        role,
        relation,
        phone,
      });
      setFeedback({ type: 'success', message: `Akaun "${userId}" berjaya dicipta.` });
      setCreateOpen(false);
      setUserId('');
      setDisplayName('');
      setPassword('');
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal mencipta akaun pengguna.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setFeedback(null);
    setSubmitting(true);
    try {
      await callAdminResetPassword(resetTarget.uid, newPassword);
      setFeedback({
        type: 'success',
        message: `Kata laluan untuk ${resetTarget.userId} berjaya ditetapkan semula.`,
      });
      setResetTarget(null);
      setNewPassword('');
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal menetapkan semula kata laluan.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (target: UserProfile) => {
    if (!profile || target.uid === profile.uid) return;
    const nextStatus: RecordStatus = target.status === 'AKTIF' ? 'TIDAK_AKTIF' : 'AKTIF';
    setFeedback(null);
    try {
      await callAdminUpdateUserStatus(target.uid, nextStatus).catch(async () => {
        // Sandaran Firestore terus apabila Cloud Functions belum diaktifkan pada pelan permulaan
        await updateUserRoleOrDetails(
          target,
          {
            displayName: target.displayName,
            role: target.role,
            status: nextStatus,
            relation: target.relation,
            phone: target.phone,
          },
          profile
        );
      });
      setFeedback({
        type: 'success',
        message: `Status ${target.displayName} ditukar kepada ${statusLabel(nextStatus)}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal menukar status pengguna.',
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">Pengurusan Pengguna</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Urus akaun ahli keluarga, peranan capaian, status keaktifan dan tetapan semula kata laluan.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap min-h-[40px] self-start sm:self-auto"
        >
          <UserPlus className="w-4 h-4" />
          <span>Daftar Ahli Keluarga</span>
        </button>
      </div>

      {feedback && (
        <div
          role="status"
          className={`p-3.5 rounded-lg border text-xs font-medium flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <span>{feedback.message}</span>
          <button type="button" onClick={() => setFeedback(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
          Memuatkan senarai ahli keluarga...
        </div>
      ) : users.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <Users className="w-8 h-8 text-slate-400 mx-auto mb-2" />
          <p className="text-sm text-slate-600">Tiada rekod ahli keluarga ditemui.</p>
        </div>
      ) : (
        <>
          {/* Jadual Desktop */}
          <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">ID Pengguna</th>
                  <th className="py-3 px-4">Nama Penuh</th>
                  <th className="py-3 px-4">Hubungan</th>
                  <th className="py-3 px-4">Peranan</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Tindakan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {users.map((u) => (
                  <tr key={u.uid} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono text-xs text-slate-800">{u.userId}</td>
                    <td className="py-3 px-4 font-medium text-slate-900">{u.displayName}</td>
                    <td className="py-3 px-4 text-slate-600 text-xs">{u.relation || '-'}</td>
                    <td className="py-3 px-4 text-xs text-slate-700">{roleLabel(u.role)}</td>
                    <td className="py-3 px-4 text-xs font-medium">
                      <span className={u.status === 'AKTIF' ? 'text-emerald-700' : 'text-red-600'}>
                        {statusLabel(u.status)}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => setResetTarget(u)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>Kata Laluan</span>
                      </button>
                      {u.uid !== profile?.uid && (isSuperAdmin || u.role !== 'SUPER_ADMIN') && (
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(u)}
                          className="px-2.5 py-1.5 rounded-md border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          {u.status === 'AKTIF' ? 'Nyahaktif' : 'Aktifkan'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Kad Mudah Alih */}
          <div className="md:hidden space-y-3">
            {users.map((u) => (
              <div key={u.uid} className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-sm text-slate-900">{u.displayName}</div>
                    <div className="text-xs text-slate-500 mt-0.5 font-mono">
                      {u.userId} · {roleLabel(u.role)}
                    </div>
                  </div>
                  <span
                    className={`text-xs font-semibold ${
                      u.status === 'AKTIF' ? 'text-emerald-700' : 'text-red-600'
                    }`}
                  >
                    {statusLabel(u.status)}
                  </span>
                </div>
                <div className="mt-3 pt-3 border-t border-slate-100 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setResetTarget(u)}
                    className="flex-1 py-2 px-3 rounded-lg border border-slate-200 text-xs font-medium text-slate-700"
                  >
                    Tetap Semula Kata Laluan
                  </button>
                  {u.uid !== profile?.uid && (
                    <button
                      type="button"
                      onClick={() => handleToggleStatus(u)}
                      className="py-2 px-3 rounded-lg border border-slate-200 text-xs font-medium text-slate-700"
                    >
                      {u.status === 'AKTIF' ? 'Nyahaktif' : 'Aktifkan'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Modal Daftar Ahli */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="font-display text-base font-bold text-slate-900">
                Daftar Ahli Keluarga Baharu
              </h3>
              <button type="button" onClick={() => setCreateOpen(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleCreateUser} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">ID Pengguna</label>
                <input
                  type="text"
                  value={userId}
                  onChange={(e) => setUserId(e.target.value)}
                  placeholder="cth: siti_ibu"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Penuh</label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Peranan</label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as UserRole)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                  >
                    <option value="FAMILY_MEMBER">Ahli Keluarga</option>
                    <option value="FAMILY_ADMIN">Pentadbir Keluarga</option>
                    {isSuperAdmin && <option value="SUPER_ADMIN">Super Admin</option>}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Hubungan</label>
                  <input
                    type="text"
                    value={relation}
                    onChange={(e) => setRelation(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">No. Telefon (Pilihan)</label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Kata Laluan Awal (Min. 8 Aksara)
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  minLength={8}
                  required
                />
              </div>
              <div className="pt-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                >
                  {submitting ? 'Mendaftar...' : 'Cipta Akaun'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Tetap Semula Kata Laluan */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6">
            <h3 className="font-display text-base font-bold text-slate-900">
              Tetapkan Semula Kata Laluan
            </h3>
            <p className="text-xs text-slate-600 mt-1">
              Pengguna: <span className="font-mono font-semibold">{resetTarget.userId}</span>
            </p>
            <form onSubmit={handleResetPassword} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Kata Laluan Baharu (Min. 8 Aksara)
                </label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  minLength={8}
                  required
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-lg bg-[#0F172A] text-white text-xs font-semibold"
                >
                  {submitting ? 'Menyimpan...' : 'Simpan Kata Laluan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
