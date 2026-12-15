import React, { useEffect, useMemo, useState } from 'react';
import { Edit3, KeyRound, Trash2, UserPlus, Users, X } from 'lucide-react';
import { SortableTh, toggleSort, type SortState } from '../components/SortableTh';
import { useAuth } from '../contexts/AuthContext';
import {
  callAdminCreateUser,
  callAdminResetPassword,
  deleteOrphanUserRecord,
  deleteUserProfileRecord,
  subscribeFamilyUsers,
  syncFamilyMemberUserIds,
  updateUserRoleOrDetails,
} from '../services/firestoreService';
import type { RecordStatus, UserProfile, UserRole } from '../types';
import { roleLabel, statusLabel } from '../utils/formatters';

type UserSortKey = 'userId' | 'displayName' | 'relation' | 'role' | 'status';

const DEFAULT_RELATIONS = ['Suami', 'Isteri', 'Anak', 'Bapa', 'Ibu', 'Penjaga', 'Ahli Keluarga', 'Lain-lain'];

export function UsersPage() {
  const { family, profile, refreshProfile } = useAuth();
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [sortState, setSortState] = useState<SortState<UserSortKey>>({
    key: 'displayName',
    dir: 'asc',
  });

  const [createOpen, setCreateOpen] = useState(false);
  const [userId, setUserId] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('12345678');
  const [role, setRole] = useState<UserRole>('FAMILY_MEMBER');
  const [relation, setRelation] = useState('Ahli Keluarga');
  const [relationOptions, setRelationOptions] = useState<string[]>(DEFAULT_RELATIONS);
  const [addingCustomRelation, setAddingCustomRelation] = useState(false);
  const [customRelationInput, setCustomRelationInput] = useState('');
  const [phone, setPhone] = useState('');

  const [resetTarget, setResetTarget] = useState<UserProfile | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const [editUserTarget, setEditUserTarget] = useState<UserProfile | null>(null);
  const [editUserId, setEditUserId] = useState('');
  const [syncHistoricalPayerRecords, setSyncHistoricalPayerRecords] = useState(true);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editRelation, setEditRelation] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('FAMILY_MEMBER');
  const [editStatus, setEditStatus] = useState<RecordStatus>('AKTIF');
  const [editPhone, setEditPhone] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<UserProfile | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const isSuperAdmin = profile?.role === 'SUPER_ADMIN';
  const isAdmin = profile?.role === 'SUPER_ADMIN' || profile?.role === 'FAMILY_ADMIN';

  useEffect(() => {
    if (!family || !profile) return;
    setLoading(true);
    const unsub = subscribeFamilyUsers(family.id, profile.uid, (list) => {
      setUsers(list);
      setLoading(false);
      if (isAdmin) {
        syncFamilyMemberUserIds(family, list).catch(() => {});
      }
    });
    return () => unsub();
  }, [family, profile, isAdmin]);

  const sortedUsers = useMemo(() => {
    const dir = sortState.dir === 'asc' ? 1 : -1;
    return [...users].sort((a, b) => {
      switch (sortState.key) {
        case 'userId':
          return a.userId.localeCompare(b.userId, 'ms') * dir;
        case 'relation':
          return (a.relation || '').localeCompare(b.relation || '', 'ms') * dir;
        case 'role':
          return roleLabel(a.role).localeCompare(roleLabel(b.role), 'ms') * dir;
        case 'status':
          return statusLabel(a.status).localeCompare(statusLabel(b.status), 'ms') * dir;
        case 'displayName':
        default:
          return a.displayName.localeCompare(b.displayName, 'ms') * dir;
      }
    });
  }, [users, sortState]);

  const handleSort = (key: UserSortKey) => {
    setSortState((prev) => toggleSort(prev, key, 'asc'));
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSubmitting(true);
    try {
      const cleanId = userId.trim().toLowerCase();
      await callAdminCreateUser({
        userId: cleanId,
        displayName,
        password,
        role,
        relation,
        phone,
      });
      setFeedback({
        type: 'success',
        message: `Akaun "${cleanId}" berjaya dicipta dan boleh terus log masuk menggunakan ID Pengguna serta kata laluan.`,
      });
      setCreateOpen(false);
      setUserId('');
      setDisplayName('');
      setPassword('');
      setPhone('');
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
      await callAdminResetPassword(resetTarget.uid, newPassword, resetTarget.userId);
      setFeedback({
        type: 'success',
        message: `Kata laluan untuk ${resetTarget.userId} berjaya dikemas kini.`,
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

  const handleOpenEdit = (u: UserProfile) => {
    setEditUserTarget(u);
    setEditUserId(u.userId);
    setSyncHistoricalPayerRecords(true);
    setEditDisplayName(u.displayName);
    setEditRelation(u.relation || 'Ahli Keluarga');
    setEditRole(u.role);
    setEditStatus(u.status);
    setEditPhone(u.phone || '');
  };

  const handleSaveEditUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !editUserTarget || !profile) return;
    setFeedback(null);
    setSubmitting(true);
    const nextUserId = editUserId.trim().toLowerCase();
    const userIdChanged = nextUserId !== editUserTarget.userId.trim().toLowerCase();
    try {
      const result = await updateUserRoleOrDetails(
        editUserTarget,
        {
          userId: nextUserId,
          displayName: editDisplayName,
          role: editRole,
          status: editStatus,
          relation: editRelation,
          phone: editPhone,
          syncHistoricalPayerRecords: userIdChanged && syncHistoricalPayerRecords,
        },
        profile
      );
      if (userIdChanged || editUserTarget.uid === profile.uid) {
        await refreshProfile();
      }
      setFeedback({
        type: 'success',
        message:
          userIdChanged && result.updatedRecordsCount > 0
            ? `Maklumat pengguna berjaya dikemas kini kepada "${nextUserId}" (${result.updatedRecordsCount} rekod pembelian & resit sedia ada turut diselaraskan).`
            : `Maklumat pengguna "${nextUserId}" berjaya dikemas kini.`,
      });
      setEditUserTarget(null);
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal mengemas kini maklumat pengguna.',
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

  const handleConfirmDeleteUser = async () => {
    if (
      !isAdmin ||
      !deleteTarget ||
      !profile ||
      deleteTarget.role === 'SUPER_ADMIN' ||
      deleteTarget.uid === profile.uid
    ) {
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      if (deleteTarget.uid.startsWith('usr_')) {
        await deleteOrphanUserRecord(deleteTarget, profile);
      } else {
        await deleteUserProfileRecord(deleteTarget, profile);
      }
      setFeedback({
        type: 'success',
        message: `Akaun pengguna "${deleteTarget.userId}" telah berjaya dipadam.`,
      });
      setDeleteTarget(null);
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal memadam akaun pengguna.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">Pengurusan Pengguna</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Urus akaun ahli keluarga, peranan capaian, status keaktifan dan kelayakan log masuk ID Pengguna.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setAddingCustomRelation(false);
            setCustomRelationInput('');
            setCreateOpen(true);
          }}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap min-h-[44px] self-start sm:self-auto"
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
          <button type="button" onClick={() => setFeedback(null)} aria-label="Tutup mesej">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* KPI Flashcards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <div className="bg-gradient-to-br from-indigo-600 to-blue-700 text-white rounded-2xl p-4 shadow-sm">
          <div className="text-xs font-semibold text-indigo-100">Jumlah Ahli Keluarga</div>
          <div className="font-mono text-2xl font-bold text-white mt-1 tabular-nums">
            {users.length}
          </div>
        </div>
        <div className="bg-gradient-to-br from-purple-600 to-indigo-800 text-white rounded-2xl p-4 shadow-sm">
          <div className="text-xs font-semibold text-purple-100">Pentadbir Keluarga</div>
          <div className="font-mono text-2xl font-bold text-white mt-1 tabular-nums">
            {users.filter((u) => u.role === 'SUPER_ADMIN' || u.role === 'FAMILY_ADMIN').length}
          </div>
        </div>
        <div className="bg-gradient-to-br from-emerald-600 to-teal-700 text-white rounded-2xl p-4 shadow-sm">
          <div className="text-xs font-semibold text-emerald-100">Ahli Aktif</div>
          <div className="font-mono text-2xl font-bold text-white mt-1 tabular-nums">
            {users.filter((u) => u.status === 'AKTIF').length}
          </div>
        </div>
      </div>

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
                  <SortableTh label="ID Pengguna" sortKey="userId" currentSort={sortState} onSort={handleSort} />
                  <SortableTh label="Nama Penuh" sortKey="displayName" currentSort={sortState} onSort={handleSort} />
                  <th className="py-3 px-4">Kata Laluan</th>
                  <SortableTh label="Hubungan" sortKey="relation" currentSort={sortState} onSort={handleSort} />
                  <SortableTh label="Peranan" sortKey="role" currentSort={sortState} onSort={handleSort} />
                  <SortableTh label="Status" sortKey="status" currentSort={sortState} onSort={handleSort} />
                  <th className="py-3 px-4 text-right">Tindakan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {sortedUsers.map((u) => {
                  const isLegacyOrphan = u.uid.startsWith('usr_');
                  return (
                    <tr key={u.uid} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono text-xs text-slate-800">
                        <div>{u.userId}</div>
                        {isLegacyOrphan && (
                          <div className="text-[11px] font-sans text-amber-700 font-medium mt-0.5">
                            Tiada kredensial log masuk · Perlu daftar semula
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-900">{u.displayName}</td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-700">
                        {u.tempPassword || '••••••••'}
                      </td>
                      <td className="py-3 px-4 text-slate-600 text-xs">{u.relation || '-'}</td>
                      <td className="py-3 px-4 text-xs text-slate-700">{roleLabel(u.role)}</td>
                      <td className="py-3 px-4 text-xs font-medium">
                        <span className={u.status === 'AKTIF' ? 'text-emerald-700' : 'text-red-600'}>
                          {statusLabel(u.status)}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                        {isLegacyOrphan ? (
                          isAdmin && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(u)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-red-200 text-xs font-medium text-red-700 hover:bg-red-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Padam</span>
                            </button>
                          )
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(u)}
                              className="inline-flex items-center justify-center px-2.5 py-1.5 rounded-md border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
                              aria-label={`Sunting ${u.displayName}`}
                              title="Sunting"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setResetTarget(u)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                              <span>Reset Password</span>
                            </button>
                            {isAdmin && u.uid !== profile?.uid && u.role !== 'SUPER_ADMIN' && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(u)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-red-200 text-xs font-medium text-red-700 hover:bg-red-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Padam</span>
                              </button>
                            )}
                            {u.uid !== profile?.uid && (isSuperAdmin || u.role !== 'SUPER_ADMIN') && (
                              <button
                                type="button"
                                onClick={() => handleToggleStatus(u)}
                                className="px-2.5 py-1.5 rounded-md border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
                              >
                                {u.status === 'AKTIF' ? 'Nyahaktif' : 'Aktifkan'}
                              </button>
                            )}
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Kad Mudah Alih */}
          <div className="md:hidden space-y-3">
            {sortedUsers.map((u) => {
              const isLegacyOrphan = u.uid.startsWith('usr_');
              return (
                <div key={u.uid} className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-slate-900 truncate">{u.displayName}</div>
                      <div className="text-xs text-slate-500 mt-0.5 font-mono break-words">
                        {u.userId} · {roleLabel(u.role)}
                      </div>
                      {u.relation && (
                        <div className="text-xs text-slate-600 mt-0.5">
                          Hubungan: {u.relation}
                        </div>
                      )}
                      {isLegacyOrphan && (
                        <div className="text-[11px] text-amber-700 font-medium mt-1">
                          Tiada kredensial log masuk · Perlu daftar semula
                        </div>
                      )}
                    </div>
                    <span
                      className={`text-xs font-semibold shrink-0 ${
                        u.status === 'AKTIF' ? 'text-emerald-700' : 'text-red-600'
                      }`}
                    >
                      {statusLabel(u.status)}
                    </span>
                  </div>
                  <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-2 gap-2">
                    {isLegacyOrphan ? (
                      isAdmin && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(u)}
                          className="col-span-2 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-red-200 text-xs font-medium text-red-700 min-h-[44px]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Padam</span>
                        </button>
                      )
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(u)}
                          className="inline-flex items-center justify-center py-2 px-3 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 min-h-[44px]"
                          aria-label={`Sunting ${u.displayName}`}
                          title="Sunting"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setResetTarget(u)}
                          className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 min-h-[44px]"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>Reset Password</span>
                        </button>
                        {u.uid !== profile?.uid && (isSuperAdmin || u.role !== 'SUPER_ADMIN') && (
                          <button
                            type="button"
                            onClick={() => handleToggleStatus(u)}
                            className="inline-flex items-center justify-center py-2 px-3 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 min-h-[44px]"
                          >
                            {u.status === 'AKTIF' ? 'Nyahaktif' : 'Aktifkan'}
                          </button>
                        )}
                        {isAdmin && u.uid !== profile?.uid && u.role !== 'SUPER_ADMIN' && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(u)}
                            className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-red-200 text-xs font-medium text-red-700 hover:bg-red-50 min-h-[44px]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Padam</span>
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Modal Daftar Ahli */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-5 sm:p-6 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="font-display text-base font-bold text-slate-900">
                Daftar Ahli Keluarga Baharu
              </h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
                aria-label="Tutup modal"
              >
                <X className="w-5 h-5" />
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
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono min-h-[44px]"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Penuh</label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                  required
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Peranan</label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as UserRole)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white min-h-[44px]"
                  >
                    <option value="FAMILY_MEMBER">Ahli Keluarga</option>
                    <option value="FAMILY_ADMIN">Pentadbir Keluarga</option>
                    {isSuperAdmin && <option value="SUPER_ADMIN">Super Admin</option>}
                  </select>
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-slate-700">Hubungan</label>
                    {!addingCustomRelation && (
                      <button
                        type="button"
                        onClick={() => {
                          setAddingCustomRelation(true);
                          setCustomRelationInput('');
                        }}
                        className="text-xs font-semibold text-emerald-700 hover:underline"
                      >
                        + Tambah
                      </button>
                    )}
                  </div>
                  <select
                    value={relation}
                    onChange={(e) => setRelation(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white min-h-[44px]"
                  >
                    {relationOptions.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </div>
              </div>
              {addingCustomRelation && (
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                  <label className="block text-[11px] font-semibold text-slate-700">
                    Masukkan Hubungan Baharu
                  </label>
                  <input
                    type="text"
                    value={customRelationInput}
                    onChange={(e) => setCustomRelationInput(e.target.value)}
                    placeholder="cth: Datuk / Nenek / Menantu"
                    maxLength={40}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white min-h-[44px]"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setAddingCustomRelation(false);
                        setCustomRelationInput('');
                      }}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 min-h-[40px]"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const trimmed = customRelationInput.trim();
                        if (trimmed) {
                          if (!relationOptions.includes(trimmed)) {
                            setRelationOptions([...relationOptions, trimmed]);
                          }
                          setRelation(trimmed);
                          setAddingCustomRelation(false);
                          setCustomRelationInput('');
                        }
                      }}
                      className="px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold min-h-[40px]"
                    >
                      Tambah Hubungan
                    </button>
                  </div>
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">No. Telefon (Pilihan)</label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm min-h-[44px]"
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
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                  minLength={8}
                  required
                />
              </div>
              <div className="pt-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 min-h-[44px]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold min-h-[44px]"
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
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-5 sm:p-6 max-h-[92vh] overflow-y-auto">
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
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 min-h-[44px]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-lg bg-[#0F172A] text-white text-xs font-semibold min-h-[44px]"
                >
                  {submitting ? 'Menyimpan...' : 'Simpan Kata Laluan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Modal Sunting Pengguna */}
      {editUserTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-5 sm:p-6 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="font-display text-base font-bold text-slate-900 truncate pr-2">
                Sunting Pengguna: {editUserTarget.userId}
              </h3>
              <button
                type="button"
                onClick={() => setEditUserTarget(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 shrink-0"
                aria-label="Tutup modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveEditUser} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  ID Pengguna
                </label>
                <input
                  type="text"
                  value={editUserId}
                  onChange={(e) => setEditUserId(e.target.value)}
                  placeholder="cth: siti_ibu"
                  minLength={3}
                  maxLength={32}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono min-h-[44px]"
                  required
                />
                <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                  Digunakan sebagai pilihan &quot;Dibayar Oleh&quot; pada Semakan Sebelum Simpan, Rekod Pembelian dan katalog statistik. Huruf, nombor, _, ., - sahaja (3–32 aksara).
                </p>
                {editUserId.trim().toLowerCase() !== editUserTarget.userId.trim().toLowerCase() && (
                  <div className="mt-2 p-2.5 rounded-lg bg-amber-50 border border-amber-200 space-y-2">
                    <label className="flex items-start gap-2 text-xs text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={syncHistoricalPayerRecords}
                        onChange={(e) => setSyncHistoricalPayerRecords(e.target.checked)}
                        className="mt-0.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 w-4 h-4 shrink-0"
                      />
                      <span>
                        Kemas kini rekod pembelian &amp; resit sedia ada daripada{' '}
                        <span className="font-mono font-semibold">{editUserTarget.userId}</span> kepada{' '}
                        <span className="font-mono font-semibold">{editUserId.trim().toLowerCase() || '...'}</span>
                      </span>
                    </label>
                    <p className="text-[11px] text-amber-800 leading-relaxed">
                      Nota: E-mel log masuk Firebase Auth bagi akaun sedia ada kekal menggunakan ID pendaftaran asal.
                    </p>
                  </div>
                )}
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Penuh</label>
                <input
                  type="text"
                  value={editDisplayName}
                  onChange={(e) => setEditDisplayName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                  required
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Peranan</label>
                  <select
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value as UserRole)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white min-h-[44px]"
                  >
                    <option value="FAMILY_MEMBER">Ahli Keluarga</option>
                    <option value="FAMILY_ADMIN">Pentadbir Keluarga</option>
                    {isSuperAdmin && <option value="SUPER_ADMIN">Super Admin</option>}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Hubungan</label>
                  <select
                    value={editRelation}
                    onChange={(e) => setEditRelation(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white min-h-[44px]"
                  >
                    {relationOptions.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as RecordStatus)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white min-h-[44px]"
                  >
                    <option value="AKTIF">Aktif</option>
                    <option value="TIDAK_AKTIF">Tidak Aktif</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">No. Telefon</label>
                  <input
                    type="text"
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                  />
                </div>
              </div>
              <div className="pt-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditUserTarget(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 min-h-[44px]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold min-h-[44px]"
                >
                  {submitting ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Modal Pengesahan Padam Pengguna */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-5 sm:p-6 max-h-[92vh] overflow-y-auto">
            <h3 className="font-display text-base font-bold text-slate-900">
              Sahkan Pemadaman Pengguna
            </h3>
            <p className="text-xs text-slate-600 mt-2 leading-relaxed">
              Adakah anda pasti ingin memadam akaun{' '}
              <strong className="text-slate-900">{deleteTarget.displayName}</strong>{' '}
              (<span className="font-mono">{deleteTarget.userId}</span>)? Tindakan ini akan membatalkan akses pengguna tersebut kepada rekod keluarga.
            </p>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px]"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleConfirmDeleteUser}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold min-h-[44px]"
              >
                {submitting ? 'Memadam...' : 'Ya, Padam'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
