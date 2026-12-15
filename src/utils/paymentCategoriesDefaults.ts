import type { PaymentMethodBill, PaymentStatus, RecurrenceFrequency } from '../types';

export interface DefaultPaymentCategorySeed {
  code: string;
  name: string;
  sortOrder: number;
  subcategories: string[];
}

export const DEFAULT_PAYMENT_CATEGORIES: DefaultPaymentCategorySeed[] = [
  {
    code: 'A',
    name: 'Bil Utiliti dan Perkhidmatan',
    sortOrder: 1,
    subcategories: [
      'Bil Elektrik',
      'Bil Air',
      'Bil Gas Paip',
      'Bil Pembetungan',
      'Bil Telefon Bimbit',
      'Bil Telefon Rumah',
      'Bil Internet Rumah',
      'Bil Internet Mudah Alih',
      'Bil Televisyen Berbayar',
      'Bil Televisyen / Penstriman',
      'Bil Pengurusan Sisa Pepejal',
      'Bil Pengurusan Kawasan Perumahan',
      'Bil Penyelenggaraan Kondominium',
      'Bil Keselamatan Perumahan',
      'Bil Penapis Air',
      'Bil Penapis Udara',
    ],
  },
  {
    code: 'B',
    name: 'Ansuran dan Pembiayaan',
    sortOrder: 2,
    subcategories: [
      'Ansuran Rumah',
      'Ansuran Tanah',
      'Ansuran Kereta',
      'Ansuran Motosikal',
      'Ansuran Van',
      'Ansuran Lori',
      'Ansuran Perabot',
      'Ansuran Peralatan Elektrik',
      'Ansuran Peralatan Elektronik',
      'Ansuran Telefon Bimbit',
      'Ansuran Tablet',
      'Ansuran Komputer',
      'Ansuran Barangan Rumah',
      'Pembiayaan Peribadi',
      'Pembiayaan Koperasi',
      'Pembiayaan Pendidikan',
      'Bayaran Balik PTPTN',
      'Pembiayaan ASB',
      'Ansuran Kad Kredit',
      'Ansuran BNPL',
      'Ansuran Peralatan Perniagaan',
      'Ansuran Solar',
      'Ansuran Pengubahsuaian Rumah',
      'Ansuran Peralatan Penapis Air',
      'Ansuran Lain-lain',
    ],
  },
  {
    code: 'C',
    name: 'Cukai dan Lesen',
    sortOrder: 3,
    subcategories: [
      'Cukai Taksiran',
      'Cukai Tanah',
      'Cukai Petak',
      'Lesen Kenderaan Motor',
      'Lesen dan Permit Lain',
    ],
  },
  {
    code: 'D',
    name: 'Insurans dan Takaful',
    sortOrder: 4,
    subcategories: [
      'Insurans Kenderaan',
      'Takaful Kenderaan',
      'Insurans Rumah',
      'Takaful Rumah',
      'Insurans Hayat',
      'Takaful Keluarga',
      'Insurans Kemalangan Diri',
      'Insurans Kesihatan',
    ],
  },
  {
    code: 'E',
    name: 'Pendidikan dan Yuran',
    sortOrder: 5,
    subcategories: [
      'Yuran Taska',
      'Yuran Tadika',
      'Yuran Sekolah',
      'Yuran Pengajian',
      'Yuran Transit Sekolah',
      'Yuran Pengangkutan Sekolah',
      'Yuran Aktiviti Pendidikan',
    ],
  },
  {
    code: 'F',
    name: 'Komitmen Berkala Lain',
    sortOrder: 6,
    subcategories: [
      'Yuran Keahlian',
      'Yuran Parkir',
      'Yuran Penyelenggaraan Rumah',
      'Yuran Keselamatan',
      'Bayaran Perkhidmatan Berkala',
      'Komitmen Lain-lain',
    ],
  },
];

export const PAYMENT_STATUS_OPTIONS: PaymentStatus[] = [
  'Belum Bayar',
  'Sudah Bayar',
  'Lewat Bayar',
  'Separa Bayar',
];

export const BILL_PAYMENT_METHOD_OPTIONS: PaymentMethodBill[] = [
  'FPX',
  'DuitNow',
  'Kad Debit',
  'Kad Kredit',
  'Tunai',
  'Pindahan Bank',
  'Lain-lain',
];

export const RECURRENCE_FREQUENCY_OPTIONS: RecurrenceFrequency[] = [
  'Mingguan',
  'Bulanan',
  'Setiap 3 Bulan',
  'Setiap 6 Bulan',
  'Tahunan',
  'Tersuai',
];

export const INSTALLMENT_CATEGORY_NAME = 'Ansuran dan Pembiayaan';
