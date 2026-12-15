import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Activity,
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Calendar,
  CreditCard,
  Edit3,
  MapPin,
  Package,
  ShieldCheck,
  ShoppingBag,
  User,
  Wrench,
  X,
} from 'lucide-react';
import { AssetFormModal } from '../components/AssetFormModal';
import { useAuth } from '../contexts/AuthContext';
import {
  archiveOrRestoreAsset,
  subscribeAssetHistory,
  subscribeSingleAsset,
  type AttachmentRecord,
} from '../services/assetService';
import { subscribeCategories } from '../services/firestoreService';
import type {
  Asset,
  Category,
  MaintenanceRecord,
  PaymentRecord,
  Purchase,
  UsageLog,
} from '../types';
import { formatDateMY, formatRM, formatTimestampMY, toISODate } from '../utils/formatters';

type HistoryTab = 'SEMUA' | 'PEMBELIAN' | 'PENYELENGGARAAN' | 'PEMBAYARAN' | 'PENGGUNAAN';

export function AssetDetailPage() {
  const { assetId } = useParams<{ assetId: string }>();
  const { family, profile } = useAuth();

  const [asset, setAsset] = useState<Asset | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [maintenance, setMaintenance] = useState<MaintenanceRecord[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [usageLogs, setUsageLogs] = useState<UsageLog[]>([]);
  const [attachments, setAttachments] = useState<AttachmentRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<HistoryTab>('SEMUA');
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'warning'; message: string } | null>(null);

  const isAdmin = profile?.role === 'SUPER_ADMIN' || profile?.role === 'FAMILY_ADMIN';

  useEffect(() => {
    if (!assetId || !family || !profile) return;
    setLoading(true);
    const unsubAsset = subscribeSingleAsset(assetId, (item) => {
      setAsset(item);
      setLoading(false);
    });
    const unsubCats = subscribeCategories(family.id, profile.uid, setCategories);
    const unsubHist = subscribeAssetHistory(family.id, profile.uid, assetId, {
      onPurchases: setPurchases,
      onMaintenance: setMaintenance,
      onUsageLogs: setUsageLogs,
      onAttachments: setAttachments,
      onPayments: setPayments,
    });

    return () => {
      unsubAsset();
      unsubCats();
      unsubHist();
    };
  }, [assetId, family, profile]);

  const timelineItems = useMemo(() => {
    const items: Array<{
      id: string;
      type: 'PEMBELIAN' | 'PENYELENGGARAAN' | 'PEMBAYARAN' | 'PENGGUNAAN';
      date: string;
      title: string;
      subtitle: string;
      amount?: number;
      statusBadge?: string;
      statusBadgeCls?: string;
    }> = [];

    purchases.forEach((p) => {
      items.push({
        id: `p-${p.id}`,
        type: 'PEMBELIAN',
        date: p.purchaseDate,
        title: `Pembelian: ${p.itemName}`,
        subtitle: `${p.purchaseCode} · Kuantiti ${p.quantity}${p.supplier ? ` · ${p.supplier}` : ''}`,
        amount: p.totalPrice,
      });
    });

    maintenance.forEach((m) => {
      items.push({
        id: `m-${m.id}`,
        type: 'PENYELENGGARAAN',
        date: m.maintenanceDate,
        title: `Servis: ${m.maintenanceType}`,
        subtitle: `${m.maintenanceCode}${m.serviceProvider ? ` · ${m.serviceProvider}` : ''}${m.partsReplaced ? ` · Alat ganti: ${m.partsReplaced}` : ''}`,
        amount: m.cost,
      });
    });

    payments.forEach((pay) => {
      const badgeCls =
        pay.status === 'Sudah Bayar'
          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
          : pay.status === 'Lewat Bayar'
            ? 'bg-red-50 text-red-700 border-red-200'
            : pay.status === 'Separa Bayar'
              ? 'bg-amber-50 text-amber-700 border-amber-200'
              : 'bg-slate-100 text-slate-700 border-slate-200';
      const displayAmount =
        pay.status === 'Sudah Bayar'
          ? (pay.paidAmount ?? pay.amount)
          : pay.status === 'Separa Bayar' && pay.paidAmount !== undefined
            ? pay.paidAmount
            : pay.amount;

      items.push({
        id: `pay-${pay.id}`,
        type: 'PEMBAYARAN',
        date: pay.paymentDate || pay.dueDate || pay.billDate || '',
        title: `Bil / Ansuran: ${pay.paymentName}`,
        subtitle: `${pay.paymentId} · ${pay.category} (${pay.subcategory})${pay.provider ? ` · ${pay.provider}` : ''}${pay.billingMonth ? ` · Bil ${pay.billingMonth}` : ''}${pay.status === 'Separa Bayar' ? ` · Daripada ${formatRM(pay.amount)}` : ''}`,
        amount: displayAmount,
        statusBadge: pay.status,
        statusBadgeCls: badgeCls,
      });
    });

    usageLogs.forEach((u) => {
      items.push({
        id: `u-${u.id}`,
        type: 'PENGGUNAAN',
        date: u.usageDate,
        title: `Penggunaan (${u.usageType}): ${u.quantity} ${u.unit}`,
        subtitle: u.notes || 'Rekod catatan penggunaan aset',
        amount: u.cost,
      });
    });

    return items
      .filter((item) => activeTab === 'SEMUA' || item.type === activeTab)
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }, [purchases, maintenance, payments, usageLogs, activeTab]);

  if (!family || !profile) return null;

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
        Memuatkan maklumat terperinci aset...
      </div>
    );
  }

  if (!asset) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-lg mx-auto">
        <Package className="w-8 h-8 text-slate-400 mx-auto mb-2" />
        <h2 className="font-display text-lg font-bold text-slate-900">Aset Tidak Dijumpai</h2>
        <p className="text-xs text-slate-600 mt-1">
          Rekod aset yang diminta tiada dalam pangkalan data keluarga anda.
        </p>
        <Link
          to="/aset"
          className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F172A] text-white text-xs font-semibold"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Kembali ke Senarai Aset</span>
        </Link>
      </div>
    );
  }

  const canMemberEdit =
    isAdmin || (asset.status !== 'Diarkibkan' && asset.status !== 'Dilupuskan');
  const photos = asset.photoUrls || [];

  const handleQuickArchiveToggle = async () => {
    if (!isAdmin) return;
    const nextStatus = asset.status === 'Diarkibkan' ? 'Aktif' : 'Diarkibkan';
    try {
      await archiveOrRestoreAsset(asset, family, profile, nextStatus);
      setFeedback({
        type: 'success',
        message: `Status aset ditukar kepada ${nextStatus}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal menukar status aset.',
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* Bar Navigasi Atas */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            to="/aset"
            className="inline-flex items-center justify-center w-10 h-10 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 shrink-0"
            aria-label="Kembali ke senarai aset"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div className="min-w-0">
            <div className="text-xs font-mono text-slate-500">
              {asset.assetCode} · {asset.categoryName || 'Kategori'}
              {asset.subcategory ? ` / ${asset.subcategory}` : ''}
            </div>
            <h2 className="font-display text-xl font-bold text-slate-900 truncate">
              {asset.name}
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {canMemberEdit && (
            <button
              type="button"
              onClick={() => setEditOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold min-h-[40px]"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Sunting Aset</span>
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              onClick={handleQuickArchiveToggle}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold min-h-[40px]"
            >
              {asset.status === 'Diarkibkan' ? (
                <>
                  <ArchiveRestore className="w-3.5 h-3.5" />
                  <span>Pulihkan</span>
                </>
              ) : (
                <>
                  <Archive className="w-3.5 h-3.5" />
                  <span>Arkibkan</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`p-3.5 rounded-lg border text-xs font-medium flex items-center justify-between ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : feedback.type === 'warning'
                ? 'bg-amber-50 border-amber-200 text-amber-800'
                : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <span>{feedback.message}</span>
          <button type="button" onClick={() => setFeedback(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Grid Maklumat Utama & Galeri Foto */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Galeri Foto */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="font-display text-sm font-bold text-slate-900 mb-3">
            Galeri Foto Aset ({photos.length})
          </h3>
          {photos.length === 0 ? (
            <div className="aspect-[4/3] rounded-lg border border-dashed border-slate-200 bg-slate-50 flex flex-col items-center justify-center text-center p-4">
              <Package className="w-8 h-8 text-slate-300 mb-2" />
              <p className="text-xs text-slate-500">Tiada foto dilampirkan bagi aset ini.</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => setLightboxUrl(photos[0])}
                className="w-full aspect-[4/3] rounded-lg overflow-hidden border border-slate-200 bg-slate-100 block"
              >
                <img
                  src={photos[0]}
                  alt={asset.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </button>
              {photos.length > 1 && (
                <div className="grid grid-cols-4 gap-2">
                  {photos.slice(1).map((url, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setLightboxUrl(url)}
                      className="aspect-square rounded-md overflow-hidden border border-slate-200 bg-slate-100"
                    >
                      <img
                        src={url}
                        alt={`${asset.name} ${idx + 2}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {attachments.length > 0 && (
            <div className="mt-3 pt-3 border-t border-slate-100 text-[11px] text-slate-500">
              {attachments.length} rekod fail disahkan dalam Firebase Storage
            </div>
          )}
        </div>

        {/* Spesifikasi & Rekod Waranti */}
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <div className="text-xs text-slate-500">Harga Perolehan</div>
              <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {formatRM(asset.purchasePrice)}
              </div>
            </div>
            <div className="text-right">
              <div className="text-xs text-slate-500">Status Semasa</div>
              <div className="text-sm font-bold text-emerald-700 mt-0.5">{asset.status}</div>
            </div>
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-sm">
            <div>
              <dt className="text-xs text-slate-500">Jenama & Model</dt>
              <dd className="font-medium text-slate-900 mt-0.5">
                {[asset.brand, asset.model].filter(Boolean).join(' · ') || '-'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Nombor Siri / Pendaftaran</dt>
              <dd className="font-mono text-slate-900 mt-0.5">{asset.serialNumber || '-'}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5" />
                <span>Tarikh Pembelian</span>
              </dt>
              <dd className="font-mono text-slate-900 mt-0.5">{formatDateMY(asset.purchaseDate)}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Tempoh Waranti</span>
              </dt>
              <dd className="font-mono text-slate-900 mt-0.5">
                {asset.warrantyStartDate || asset.warrantyExpiryDate
                  ? `${formatDateMY(asset.warrantyStartDate)} – ${formatDateMY(asset.warrantyExpiryDate)}`
                  : '-'}
                {asset.warrantyExpiryDate && (() => {
                  const todayStr = toISODate(new Date());
                  const limit = new Date();
                  limit.setDate(limit.getDate() + 30);
                  const limitStr = toISODate(limit);
                  if (asset.warrantyExpiryDate < todayStr) {
                    return <span className="ml-2 font-sans text-xs font-semibold text-red-600">(Tamat Tempoh)</span>;
                  }
                  if (asset.warrantyExpiryDate <= limitStr) {
                    return <span className="ml-2 font-sans text-xs font-semibold text-amber-600">(Hampir Tamat)</span>;
                  }
                  return <span className="ml-2 font-sans text-xs font-semibold text-emerald-700">(Aktif)</span>;
                })()}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5" />
                <span>Lokasi</span>
              </dt>
              <dd className="font-medium text-slate-900 mt-0.5">{asset.location || '-'}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 flex items-center gap-1">
                <User className="w-3.5 h-3.5" />
                <span>Pemilik / Penjaga</span>
              </dt>
              <dd className="font-medium text-slate-900 mt-0.5">{asset.ownerName || '-'}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs text-slate-500">Pembekal / Kedai</dt>
              <dd className="font-medium text-slate-900 mt-0.5">{asset.supplier || '-'}</dd>
            </div>
            {asset.description && (
              <div className="sm:col-span-2">
                <dt className="text-xs text-slate-500">Penerangan</dt>
                <dd className="text-slate-700 mt-0.5 leading-relaxed">{asset.description}</dd>
              </div>
            )}
            {asset.notes && (
              <div className="sm:col-span-2">
                <dt className="text-xs text-slate-500">Nota Tambahan</dt>
                <dd className="text-slate-700 mt-0.5 leading-relaxed">{asset.notes}</dd>
              </div>
            )}
            <div className="sm:col-span-2 pt-3 border-t border-slate-100 flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-500">
              <span>Didaftarkan pada: <span className="font-mono text-slate-700">{formatTimestampMY(asset.createdAt)}</span></span>
              <span>Dikemas kini pada: <span className="font-mono text-slate-700">{formatTimestampMY(asset.updatedAt)}</span></span>
            </div>
          </dl>
        </div>
      </div>

      {/* Sejarah Lengkap Transaksi Aset */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">
              Sejarah Lengkap Aset
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Rekod kronologi pembelian, servis penyelenggaraan, pembayaran bil/ansuran dan penggunaan berkait aset ini.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg self-start sm:self-auto">
            {(
              [
                { id: 'SEMUA', label: 'Semua' },
                { id: 'PEMBELIAN', label: `Pembelian (${purchases.length})` },
                { id: 'PENYELENGGARAAN', label: `Servis (${maintenance.length})` },
                { id: 'PEMBAYARAN', label: `Bil & Ansuran (${payments.length})` },
                { id: 'PENGGUNAAN', label: `Penggunaan (${usageLogs.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap ${
                  activeTab === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {timelineItems.length === 0 ? (
          <div className="py-10 text-center">
            <p className="text-sm font-semibold text-slate-700">Tiada Sejarah Transaksi</p>
            <p className="text-xs text-slate-500 mt-1">
              Rekod pembelian, servis, pembayaran bil/ansuran dan penggunaan yang dipautkan kepada aset ini akan dipaparkan di sini secara kronologi.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 mt-2">
            {timelineItems.map((item) => (
              <div key={item.id} className="py-3.5 flex items-start justify-between gap-4">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0 mt-0.5">
                    {item.type === 'PEMBELIAN' ? (
                      <ShoppingBag className="w-4 h-4" />
                    ) : item.type === 'PENYELENGGARAAN' ? (
                      <Wrench className="w-4 h-4" />
                    ) : item.type === 'PEMBAYARAN' ? (
                      <CreditCard className="w-4 h-4" />
                    ) : (
                      <Activity className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">{item.title}</span>
                      {item.statusBadge && (
                        <span
                          className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${
                            item.statusBadgeCls || 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {item.statusBadge}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">{item.subtitle}</div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-xs font-mono text-slate-500">{formatDateMY(item.date)}</div>
                  {typeof item.amount === 'number' && (
                    <div className="text-xs font-mono font-bold text-slate-900 mt-0.5 tabular-nums">
                      {formatRM(item.amount)}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Lightbox Pratonton Foto */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            className="absolute top-4 right-4 p-2 rounded-lg bg-white/10 text-white hover:bg-white/20"
            aria-label="Tutup pratonton gambar"
          >
            <X className="w-6 h-6" />
          </button>
          <img
            src={lightboxUrl}
            alt={asset.name}
            referrerPolicy="no-referrer"
            className="max-w-full max-h-[88vh] rounded-lg object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}

      {/* Modal Sunting Aset */}
      <AssetFormModal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        family={family}
        profile={profile}
        categories={categories}
        editingAsset={asset}
        onSuccess={(msg, warning) => {
          setFeedback({
            type: warning ? 'warning' : 'success',
            message: warning ? `${msg} ${warning}` : msg,
          });
        }}
      />
    </div>
  );
}
