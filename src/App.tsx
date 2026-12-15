/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Suspense, lazy } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Layout } from './components/Layout';
import { ProtectedRoute } from './components/ProtectedRoute';
import { AuthProvider } from './contexts/AuthContext';
import { AdminRecoveryPage } from './pages/AdminRecoveryPage';
import { FamilySetupPage } from './pages/FamilySetupPage';
import { LoginPage } from './pages/LoginPage';

const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const AssetsPage = lazy(() =>
  import('./pages/AssetsPage').then((m) => ({ default: m.AssetsPage }))
);
const AssetDetailPage = lazy(() =>
  import('./pages/AssetDetailPage').then((m) => ({ default: m.AssetDetailPage }))
);
const CategoriesPage = lazy(() =>
  import('./pages/CategoriesPage').then((m) => ({ default: m.CategoriesPage }))
);
const PurchasesPage = lazy(() =>
  import('./pages/PurchasesPage').then((m) => ({ default: m.PurchasesPage }))
);
const BillPaymentsPage = lazy(() =>
  import('./pages/BillPaymentsPage').then((m) => ({ default: m.BillPaymentsPage }))
);
const MaintenancePage = lazy(() =>
  import('./pages/MaintenancePage').then((m) => ({ default: m.MaintenancePage }))
);
const UsagePage = lazy(() =>
  import('./pages/UsagePage').then((m) => ({ default: m.UsagePage }))
);
const RemindersPage = lazy(() =>
  import('./pages/RemindersPage').then((m) => ({ default: m.RemindersPage }))
);
const ReportsPage = lazy(() =>
  import('./pages/ReportsPage').then((m) => ({ default: m.ReportsPage }))
);
const UsersPage = lazy(() =>
  import('./pages/UsersPage').then((m) => ({ default: m.UsersPage }))
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
const ReceiptCenterPage = lazy(() =>
  import('./pages/ReceiptCenterPage').then((m) => ({ default: m.ReceiptCenterPage }))
);
const ExpenseRecordsPage = lazy(() =>
  import('./pages/ExpenseRecordsPage').then((m) => ({ default: m.ExpenseRecordsPage }))
);

function PageLoadingFallback() {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
      Memuatkan modul...
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <HashRouter>
          <Suspense fallback={<PageLoadingFallback />}>
            <Routes>
              <Route path="/log-masuk" element={<LoginPage />} />
              <Route path="/pemulihan-pentadbir" element={<AdminRecoveryPage />} />
              <Route path="/persediaan-keluarga" element={<FamilySetupPage />} />

              <Route
                path="/"
                element={
                  <ProtectedRoute>
                    <Layout />
                  </ProtectedRoute>
                }
              >
                <Route index element={<Navigate to="/dashboard" replace />} />
                <Route path="dashboard" element={<DashboardPage />} />
                <Route
                  path="kategori"
                  element={
                    <ProtectedRoute allowedRoles={['SUPER_ADMIN', 'FAMILY_ADMIN']}>
                      <CategoriesPage />
                    </ProtectedRoute>
                  }
                />

                <Route path="resit-pintar" element={<ReceiptCenterPage />} />
                <Route path="rekod-perbelanjaan" element={<ExpenseRecordsPage />} />
                <Route path="aset" element={<AssetsPage />} />
                <Route path="aset/:assetId" element={<AssetDetailPage />} />
                <Route path="pembelian" element={<PurchasesPage />} />
                <Route path="pembayaran-bil" element={<BillPaymentsPage />} />
                <Route path="penyelenggaraan" element={<MaintenancePage />} />
                <Route path="penggunaan" element={<UsagePage />} />
                <Route path="peringatan" element={<RemindersPage />} />
                <Route path="laporan" element={<ReportsPage />} />

                <Route
                  path="pengguna"
                  element={
                    <ProtectedRoute allowedRoles={['SUPER_ADMIN', 'FAMILY_ADMIN']}>
                      <UsersPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="tetapan"
                  element={
                    <ProtectedRoute allowedRoles={['SUPER_ADMIN', 'FAMILY_ADMIN']}>
                      <SettingsPage />
                    </ProtectedRoute>
                  }
                />
              </Route>

              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Routes>
          </Suspense>
        </HashRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}
