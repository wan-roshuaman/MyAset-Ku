/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Layout } from './components/Layout';
import { ProtectedRoute } from './components/ProtectedRoute';
import { AuthProvider } from './contexts/AuthContext';
import { CategoriesPage } from './pages/CategoriesPage';
import { DashboardPage } from './pages/DashboardPage';
import { FamilySetupPage } from './pages/FamilySetupPage';
import { LoginPage } from './pages/LoginPage';
import { ModulePlaceholderPage } from './pages/ModulePlaceholderPage';
import { SettingsPage } from './pages/SettingsPage';
import { UsersPage } from './pages/UsersPage';

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <HashRouter>
          <Routes>
            <Route path="/log-masuk" element={<LoginPage />} />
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
              <Route path="kategori" element={<CategoriesPage />} />

              <Route
                path="aset"
                element={
                  <ModulePlaceholderPage
                    title="Pengurusan Aset"
                    phase="Fasa 2"
                    description="Modul pendaftaran aset keluarga lengkap dengan muat naik gambar berbilang, nombor siri, maklumat waranti, carian, penapisan kategori dan pengarkiban selamat."
                  />
                }
              />
              <Route
                path="pembelian"
                element={
                  <ModulePlaceholderPage
                    title="Rekod Pembelian"
                    phase="Fasa 3"
                    description="Modul rekod transaksi pembelian dalam RM, muat naik resit gambar atau PDF ke Firebase Storage, dan pengiraan perbelanjaan bulanan serta tahunan."
                  />
                }
              />
              <Route
                path="penyelenggaraan"
                element={
                  <ModulePlaceholderPage
                    title="Servis dan Penyelenggaraan"
                    phase="Fasa 3"
                    description="Modul rekod servis peralatan elektrik, kereta dan motosikal, penggantian alat ganti, bacaan odometer dan pengiraan servis seterusnya."
                  />
                }
              />
              <Route
                path="penggunaan"
                element={
                  <ModulePlaceholderPage
                    title="Rekod Penggunaan"
                    phase="Fasa 3"
                    description="Modul pemantauan penggunaan aset termasuk kitaran pertukaran tong gas LPG, bacaan odometer kenderaan dan unit boleh dikonfigurasi."
                  />
                }
              />
              <Route
                path="peringatan"
                element={
                  <ModulePlaceholderPage
                    title="Peringatan"
                    phase="Fasa 4"
                    description="Sistem peringatan servis akan datang, tamat tempoh waranti dan jadual penggantian dengan pengelompokan tertunggak, hari ini dan akan datang."
                  />
                }
              />
              <Route
                path="laporan"
                element={
                  <ModulePlaceholderPage
                    title="Laporan dan Analisis"
                    phase="Fasa 4"
                    description="Penjanaan laporan inventori, pembelian, servis kenderaan, penggunaan LPG, paparan cetak dan eksport fail Excel (.xlsx)."
                  />
                }
              />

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
        </HashRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}
