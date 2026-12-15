import React from 'react';
import { Download, ExternalLink, FileText, X } from 'lucide-react';
import type { PaymentRecord } from '../types';

interface PaymentProofPreviewModalProps {
  record: PaymentRecord | null;
  onClose: () => void;
}

export function PaymentProofPreviewModal({ record, onClose }: PaymentProofPreviewModalProps) {
  if (!record || !record.receiptUrl) return null;

  const isPdf =
    record.receiptContentType === 'application/pdf' ||
    record.receiptFileName?.toLowerCase().endsWith('.pdf') ||
    record.receiptUrl.toLowerCase().includes('.pdf');

  const handleDownload = async () => {
    try {
      const res = await fetch(record.receiptUrl!);
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = record.receiptFileName || `${record.paymentId}_bukti.${isPdf ? 'pdf' : 'jpg'}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);
    } catch {
      // Fallback jika CORS tidak membenarkan fetch blob terus
      const a = document.createElement('a');
      a.href = record.receiptUrl!;
      a.download = record.receiptFileName || `${record.paymentId}_bukti`;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white border border-slate-200 rounded-xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-emerald-700 shrink-0" />
              <h3 className="font-display text-sm sm:text-base font-bold text-slate-900 truncate">
                Bukti Pembayaran — {record.paymentName}
              </h3>
            </div>
            <p className="text-xs text-slate-500 mt-0.5 font-mono truncate">
              {record.paymentId} {record.receiptFileName ? `· ${record.receiptFileName}` : ''}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-lg border border-slate-200 bg-white flex items-center justify-center text-slate-600 hover:bg-slate-100 shrink-0"
            aria-label="Tutup pratonton bukti"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 flex-1 overflow-y-auto bg-slate-100 flex items-center justify-center min-h-[320px]">
          {isPdf ? (
            <iframe
              src={record.receiptUrl}
              title={`Pratonton PDF ${record.paymentId}`}
              className="w-full h-[60vh] rounded-lg border border-slate-200 bg-white"
            />
          ) : (
            <img
              src={record.receiptUrl}
              alt={`Bukti pembayaran ${record.paymentName}`}
              className="max-w-full max-h-[65vh] rounded-lg border border-slate-200 bg-white object-contain"
            />
          )}
        </div>

        <div className="px-4 sm:px-6 py-3 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2">
          <a
            href={record.receiptUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[40px]"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Buka di Tab Baharu</span>
          </a>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold min-h-[40px]"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Muat Turun Bukti</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold min-h-[40px]"
            >
              Tutup
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
