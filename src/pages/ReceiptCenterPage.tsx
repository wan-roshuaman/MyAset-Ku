import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Camera,
  FileText,
  Maximize2,
  Minimize2,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { db, storage } from '../lib/firebase';
import { collection, addDoc, serverTimestamp, doc, setDoc } from 'firebase/firestore';
import { ref, uploadString, getDownloadURL } from 'firebase/storage';
import { formatDateMY, formatRM, toISODate } from '../utils/formatters';
import {
  PAYMENT_METHOD_OPTIONS,
  suggestCategoryAndSubcategory,
  suggestSubcategoryForCategory,
} from '../utils/purchaseClassifier';
import {
  subscribeCategories,
  subscribeFamilyUsers,
  syncFamilyMemberUserIds,
} from '../services/firestoreService';
import type { Category, UserProfile } from '../types';

const OFFICIAL_CATEGORIES = [
  'Alatan Elektrik',
  'Alatan Elektronik',
  'Alat Ganti Kereta',
  'Alat Ganti Motosikal',
  'Sayur-sayuran',
  'Buah-buahan',
  'Barangan Dapur',
  'Alatan Mandian',
  'Barang Keperluan Rumah',
  'LPG / Tong Gas',
  'Perabot',
  'Peralatan Kebersihan',
  'Penyelenggaraan dan Servis',
  'Lain-lain',
];

interface ReceiptItemInput {
  name: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  category: string;
  subcategory: string;
  confidence?: number;
}

export function ReceiptCenterPage() {
  const { family, profile } = useAuth();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState<'KAMERA' | 'UPLOAD' | 'MANUAL'>('KAMERA');
  const [processingStatus, setProcessingStatus] = useState<
    'idle' | 'uploading' | 'processing' | 'review_required' | 'approved' | 'failed'
  >('idle');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'warning'; message: string } | null>(null);
  const [showConfirmModal, setShowConfirmModal] = useState(false);

  // Camera states
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [capturedImages, setCapturedImages] = useState<string[]>([]);
  const [stream, setStream] = useState<MediaStream | null>(null);

  // Upload states
  const [uploadedFile, setUploadedFile] = useState<{ name: string; type: string; base64: string } | null>(null);

  // Review / Parsed Form states
  const [storeName, setStoreName] = useState('');
  const [receiptNumber, setReceiptNumber] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(toISODate(new Date()));
  const [paymentMethod, setPaymentMethod] = useState<string>('Pemindahan Bank / FPX');
  const [paidByUserId, setPaidByUserId] = useState<string>(profile?.userId || '');
  const [subtotal, setSubtotal] = useState<number>(0);
  const [tax, setTax] = useState<number>(0);
  const [discount, setDiscount] = useState<number>(0);
  const [grandTotal, setGrandTotal] = useState<number>(0);
  const [items, setItems] = useState<ReceiptItemInput[]>([]);
  const [notes, setNotes] = useState('');
  const [registerAsAsset, setRegisterAsAsset] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [familyUsers, setFamilyUsers] = useState<UserProfile[]>([]);
  const [expandedItemRows, setExpandedItemRows] = useState<Record<number, boolean>>({});
  const [customSubcategoryRows, setCustomSubcategoryRows] = useState<Record<number, boolean>>({});

  const isAdmin = profile?.role === 'SUPER_ADMIN' || profile?.role === 'FAMILY_ADMIN';

  useEffect(() => {
    if (profile?.userId && !paidByUserId) {
      setPaidByUserId(profile.userId);
    }
  }, [profile?.userId, paidByUserId]);

  useEffect(() => {
    if (!family || !profile) return;
    const unsubCats = subscribeCategories(family.id, profile.uid, setCategories);
    let unsubUsers: (() => void) | undefined;
    if (isAdmin) {
      unsubUsers = subscribeFamilyUsers(family.id, profile.uid, (users) => {
        setFamilyUsers(users);
        syncFamilyMemberUserIds(family, users);
      });
    }
    return () => {
      unsubCats();
      if (unsubUsers) unsubUsers();
    };
  }, [family, profile, isAdmin]);

  const payerOptions = React.useMemo(() => {
    const map = new Map<string, string>();
    if (familyUsers.length > 0) {
      familyUsers
        .filter((u) => u.status === 'AKTIF')
        .forEach((u) => {
          map.set(u.userId, `${u.userId} — ${u.displayName}`);
        });
    } else {
      (family?.memberUserIds || []).forEach((uid) => {
        if (uid && uid.trim()) map.set(uid.trim(), uid.trim());
      });
    }
    if (profile?.userId && !map.has(profile.userId)) {
      map.set(profile.userId, `${profile.userId} — ${profile.displayName}`);
    }
    return Array.from(map.entries())
      .map(([userId, label]) => ({ userId, label }))
      .sort((a, b) => a.userId.localeCompare(b.userId, 'ms'));
  }, [familyUsers, family?.memberUserIds, profile?.userId, profile?.displayName]);

  const availableCategories = React.useMemo(() => {
    const names = new Set<string>(OFFICIAL_CATEGORIES);
    categories.forEach((c) => {
      if (c?.name && !c.isArchived) {
        names.add(c.name);
      }
    });
    return Array.from(names);
  }, [categories]);

  const getSubcategoryOptionsForRow = (categoryName: string, currentSub?: string): string[] => {
    const matchedCat = categories.find(
      (c) => c.name.trim().toLowerCase() === categoryName.trim().toLowerCase()
    );
    const list = new Set<string>(matchedCat?.subcategories || ['Am', 'Lain-lain']);
    if (currentSub && currentSub.trim()) {
      list.add(currentSub.trim());
    }
    return Array.from(list);
  };

  const parseAndVerifyDate = (rawDate: string): { isoDate: string; notice?: string } => {
    if (!rawDate) return { isoDate: toISODate(new Date()) };
    const parts = rawDate.split(/[/.-]/);
    if (parts.length === 3) {
      const p1 = parseInt(parts[0], 10);
      const p2 = parseInt(parts[1], 10);
      const p3 = parseInt(parts[2], 10);
      if (parts[0].length === 4) {
        return { isoDate: `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}` };
      }
      if (p1 <= 12 && p2 > 12 && p2 <= 31) {
        const iso = `${p3}-${p1.toString().padStart(2, '0')}-${p2.toString().padStart(2, '0')}`;
        const monthsMy = ['Januari', 'Februari', 'Mac', 'April', 'Mei', 'Jun', 'Julai', 'Ogos', 'September', 'Oktober', 'November', 'Disember'];
        const monthName = monthsMy[p1 - 1] || '';
        return {
          isoDate: iso,
          notice: `Format Tarikh Dikesan: Tarikh resit dibaca dalam format MM/DD/YYYY (${parts[0]}/${parts[1]}/${parts[2]}) dan telah ditukar kepada piawai DD/MM/YYYY (${p2} ${monthName} ${p3}).`,
        };
      }
    }
    return { isoDate: rawDate.length >= 8 ? rawDate : toISODate(new Date()) };
  };

  // Cleanup camera stream on unmount
  useEffect(() => {
    return () => {
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [stream]);

  const startCamera = async () => {
    try {
      setFeedback(null);
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      setStream(mediaStream);
      setCameraActive(true);
    } catch (err) {
      setFeedback({
        type: 'error',
        message: 'Gagal mengakses kamera peranti. Sila pastikan kebenaran kamera diberikan.',
      });
    }
  };

  useEffect(() => {
    if (cameraActive && stream && videoRef.current) {
      videoRef.current.srcObject = stream;
      videoRef.current.play().catch((err) => console.error('Video play error:', err));
    }
  }, [cameraActive, stream]);

  const stopCamera = () => {
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      setStream(null);
    }
    setCameraActive(false);
  };

  const capturePhoto = () => {
    if (!videoRef.current) return;
    const video = videoRef.current;
    if (!video.videoWidth || !video.videoHeight) {
      setFeedback({
        type: 'error',
        message: 'Kamera masih dimuatkan. Sila tunggu sebentar dan cuba tangkap gambar sekali lagi.',
      });
      return;
    }
    const canvas = document.createElement('canvas');
    const maxWidth = 1200;
    const scale = video.videoWidth > maxWidth ? maxWidth / video.videoWidth : 1;
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    let dataUrl = canvas.toDataURL('image/jpeg', 0.72);
    if (dataUrl.length > 950_000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.55);
    }
    setCapturedImages((prev) => [...prev, dataUrl]);
    stopCamera();
  };

  const removeCapturedImage = (index: number) => {
    setCapturedImages((prev) => prev.filter((_, i) => i !== index));
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFeedback(null);
    if (file.size > 15 * 1024 * 1024) {
      setFeedback({ type: 'error', message: 'Saiz fail melebihi had 15MB.' });
      return;
    }
    const isImage = file.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp)$/i.test(file.name);
    if (isImage) {
      const reader = new FileReader();
      reader.onerror = () => {
        setFeedback({ type: 'error', message: 'Gagal membaca fail imej daripada peranti anda.' });
      };
      reader.onload = (event) => {
        const rawDataUrl = event.target?.result as string;
        const img = new Image();
        img.onerror = () => {
          setFeedback({
            type: 'error',
            message: 'Format imej tidak disokong oleh pelayar ini. Sila cuba format JPG, PNG atau PDF.',
          });
        };
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const maxW = 1200;
          const scale = img.width > maxW ? maxW / img.width : 1;
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            let dataUrl = canvas.toDataURL('image/jpeg', 0.72);
            if (dataUrl.length > 950_000) {
              dataUrl = canvas.toDataURL('image/jpeg', 0.55);
            }
            const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
            setUploadedFile({ name: file.name, type: 'image/jpeg', base64 });
          } else {
            const base64 = rawDataUrl.includes(',') ? rawDataUrl.split(',')[1] : rawDataUrl;
            setUploadedFile({ name: file.name, type: file.type || 'image/jpeg', base64 });
          }
        };
        img.src = rawDataUrl;
      };
      reader.readAsDataURL(file);
    } else {
      if (file.size > 8 * 1024 * 1024) {
        setFeedback({
          type: 'warning',
          message: 'Fail PDF agak besar (>8MB). Jika penghantaran AI gagal, sila mampatkan PDF atau muat naik gambar resit.',
        });
      }
      const reader = new FileReader();
      reader.onerror = () => {
        setFeedback({ type: 'error', message: 'Gagal membaca fail PDF daripada peranti anda.' });
      };
      reader.onload = () => {
        const result = reader.result as string;
        const base64 = result.includes(',') ? result.split(',')[1] : result;
        setUploadedFile({ name: file.name, type: file.type || 'application/pdf', base64 });
      };
      reader.readAsDataURL(file);
    }
  };

  const processReceiptWithAI = async (base64Data: string, mimeType: string) => {
    setProcessingStatus('processing');
    setFeedback(null);
    try {
      const response = await fetch('/api/receipts/parse', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ imageBase64: base64Data, mimeType }),
      });

      const rawText = await response.text();
      const trimmedText = rawText.trim();
      const isHtml = trimmedText.startsWith('<') || (response.headers.get('content-type') || '').includes('text/html');

      if (isHtml || response.status === 405) {
        const titleMatch = trimmedText.match(/<title[^>]*>([^<]+)<\/title>/i);
        const pageTitle = titleMatch ? titleMatch[1].trim() : '';
        if (response.status === 405) {
          throw new Error(
            'Pautan pelayar yang dibuka ini adalah hos statik (HTTP 405), jadi pelayan AI OCR tidak aktif di pautan ini. Sila guna pautan Google AI Studio atau terbitkan aplikasi penuh (Publish ke Cloud Run). Borang manual telah dibuka dengan imej resit anda masih dilampirkan.'
          );
        }
        if (response.status === 413) {
          throw new Error('Saiz gambar/fail resit terlalu besar untuk pelayan. Borang manual dibuka dengan imej dilampirkan.');
        }
        if (response.status === 401 || response.status === 403 || /sign in|login|accounts\.google/i.test(pageTitle)) {
          throw new Error('Sesi pengesahan pelayar tidak sah untuk AI OCR. Sila muat semula halaman atau isi borang manual yang telah dibuka.');
        }
        throw new Error(
          `Pelayan AI OCR tidak dapat dicapai melalui pautan ini (HTTP ${response.status}${pageTitle ? ` · ${pageTitle}` : ''}). Borang manual telah dibuka dengan imej resit anda masih dilampirkan.`
        );
      }

      let data: any = null;
      try {
        data = trimmedText ? JSON.parse(trimmedText) : {};
      } catch {
        throw new Error(`Respons pelayan AI OCR tidak sah (HTTP ${response.status}). Borang manual dibuka dengan imej dilampirkan.`);
      }

      if (!response.ok) {
        throw new Error(data?.error || `Gagal menghubungi pelayan AI OCR (HTTP ${response.status}).`);
      }

      const parsedDateObj = parseAndVerifyDate(data.purchaseDate);
      setPurchaseDate(parsedDateObj.isoDate);
      if (parsedDateObj.notice) {
        setFeedback({ type: 'warning', message: parsedDateObj.notice });
      }
      setStoreName(data.storeName || 'Kedai / Pembekal Am');
      setReceiptNumber(data.receiptNumber || '');
      setPaymentMethod(
        data.paymentMethod && PAYMENT_METHOD_OPTIONS.includes(data.paymentMethod)
          ? data.paymentMethod
          : 'Pemindahan Bank / FPX'
      );
      setPaidByUserId(profile?.userId || '');
      setSubtotal(Number(data.subtotal || 0));
      setTax(Number(data.tax || 0));
      setDiscount(Number(data.discount || 0));
      setGrandTotal(Number(data.grandTotal || 0));
      setCustomSubcategoryRows({});
      setItems(
        (data.items || []).map((i: any) => {
          const itemNameVal = i.name || 'Barang Resit';
          const aiCatValid = availableCategories.includes(i.category) ? i.category : '';
          const suggestion = suggestCategoryAndSubcategory(itemNameVal, categories);
          const resolvedCategory = aiCatValid || suggestion.categoryName || 'Lain-lain';
          const catObj = categories.find(
            (c) => c.name.trim().toLowerCase() === resolvedCategory.trim().toLowerCase()
          );
          const rawSub = (i.subcategory || '').trim();
          const resolvedSub =
            rawSub && rawSub.toLowerCase() !== 'am'
              ? rawSub
              : suggestSubcategoryForCategory(itemNameVal, catObj);
          return {
            name: itemNameVal,
            quantity: Number(i.quantity || 1),
            unitPrice: Number(i.unitPrice || 0),
            totalPrice: Number(i.totalPrice || (i.quantity || 1) * (i.unitPrice || 0)),
            category: resolvedCategory,
            subcategory: resolvedSub || 'Am',
            confidence: Number(i.confidence || 0.9),
          };
        })
      );
      setProcessingStatus('review_required');
      if (cameraActive) stopCamera();
    } catch (err) {
      handleStartManualKeyIn();
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal memproses resit dengan AI. Borang manual telah dibuka.',
      });
    }
  };

  const handleStartManualKeyIn = () => {
    setStoreName('');
    setReceiptNumber('');
    setPurchaseDate(toISODate(new Date()));
    setPaymentMethod('Pemindahan Bank / FPX');
    setPaidByUserId(profile?.userId || '');
    setSubtotal(0);
    setTax(0);
    setDiscount(0);
    setGrandTotal(0);
    setCustomSubcategoryRows({});
    setItems([
      {
        name: 'Item Baharu',
        quantity: 1,
        unitPrice: 0,
        totalPrice: 0,
        category: 'Barangan Dapur',
        subcategory: 'Lain-lain',
        confidence: 1.0,
      },
    ]);
    setProcessingStatus('review_required');
  };

  // Math recalculation
  useEffect(() => {
    const calcSub = items.reduce((sum, i) => sum + i.quantity * i.unitPrice, 0);
    setSubtotal(calcSub);
    const calculatedGrand = calcSub + tax - discount;
    setGrandTotal(Math.max(0, calculatedGrand));
  }, [items, tax, discount]);

  const handleItemChange = (index: number, field: keyof ReceiptItemInput, value: any) => {
    setItems((prev) => {
      const next = [...prev];
      const item = { ...next[index], [field]: value };
      if (field === 'quantity' || field === 'unitPrice') {
        item.totalPrice = Number((item.quantity * item.unitPrice).toFixed(2));
      }
      if (field === 'category') {
        const matchedCat = categories.find(
          (c) => c.name.trim().toLowerCase() === String(value || '').trim().toLowerCase()
        );
        item.subcategory = suggestSubcategoryForCategory(item.name, matchedCat);
        setCustomSubcategoryRows((rows) => ({ ...rows, [index]: false }));
      }
      next[index] = item;
      return next;
    });
  };

  const addItemRow = () => {
    setItems((prev) => [
      ...prev,
      {
        name: 'Item Baharu',
        quantity: 1,
        unitPrice: 0,
        totalPrice: 0,
        category: 'Barangan Dapur',
        subcategory: 'Lain-lain',
        confidence: 1.0,
      },
    ]);
  };

  const removeItemRow = (index: number) => {
    setItems((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSaveApprovedReceipt = async () => {
    if (!family || !profile) return;
    if (!storeName.trim()) {
      setFeedback({ type: 'error', message: 'Sila masukkan nama kedai atau pembekal.' });
      return;
    }
    if (items.length === 0) {
      setFeedback({ type: 'error', message: 'Sila masukkan sekurang-kurangnya satu senarai barang.' });
      return;
    }

    setProcessingStatus('uploading');
    try {
      let receiptImageUrl = '';
      const receiptIdDocRef = doc(collection(db, 'receipts'));
      const receiptId = receiptIdDocRef.id;

      try {
        if (capturedImages.length > 0) {
          const storageRef = ref(storage, `families/${family.id}/receipts/${receiptId}/page_0.jpg`);
          await uploadString(storageRef, capturedImages[0], 'data_url');
          receiptImageUrl = await getDownloadURL(storageRef);
        } else if (uploadedFile) {
          const storageRef = ref(storage, `families/${family.id}/receipts/${receiptId}/${uploadedFile.name}`);
          await uploadString(storageRef, uploadedFile.base64, 'base64', {
            contentType: uploadedFile.type,
          });
          receiptImageUrl = await getDownloadURL(storageRef);
        }
      } catch (storageErr) {
        console.warn('Firebase Storage upload bypassed:', storageErr);
      }

      const resolvedPayerId = paidByUserId.trim() || profile.userId;
      const resolvedPaymentMethod = paymentMethod.trim() || 'Pemindahan Bank / FPX';

      // 1. Save Receipt Header to Firestore
      const receiptData: any = {
        familyId: family.id,
        memberUids: family.memberUids,
        storeName: storeName.trim(),
        purchaseDate,
        subtotal,
        tax,
        discount,
        grandTotal,
        paymentMethod: resolvedPaymentMethod,
        paidByUserId: resolvedPayerId,
        status: 'approved',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: profile.uid,
      };
      if (receiptNumber.trim()) receiptData.receiptNumber = receiptNumber.trim();
      if (receiptImageUrl) receiptData.receiptImageUrl = receiptImageUrl;
      if (notes.trim()) receiptData.notes = notes.trim();

      await setDoc(receiptIdDocRef, receiptData);

      // 2. Save items & integrate with Purchases / Assets / Maintenance / Usage
      for (const item of items) {
        await addDoc(collection(db, 'receiptItems'), {
          familyId: family.id,
          memberUids: family.memberUids,
          receiptId,
          itemName: item.name,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          totalPrice: item.totalPrice,
          category: item.category,
          subcategory: item.subcategory,
          createdAt: serverTimestamp(),
          createdBy: profile.uid,
        });

        const cleanCatName = (item.category || '').trim().toLowerCase();
        let matchedCat = categories.find(
          (c) =>
            c.name.trim().toLowerCase() === cleanCatName ||
            c.code.trim().toLowerCase() === cleanCatName ||
            c.id.trim().toLowerCase() === cleanCatName
        );
        if (!matchedCat && categories.length > 0) {
          matchedCat = categories.find((c) => c.name.toLowerCase().includes('lain')) || categories[0];
        }
        const categoryId = matchedCat ? matchedCat.id : undefined;

        // Push to Purchases module automatically
        const purchaseData: any = {
          familyId: family.id,
          memberUids: family.memberUids,
          purchaseCode: `BLN-${Math.floor(100000 + Math.random() * 900000)}`,
          itemName: item.name,
          purchaseDate,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          totalPrice: item.totalPrice,
          supplier: storeName.trim(),
          paymentMethod: resolvedPaymentMethod,
          paidByUserId: resolvedPayerId,
          notes: `Sumber: Resit Pintar (${storeName.trim()})`,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: profile.uid,
        };
        if (categoryId) purchaseData.categoryId = categoryId;
        if (item.subcategory && item.subcategory.trim()) {
          purchaseData.subcategory = item.subcategory.trim().slice(0, 60);
        }
        if (receiptNumber.trim()) purchaseData.receiptNumber = receiptNumber.trim();
        if (receiptImageUrl) purchaseData.receiptUrl = receiptImageUrl;

        await addDoc(collection(db, 'purchases'), purchaseData);

        // If user wants to register as Asset and category is Electrical/Electronic/Perabot
        if (registerAsAsset && ['Alatan Elektrik', 'Alatan Elektronik', 'Perabot'].includes(item.category)) {
          await addDoc(collection(db, 'assets'), {
            familyId: family.id,
            memberUids: family.memberUids,
            assetCode: `AST-${Math.floor(100000 + Math.random() * 900000)}`,
            name: item.name,
            categoryId: categoryId || item.category,
            categoryName: item.category,
            subcategory: item.subcategory,
            purchaseDate,
            purchasePrice: item.totalPrice,
            supplier: storeName.trim(),
            status: 'Aktif',
            description: `Didaftarkan melalui Pusat Resit Pintar`,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            createdBy: profile.uid,
          });
        }

        // If LPG / Tong Gas -> create Usage Log
        if (item.category === 'LPG / Tong Gas') {
          await addDoc(collection(db, 'usageLogs'), {
            familyId: family.id,
            memberUids: family.memberUids,
            assetId: 'lpg_tong_gas_default',
            usageType: 'GAS_LPG',
            usageDate: purchaseDate,
            quantity: item.quantity,
            unit: 'Tong',
            cost: item.totalPrice,
            notes: `Pembelian tong gas daripada resit ${storeName.trim()}`,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            createdBy: profile.uid,
          });
        }
      }

      setProcessingStatus('approved');
      setFeedback({
        type: 'success',
        message: 'Resit berjaya disahkan dan direkodkan ke modul Pembelian & kewangan keluarga!',
      });
      setTimeout(() => {
        navigate('/pembelian');
      }, 1500);
    } catch (err) {
      setProcessingStatus('review_required');
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal menyimpan rekod resit.',
      });
    }
  };

  if (!family || !profile) return null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h2 className="font-display text-xl font-bold text-slate-900">
          Pusat Resit Pintar &amp; Pengecaman AI
        </h2>
        <p className="text-sm text-slate-600 mt-0.5">
          Imbas gambar resit, muat naik fail PDF/gambar, atau masukkan butiran secara manual. AI akan mengekstrak barang dan mengelaskannya secara automatik.
        </p>
      </div>

      {feedback && (
        <div
          role="status"
          className={`p-3.5 rounded-lg border text-xs font-medium flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : feedback.type === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <span>{feedback.message}</span>
          <button type="button" onClick={() => setFeedback(null)} aria-label="Tutup mesej">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {processingStatus === 'idle' && (
        <div className="space-y-5">
          {/* Tabs */}
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200">
            {[
              { id: 'KAMERA', label: '1. Ambil Gambar Resit', icon: Camera },
              { id: 'UPLOAD', label: '2. Muat Naik Fail Resit', icon: Upload },
              { id: 'MANUAL', label: '3. Key In Manual', icon: FileText },
            ].map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id as any);
                    if (tab.id !== 'KAMERA' && cameraActive) stopCamera();
                  }}
                  className={`inline-flex items-center gap-2 px-4 py-3 text-xs font-semibold border-b-2 transition-colors min-h-[44px] ${
                    activeTab === tab.id
                      ? 'border-emerald-600 text-emerald-700'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Tab 1: Kamera */}
          {activeTab === 'KAMERA' && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
              <div className="text-sm font-bold text-slate-800">Tangkap Gambar Resit Menggunakan Kamera Peranti</div>
              <p className="text-xs text-slate-500">
                Arahkan kamera ke arah resit pembelian. Anda boleh mengambil beberapa halaman gambar jika resit panjang.
              </p>

              {!cameraActive ? (
                <div className="text-center py-8 border-2 border-dashed border-slate-200 rounded-xl">
                  <Camera className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                  <button
                    type="button"
                    onClick={startCamera}
                    className="px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold min-h-[44px]"
                  >
                    Buka Kamera Peranti
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="relative rounded-xl overflow-hidden bg-black aspect-[3/4] max-h-[480px] w-full max-w-sm mx-auto flex items-center justify-center">
                    <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={capturePhoto}
                      className="px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm min-h-[44px]"
                    >
                      Ambil Gambar / Halaman Ini
                    </button>
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="px-4 py-2.5 rounded-lg border border-slate-300 text-slate-700 text-xs font-semibold min-h-[44px]"
                    >
                      Tutup Kamera
                    </button>
                  </div>
                </div>
              )}

              {capturedImages.length > 0 && (
                <div className="pt-4 border-t border-slate-100 space-y-3">
                  <div className="text-xs font-semibold text-slate-700">
                    Halaman Resit Ditangkap ({capturedImages.length}):
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {capturedImages.map((img, idx) => (
                      <div key={idx} className="relative rounded-lg border border-slate-200 overflow-hidden aspect-square bg-slate-50">
                        <img src={img} alt={`Resit ${idx + 1}`} className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => removeCapturedImage(idx)}
                          className="absolute top-1.5 right-1.5 p-1.5 rounded-full bg-red-600 text-white"
                          aria-label="Buang gambar"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="pt-2 flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        const raw = capturedImages[0] || '';
                        const base64 = raw.includes(',') ? raw.split(',')[1] : raw;
                        processReceiptWithAI(base64, 'image/jpeg');
                      }}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold min-h-[44px]"
                    >
                      <span>Proses Resit dengan AI OCR</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Tab 2: Upload Fail */}
          {activeTab === 'UPLOAD' && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
              <div className="text-sm font-bold text-slate-800">Muat Naik Gambar atau PDF Resit</div>
              <p className="text-xs text-slate-500">Format yang disokong: JPG, JPEG, PNG, dan PDF (Maks. 15MB).</p>

              {!uploadedFile ? (
                <label className="border-2 border-dashed border-slate-300 hover:border-emerald-500 rounded-xl p-8 flex flex-col items-center justify-center cursor-pointer bg-slate-50 transition-colors">
                  <Upload className="w-10 h-10 text-slate-400 mb-2" />
                  <span className="text-xs font-semibold text-slate-700">Klik untuk pilih fail resit</span>
                  <span className="text-[11px] text-slate-400 mt-1">atau seret fail ke sini</span>
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
              ) : (
                <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <FileText className="w-8 h-8 text-emerald-600 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 truncate">{uploadedFile.name}</div>
                      <div className="text-[11px] text-slate-500">Fail sedia untuk diproses</div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setUploadedFile(null)}
                      className="flex-1 sm:flex-none px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100 min-h-[44px]"
                    >
                      Ganti Fail
                    </button>
                    <button
                      type="button"
                      onClick={() => processReceiptWithAI(uploadedFile.base64, uploadedFile.type)}
                      className="flex-1 sm:flex-none px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white min-h-[44px]"
                    >
                      Proses AI OCR
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Tab 3: Manual Key-in */}
          {activeTab === 'MANUAL' && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
              <div className="text-sm font-bold text-slate-800">Key-in Butiran Resit Secara Manual</div>
              <p className="text-xs text-slate-500">Masukkan butiran kedai dan senarai barang tanpa menggunakan AI OCR.</p>
              <button
                type="button"
                onClick={handleStartManualKeyIn}
                className="w-full sm:w-auto px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold min-h-[44px]"
              >
                Mula Borang Manual
              </button>
            </div>
          )}
        </div>
      )}

      {processingStatus === 'processing' && (
        <div className="bg-white border border-slate-200 rounded-xl p-10 sm:p-12 text-center space-y-3">
          <RefreshCw className="w-10 h-10 text-emerald-600 animate-spin mx-auto" />
          <div className="text-sm font-bold text-slate-900">AI Sedang Membaca &amp; Mengelaskan Resit...</div>
          <p className="text-xs text-slate-500">Mengekstrak nama kedai, tarikh, senarai barang dan kategori secara pintar.</p>
        </div>
      )}

      {/* Review Before Save Table & Mobile Cards */}
      {processingStatus === 'review_required' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">Semakan Sebelum Simpan (Review Before Save)</h3>
              <p className="text-xs text-slate-500 mt-0.5">Sila semak, betulkan harga atau kategori item sebelum mengesahkan transaksi.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setProcessingStatus('idle')}
                className="flex-1 sm:flex-none px-3 py-2.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px]"
              >
                Batal / Mula Semula
              </button>
              <button
                type="button"
                onClick={() => setShowConfirmModal(true)}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold min-h-[44px]"
              >
                <Save className="w-4 h-4" />
                <span>Sahkan &amp; Simpan Transaksi</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Kedai / Pembekal *</label>
              <input
                type="text"
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                placeholder="Contoh: Lotus's / Mydin / Kedai Elektrik"
                className="w-full px-3 py-2 text-sm sm:text-xs border border-slate-300 rounded-lg min-h-[44px]"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Tarikh Pembelian *</label>
              <input
                type="date"
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
                className="w-full px-3 py-2 text-sm sm:text-xs border border-slate-300 rounded-lg min-h-[44px]"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">No. Resit (Pilihan)</label>
              <input
                type="text"
                value={receiptNumber}
                onChange={(e) => setReceiptNumber(e.target.value)}
                placeholder="cth: INV-98231"
                className="w-full px-3 py-2 text-sm sm:text-xs border border-slate-300 rounded-lg font-mono min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Kaedah Bayaran</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full px-3 py-2 text-sm sm:text-xs border border-slate-300 rounded-lg bg-white min-h-[44px]"
              >
                {PAYMENT_METHOD_OPTIONS.map((pm) => (
                  <option key={pm} value={pm}>
                    {pm}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Dibayar Oleh (ID Pengguna)</label>
              <select
                value={paidByUserId}
                onChange={(e) => setPaidByUserId(e.target.value)}
                className="w-full px-3 py-2 text-sm sm:text-xs border border-slate-300 rounded-lg bg-white min-h-[44px]"
              >
                {payerOptions.map((opt) => (
                  <option key={opt.userId} value={opt.userId}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Items Section */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Senarai Barang &amp; Pengelasan AI ({items.length})
              </h4>
              <button
                type="button"
                onClick={addItemRow}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 min-h-[38px]"
              >
                <Plus className="w-3.5 h-3.5" /> Tambah Barang
              </button>
            </div>

            {/* Mobile Editable Cards (Full Width & Resizable Nama Barang) */}
            <div className="md:hidden space-y-3">
              {items.map((it, idx) => {
                const isExpanded = Boolean(expandedItemRows[idx]);
                return (
                  <div
                    key={idx}
                    className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/60 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
                      <span className="text-xs font-bold text-slate-700 font-mono">
                        Barang #{idx + 1}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedItemRows((prev) => ({ ...prev, [idx]: !prev[idx] }))
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[11px] font-medium text-slate-700 hover:bg-slate-100 min-h-[36px]"
                        >
                          {isExpanded ? (
                            <>
                              <Minimize2 className="w-3.5 h-3.5" />
                              <span>Kecilkan Kotak</span>
                            </>
                          ) : (
                            <>
                              <Maximize2 className="w-3.5 h-3.5" />
                              <span>Besarkan Kotak</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => removeItemRow(idx)}
                          className="inline-flex items-center justify-center p-2 rounded-lg border border-red-200 bg-white text-red-600 hover:bg-red-50 min-h-[36px] min-w-[36px]"
                          aria-label="Buang baris"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-xs font-semibold text-slate-700">
                          Nama Barang
                        </label>
                        <span className="text-[10px] text-slate-400">Boleh tarik penjuru / ubah saiz</span>
                      </div>
                      <textarea
                        rows={isExpanded ? 5 : 3}
                        value={it.name}
                        onChange={(e) => handleItemChange(idx, 'name', e.target.value)}
                        placeholder="Masukkan nama atau penerangan barang..."
                        className={`w-full px-3 py-2.5 border border-slate-300 bg-white rounded-lg text-sm font-medium text-slate-900 resize-y focus:outline-none focus:ring-2 focus:ring-emerald-600 ${
                          isExpanded ? 'min-h-[124px]' : 'min-h-[76px]'
                        }`}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Kuantiti
                        </label>
                        <input
                          type="number"
                          min="1"
                          step="1"
                          value={it.quantity}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) =>
                            handleItemChange(idx, 'quantity', Math.max(0, Number(e.target.value) || 0))
                          }
                          className="w-full px-3 py-2 border border-slate-300 bg-white rounded-lg text-sm font-mono text-right min-h-[44px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Harga Seunit (RM)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={it.unitPrice}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) =>
                            handleItemChange(idx, 'unitPrice', Math.max(0, Number(e.target.value) || 0))
                          }
                          className="w-full px-3 py-2 border border-slate-300 bg-white rounded-lg text-sm font-mono text-right min-h-[44px]"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Kategori Rasmi
                        </label>
                        <select
                          value={it.category}
                          onChange={(e) => handleItemChange(idx, 'category', e.target.value)}
                          className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white min-h-[44px]"
                        >
                          {availableCategories.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Subkategori
                        </label>
                        {(() => {
                          const subOptions = getSubcategoryOptionsForRow(it.category, it.subcategory);
                          const isCustom = Boolean(customSubcategoryRows[idx]) || !subOptions.includes(it.subcategory);
                          return (
                            <>
                              <select
                                value={isCustom ? '__CUSTOM__' : it.subcategory}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  if (val === '__CUSTOM__') {
                                    setCustomSubcategoryRows((prev) => ({ ...prev, [idx]: true }));
                                    if (subOptions.includes(it.subcategory)) {
                                      handleItemChange(idx, 'subcategory', '');
                                    }
                                  } else {
                                    setCustomSubcategoryRows((prev) => ({ ...prev, [idx]: false }));
                                    handleItemChange(idx, 'subcategory', val);
                                  }
                                }}
                                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white min-h-[44px]"
                              >
                                {subOptions.map((sub) => (
                                  <option key={sub} value={sub}>
                                    {sub}
                                  </option>
                                ))}
                                <option value="__CUSTOM__">Taip Subkategori Tersuai...</option>
                              </select>
                              {isCustom && (
                                <input
                                  type="text"
                                  maxLength={60}
                                  value={it.subcategory}
                                  onChange={(e) => handleItemChange(idx, 'subcategory', e.target.value)}
                                  placeholder="Masukkan subkategori..."
                                  className="w-full mt-2 px-3 py-2 border border-slate-300 bg-white rounded-lg text-sm min-h-[44px]"
                                />
                              )}
                            </>
                          );
                        })()}
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-slate-200/80 text-xs">
                      <span className="text-slate-500 font-medium">Jumlah Barang Ini</span>
                      <span className="font-mono text-sm font-bold text-emerald-700 tabular-nums">
                        {formatRM(it.totalPrice)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop / Tablet Table with Resizable Nama Barang */}
            <div className="hidden md:block border border-slate-200 rounded-xl overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                    <th className="py-2.5 px-3 min-w-[220px]">Nama Barang (Boleh Ubah Saiz)</th>
                    <th className="py-2.5 px-3 text-right w-20">Kuantiti</th>
                    <th className="py-2.5 px-3 text-right w-28">Harga Seunit (RM)</th>
                    <th className="py-2.5 px-3 text-right w-28">Jumlah (RM)</th>
                    <th className="py-2.5 px-3 min-w-[170px]">Kategori Rasmi</th>
                    <th className="py-2.5 px-3 min-w-[170px]">Subkategori</th>
                    <th className="py-2.5 px-3 text-center w-16">Tindakan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((it, idx) => {
                    const subOptions = getSubcategoryOptionsForRow(it.category, it.subcategory);
                    const isCustom = Boolean(customSubcategoryRows[idx]) || !subOptions.includes(it.subcategory);
                    return (
                      <tr key={idx} className="hover:bg-slate-50/70 align-top">
                        <td className="py-2.5 px-3">
                          <textarea
                            rows={2}
                            value={it.name}
                            onChange={(e) => handleItemChange(idx, 'name', e.target.value)}
                            className="w-full min-w-[200px] min-h-[44px] px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-medium text-slate-900 resize focus:outline-none focus:ring-2 focus:ring-emerald-600"
                          />
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={it.quantity}
                            onFocus={(e) => e.target.select()}
                            onChange={(e) =>
                              handleItemChange(idx, 'quantity', Math.max(0, Number(e.target.value) || 0))
                            }
                            className="w-full px-2 py-1.5 border border-slate-300 rounded-lg text-xs font-mono text-right min-h-[38px]"
                          />
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={it.unitPrice}
                            onFocus={(e) => e.target.select()}
                            onChange={(e) =>
                              handleItemChange(idx, 'unitPrice', Math.max(0, Number(e.target.value) || 0))
                            }
                            className="w-full px-2 py-1.5 border border-slate-300 rounded-lg text-xs font-mono text-right min-h-[38px]"
                          />
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                          {formatRM(it.totalPrice)}
                        </td>
                        <td className="py-2.5 px-3">
                          <select
                            value={it.category}
                            onChange={(e) => handleItemChange(idx, 'category', e.target.value)}
                            className="w-full px-2 py-1.5 border border-slate-300 rounded-lg text-xs bg-white min-h-[38px]"
                          >
                            {availableCategories.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2.5 px-3">
                          <select
                            value={isCustom ? '__CUSTOM__' : it.subcategory}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === '__CUSTOM__') {
                                setCustomSubcategoryRows((prev) => ({ ...prev, [idx]: true }));
                                if (subOptions.includes(it.subcategory)) {
                                  handleItemChange(idx, 'subcategory', '');
                                }
                              } else {
                                setCustomSubcategoryRows((prev) => ({ ...prev, [idx]: false }));
                                handleItemChange(idx, 'subcategory', val);
                              }
                            }}
                            className="w-full px-2 py-1.5 border border-slate-300 rounded-lg text-xs bg-white min-h-[38px]"
                          >
                            {subOptions.map((sub) => (
                              <option key={sub} value={sub}>
                                {sub}
                              </option>
                            ))}
                            <option value="__CUSTOM__">Taip Subkategori Tersuai...</option>
                          </select>
                          {isCustom && (
                            <input
                              type="text"
                              maxLength={60}
                              value={it.subcategory}
                              onChange={(e) => handleItemChange(idx, 'subcategory', e.target.value)}
                              placeholder="Subkategori..."
                              className="w-full mt-1.5 px-2 py-1.5 border border-slate-300 rounded-lg text-xs min-h-[34px]"
                            />
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <button
                            type="button"
                            onClick={() => removeItemRow(idx)}
                            className="p-2 rounded-lg text-red-600 hover:bg-red-50"
                            aria-label="Buang baris"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Totals & Tax Calculation */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="grid grid-cols-2 sm:flex items-center gap-3 sm:gap-4">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Cukai (RM)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={tax}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => setTax(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full sm:w-28 px-2.5 py-2 text-xs border border-slate-300 bg-white rounded-lg font-mono text-right min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Diskaun (RM)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={discount}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => setDiscount(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full sm:w-28 px-2.5 py-2 text-xs border border-slate-300 bg-white rounded-lg font-mono text-right min-h-[44px]"
                  />
                </div>
              </div>

              <div className="text-left sm:text-right space-y-1 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-200">
                <div className="text-xs text-slate-600">
                  Subjumlah Barang: <span className="font-mono font-semibold">{formatRM(subtotal)}</span>
                </div>
                <div className="text-base font-bold text-slate-900">
                  Jumlah Keseluruhan: <span className="font-mono text-emerald-700">{formatRM(grandTotal)}</span>
                </div>
              </div>
            </div>

            {/* Optional Asset Registration Checkbox */}
            <div className="pt-2">
              <label className="flex items-start gap-2.5 cursor-pointer select-none text-xs">
                <input
                  type="checkbox"
                  checked={registerAsAsset}
                  onChange={(e) => setRegisterAsAsset(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 w-4 h-4 shrink-0"
                />
                <span className="text-slate-700 font-medium leading-relaxed">
                  Daftarkan juga item Alatan Elektrik / Elektronik / Perabot sebagai Aset Keluarga rasmi
                </span>
              </label>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal */}
      {showConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 no-print">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 sm:p-6 space-y-4 shadow-xl border border-slate-200 max-h-[90vh] overflow-y-auto">
            <h3 className="font-display text-base font-bold text-slate-900">
              Sahkan Format Resit &amp; Tarikh
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Adakah format resit dan tarikh pembelian (<span className="font-mono font-semibold text-emerald-700">{formatDateMY(purchaseDate)}</span>, format DD/MM/YYYY) dibaca serta disemak dengan betul?
            </p>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs space-y-1.5">
              <div><strong className="text-slate-700">Kedai:</strong> {storeName}</div>
              <div><strong className="text-slate-700">No. Resit:</strong> {receiptNumber || 'Tiada'}</div>
              <div><strong className="text-slate-700">Kaedah Bayaran:</strong> {paymentMethod}</div>
              <div><strong className="text-slate-700">Dibayar Oleh:</strong> {paidByUserId || profile.userId}</div>
              <div><strong className="text-slate-700">Jumlah:</strong> {formatRM(grandTotal)}</div>
              <div><strong className="text-slate-700">Bilangan Item:</strong> {items.length} barang</div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                className="flex-1 sm:flex-none px-4 py-2.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px]"
              >
                Semak Semula
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowConfirmModal(false);
                  handleSaveApprovedReceipt();
                }}
                className="flex-1 sm:flex-none px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm min-h-[44px]"
              >
                Ya, Sahkan &amp; Simpan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
