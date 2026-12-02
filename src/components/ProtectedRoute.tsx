import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import type { UserRole } from '../types';

interface ProtectedRouteProps {
  children: React.ReactNode;
  allowedRoles?: UserRole[];
}

export function ProtectedRoute({ children, allowedRoles }: ProtectedRouteProps) {
  const { firebaseUser, profile, loading, needsOnboarding } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3">
          <div className="w-9 h-9 border-2 border-slate-200 border-t-emerald-600 rounded-full animate-spin" />
          <p className="text-sm font-medium text-slate-600">Mengesahkan sesi pengguna...</p>
        </div>
      </div>
    );
  }

  if (!firebaseUser) {
    return <Navigate to="/log-masuk" state={{ from: location }} replace />;
  }

  if (needsOnboarding || !profile) {
    return <Navigate to="/persediaan-keluarga" replace />;
  }

  if (allowedRoles && !allowedRoles.includes(profile.role)) {
    return (
      <div className="max-w-xl mx-auto mt-12 bg-white border border-slate-200 rounded-xl p-8 text-center">
        <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto mb-4">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-bold text-slate-900 mb-2">Akses Terhad</h2>
        <p className="text-sm text-slate-600">
          Peranan akaun anda tidak mempunyai kebenaran untuk mengakses modul ini. Sila hubungi Super Admin atau Pentadbir Keluarga.
        </p>
      </div>
    );
  }

  return <>{children}</>;
}
