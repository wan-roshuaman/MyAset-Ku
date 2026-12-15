import React, { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Bell,
  CreditCard,
  FileText,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Receipt,
  Settings,
  ShoppingBag,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { roleLabel } from '../utils/formatters';

interface NavItem {
  to: string;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
}

interface NavSection {
  title?: string;
  items: NavItem[];
}

const NAV_SECTIONS: NavSection[] = [
  {
    items: [
      { to: '/dashboard', label: 'Dashboard', shortLabel: 'Dashboard', icon: LayoutDashboard },
      { to: '/rekod-perbelanjaan', label: 'Rekod Perbelanjaan', shortLabel: 'Perbelanjaan', icon: Receipt },
      { to: '/peringatan', label: 'Peringatan', shortLabel: 'Peringatan', icon: Bell },
      { to: '/laporan', label: 'Laporan dan Analisis', shortLabel: 'Laporan', icon: BarChart3 },
    ],
  },
  {
    title: 'PENGISIAN',
    items: [
      { to: '/resit-pintar', label: 'Resit Pintar Anda', shortLabel: 'Resit Pintar', icon: FileText },
      { to: '/aset', label: 'Pengurusan Aset', shortLabel: 'Aset', icon: Package },
      { to: '/pembelian', label: 'Rekod Pembelian', shortLabel: 'Pembelian', icon: ShoppingBag },
      { to: '/pembayaran-bil', label: 'Pembayaran Bil dan Ansuran', shortLabel: 'Bil & Ansuran', icon: CreditCard },
      { to: '/penyelenggaraan', label: 'Servis dan Penyelenggaraan', shortLabel: 'Servis', icon: Wrench },
      { to: '/penggunaan', label: 'Rekod Penggunaan', shortLabel: 'Penggunaan', icon: Activity },
    ],
  },
  {
    title: 'ADMIN',
    items: [
      { to: '/kategori', label: 'Kategori dan Subkategori', shortLabel: 'Kategori', icon: FolderKanban, adminOnly: true },
      { to: '/pengguna', label: 'Pengurusan Pengguna', shortLabel: 'Pengguna', icon: Users, adminOnly: true },
      { to: '/tetapan', label: 'Admin dan Tetapan Sistem', shortLabel: 'Tetapan', icon: Settings, adminOnly: true },
    ],
  },
];

export function Layout() {
  const { profile, family, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isAdmin = profile?.role === 'SUPER_ADMIN' || profile?.role === 'FAMILY_ADMIN';
  const allItems = NAV_SECTIONS.flatMap((s) => s.items);
  const visibleItems = allItems.filter((item) => !item.adminOnly || isAdmin);
  const mobilePrimaryItems = visibleItems.slice(0, 4);

  const currentNav = allItems.find((item) => location.pathname.startsWith(item.to));
  const pageTitle = currentNav?.label || 'Dashboard';

  const handleLogout = async () => {
    await logout();
    navigate('/log-masuk', { replace: true });
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row overflow-x-hidden">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-[#0F172A] text-slate-200 border-r border-slate-800 z-30 no-print">
        <div className="px-6 py-5 border-b border-slate-800/80">
          <div className="font-display text-xl font-bold tracking-tight text-white">
            MyAset-Ku
          </div>
          <p className="text-xs text-slate-400 mt-0.5 truncate">
            {family?.name || 'Pengurusan Aset Keluarga'}
          </p>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-4" aria-label="Navigasi Utama">
          {NAV_SECTIONS.map((sec, idx) => {
            const filteredItems = sec.items.filter((item) => !item.adminOnly || isAdmin);
            if (filteredItems.length === 0) return null;
            return (
              <div key={idx} className="space-y-1">
                {sec.title && (
                  <div className="px-3 pt-2 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    {sec.title}
                  </div>
                )}
                {filteredItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      className={({ isActive }) =>
                        `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                          isActive
                            ? 'bg-emerald-600 text-white'
                            : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                        }`
                      }
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </NavLink>
                  );
                })}
              </div>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800/80">
          <div className="px-2 py-2 mb-2">
            <div className="text-sm font-semibold text-white truncate">
              {profile?.displayName}
            </div>
            <div className="text-xs text-slate-400 truncate">
              {profile?.userId} · {roleLabel(profile?.role || '')}
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-sm font-medium text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>Log Keluar</span>
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 lg:pl-64 flex flex-col min-h-screen min-w-0">
        {/* Top Header */}
        <header className="sticky top-0 z-20 bg-white border-b border-slate-200 px-4 lg:px-8 min-h-[3.5rem] py-2 lg:h-16 lg:py-0 flex items-center justify-between gap-3 no-print">
          <div className="flex flex-col min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-display text-xs lg:text-sm font-semibold text-slate-500 whitespace-nowrap">
                MyAset-Ku /
              </span>
              <h1 className="font-display text-sm lg:text-lg font-semibold text-slate-900 truncate">
                {pageTitle}
              </h1>
            </div>
            {profile?.userId && (
              <div className="text-[11px] font-mono font-semibold text-emerald-700 tracking-wide mt-0.5">
                ID Pengguna: {profile.userId.toUpperCase()}
              </div>
            )}
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <div className="hidden sm:flex items-center gap-2 text-xs text-slate-600">
              <span className="font-medium text-slate-900">{profile?.displayName}</span>
              <span aria-hidden="true">·</span>
              <span>{roleLabel(profile?.role || '')}</span>
              {family?.code && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-slate-500">{family.code}</span>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Log Keluar</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
              aria-label="Buka menu navigasi"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* Viewport Content */}
        <main className="flex-1 min-w-0 px-4 py-5 lg:px-8 lg:py-7 pb-24 lg:pb-10 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Navigasi Pantas Mudah Alih"
        className="lg:hidden fixed bottom-0 inset-x-0 z-20 bg-white border-t border-slate-200 px-2 py-1.5 grid grid-cols-5 gap-1 no-print"
      >
        {mobilePrimaryItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center py-1.5 rounded-lg text-[11px] font-medium min-h-[44px] transition-colors ${
                  isActive ? 'text-emerald-700 bg-emerald-50/70' : 'text-slate-600'
                }`
              }
            >
              <Icon className="w-4 h-4 mb-0.5" />
              <span className="truncate max-w-full px-1">{item.shortLabel}</span>
            </NavLink>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="flex flex-col items-center justify-center py-1.5 rounded-lg text-[11px] font-medium text-slate-600 min-h-[44px]"
        >
          <Menu className="w-4 h-4 mb-0.5" />
          <span>Menu</span>
        </button>
      </nav>

      {/* Mobile Full Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-40 flex no-print">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative ml-auto w-80 max-w-[85vw] bg-[#0F172A] text-slate-100 h-full flex flex-col z-50">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <div>
                <div className="font-display font-bold text-lg text-white">MyAset-Ku</div>
                <div className="text-xs text-slate-400">{family?.name}</div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="w-10 h-10 flex items-center justify-center rounded-lg text-slate-300 hover:bg-slate-800"
                aria-label="Tutup menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto p-3 space-y-4">
              {NAV_SECTIONS.map((sec, idx) => {
                const filteredItems = sec.items.filter((item) => !item.adminOnly || isAdmin);
                if (filteredItems.length === 0) return null;
                return (
                  <div key={idx} className="space-y-1">
                    {sec.title && (
                      <div className="px-3 pt-2 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        {sec.title}
                      </div>
                    )}
                    {filteredItems.map((item) => {
                      const Icon = item.icon;
                      return (
                        <NavLink
                          key={item.to}
                          to={item.to}
                          onClick={() => setMobileMenuOpen(false)}
                          className={({ isActive }) =>
                            `flex items-center gap-3 px-3.5 py-3 rounded-lg text-sm font-medium min-h-[44px] ${
                              isActive
                                ? 'bg-emerald-600 text-white'
                                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                            }`
                          }
                        >
                          <Icon className="w-4 h-4 shrink-0" />
                          <span>{item.label}</span>
                        </NavLink>
                      );
                    })}
                  </div>
                );
              })}
            </nav>

            <div className="p-4 border-t border-slate-800">
              <div className="text-sm font-medium text-white">{profile?.displayName}</div>
              <div className="text-xs text-slate-400 mb-3">
                {profile?.userId} · {roleLabel(profile?.role || '')}
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-slate-800 text-white text-sm font-medium min-h-[44px]"
              >
                <LogOut className="w-4 h-4" />
                <span>Log Keluar</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
