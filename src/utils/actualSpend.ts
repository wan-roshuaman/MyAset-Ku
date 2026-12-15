import type { Purchase, ReceiptRecord } from '../types';

export interface MatchedReceiptEntry {
  receipt: ReceiptRecord;
  matchedPurchases: Purchase[];
  itemsSubtotal: number;
}

export interface ActualSpendMetrics {
  itemsTotal: number;
  taxTotal: number;
  discountTotal: number;
  netAdjustment: number;
  actualTotal: number;
  receiptDetails: Array<{
    receipt: ReceiptRecord;
    share: number;
    taxAmount: number;
    discountAmount: number;
    itemsAmount: number;
    matchedCount: number;
  }>;
}

export function buildMatchedReceiptEntries(
  purchases: Purchase[],
  receipts: ReceiptRecord[]
): MatchedReceiptEntry[] {
  const safePurchases = purchases || [];
  const safeReceipts = [...(receipts || [])].sort((a, b) => {
    const cmp = (b.purchaseDate || '').localeCompare(a.purchaseDate || '');
    if (cmp !== 0) return cmp;
    return (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0);
  });

  const claimedIds = new Set<string>();
  const result: MatchedReceiptEntry[] = [];

  for (const r of safeReceipts) {
    if (!r) continue;
    let matched: Purchase[] = [];
    const rImg = (r.receiptImageUrl || '').trim();
    const rNum = (r.receiptNumber || '').trim();
    const rStore = (r.storeName || '').trim().toLowerCase();

    if (rImg) {
      matched = safePurchases.filter(
        (p) =>
          p &&
          !claimedIds.has(p.id) &&
          (p.receiptUrl || '').trim() === rImg &&
          (p.purchaseDate || '') === (r.purchaseDate || '')
      );
    }
    if (matched.length === 0 && rNum) {
      matched = safePurchases.filter(
        (p) =>
          p &&
          !claimedIds.has(p.id) &&
          (p.receiptNumber || '').trim() === rNum &&
          (p.purchaseDate || '') === (r.purchaseDate || '')
      );
    }
    if (matched.length === 0 && rStore) {
      matched = safePurchases.filter(
        (p) =>
          p &&
          !claimedIds.has(p.id) &&
          (p.purchaseDate || '') === (r.purchaseDate || '') &&
          (p.supplier || '').trim().toLowerCase() === rStore &&
          (p.notes || '').toLowerCase().includes('resit pintar')
      );
    }

    if (matched.length > 0) {
      matched.forEach((p) => claimedIds.add(p.id));
      const itemsSubtotal = matched.reduce((s, p) => s + (p.totalPrice || 0), 0);
      result.push({ receipt: r, matchedPurchases: matched, itemsSubtotal });
    }
  }

  return result;
}

export function computeActualSpendMetrics(
  targetPurchases: Purchase[],
  matchedReceiptEntries: MatchedReceiptEntry[],
  applyTax = true
): ActualSpendMetrics {
  const itemsTotal = targetPurchases.reduce((s, p) => s + (p.totalPrice || 0), 0);
  let taxTotal = 0;
  let discountTotal = 0;
  const receiptDetails: ActualSpendMetrics['receiptDetails'] = [];

  if (applyTax && targetPurchases.length > 0) {
    const targetIdSet = new Set(targetPurchases.map((p) => p.id));
    for (const entry of matchedReceiptEntries) {
      const matchedInTarget = entry.matchedPurchases.filter((p) => targetIdSet.has(p.id));
      if (matchedInTarget.length === 0) continue;

      const itemsAmount = matchedInTarget.reduce((s, p) => s + (p.totalPrice || 0), 0);
      const share =
        entry.itemsSubtotal > 0
          ? itemsAmount / entry.itemsSubtotal
          : matchedInTarget.length / entry.matchedPurchases.length;
      const taxAmount = (entry.receipt.tax || 0) * share;
      const discountAmount = (entry.receipt.discount || 0) * share;

      taxTotal += taxAmount;
      discountTotal += discountAmount;

      receiptDetails.push({
        receipt: entry.receipt,
        share,
        taxAmount,
        discountAmount,
        itemsAmount,
        matchedCount: matchedInTarget.length,
      });
    }
  }

  const netAdjustment = taxTotal - discountTotal;
  const actualTotal = Math.max(0, itemsTotal + netAdjustment);
  return {
    itemsTotal,
    taxTotal,
    discountTotal,
    netAdjustment,
    actualTotal,
    receiptDetails,
  };
}
