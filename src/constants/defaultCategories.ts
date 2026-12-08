export interface DefaultCategorySeed {
  name: string;
  code: string;
  description: string;
  icon: string;
  subcategories: string[];
  sortOrder: number;
}

export const DEFAULT_CATEGORIES: DefaultCategorySeed[] = [
  {
    name: 'Alatan Elektrik',
    code: 'ALATAN_ELEKTRIK',
    description: 'Peralatan elektrik utama kediaman.',
    icon: 'Zap',
    subcategories: ['Peti sejuk', 'Mesin basuh', 'Penghawa dingin', 'Kipas', 'Pemanas air', 'Lain-lain'],
    sortOrder: 1,
  },
  {
    name: 'Alatan Elektronik',
    code: 'ALATAN_ELEKTRONIK',
    description: 'Peranti digital, komputer dan hiburan keluarga.',
    icon: 'Monitor',
    subcategories: ['Televisyen', 'Komputer', 'Komputer riba', 'Router', 'Printer', 'Lain-lain'],
    sortOrder: 2,
  },
  {
    name: 'Alat Ganti Kereta',
    code: 'ALAT_GANTI_KERETA',
    description: 'Komponen dan alat ganti kenderaan kereta.',
    icon: 'Car',
    subcategories: ['Tayar', 'Bateri', 'Minyak enjin', 'Brake pad', 'Penapis minyak', 'Lain-lain'],
    sortOrder: 3,
  },
  {
    name: 'Alat Ganti Motosikal',
    code: 'ALAT_GANTI_MOTOSIKAL',
    description: 'Komponen dan alat ganti motosikal.',
    icon: 'Bike',
    subcategories: ['Minyak hitam', 'Rantai', 'Tayar', 'Bateri', 'Palam pencucuh', 'Lain-lain'],
    sortOrder: 4,
  },
  {
    name: 'Sayur-sayuran',
    code: 'SAYUR_SAYURAN',
    description: 'Sayur-sayuran segar dan keperluan masakan.',
    icon: 'Salad',
    subcategories: ['Sayur berdaun', 'Sayur berbuah', 'Ubi-ubian', 'Sayur akar', 'Lain-lain'],
    sortOrder: 5,
  },
  {
    name: 'Buah-buahan',
    code: 'BUAH_BUAHAN',
    description: 'Buah-buahan tempatan dan import.',
    icon: 'Apple',
    subcategories: ['Buah tempatan', 'Buah import', 'Buah bermusim', 'Lain-lain'],
    sortOrder: 6,
  },
  {
    name: 'Barangan Dapur',
    code: 'BARANGAN_DAPUR',
    description: 'Barang keperluan dapur dan bahan mentah masakan.',
    icon: 'ShoppingBag',
    subcategories: ['Beras', 'Minyak masak', 'Tepung', 'Gula', 'Rempah ratus', 'Susu', 'Lain-lain'],
    sortOrder: 7,
  },
  {
    name: 'Alatan Mandian',
    code: 'ALATAN_MANDIAN',
    description: 'Kelengkapan kebersihan diri dan mandian.',
    icon: 'Sparkles',
    subcategories: ['Sabun mandi', 'Syampu', 'Ubat gigi', 'Pencuci muka', 'Tuala', 'Lain-lain'],
    sortOrder: 8,
  },
  {
    name: 'Barang Keperluan Rumah',
    code: 'BARANG_KEPERLUAN_RUMAH',
    description: 'Barangan guna habis keperluan kediaman.',
    icon: 'Home',
    subcategories: ['Detergen', 'Tisu', 'Pencuci lantai', 'Mentol lampu', 'Bateri', 'Lain-lain'],
    sortOrder: 9,
  },
  {
    name: 'LPG / Tong Gas',
    code: 'LPG_TONG_GAS',
    description: 'Tong gas memasak LPG, regulator dan kelengkapan.',
    icon: 'Flame',
    subcategories: ['Tong gas 14kg', 'Tong gas 12kg', 'Tong gas kecil', 'Regulator dan hos', 'Lain-lain'],
    sortOrder: 10,
  },
  {
    name: 'Perabot',
    code: 'PERABOT',
    description: 'Perabot dan kelengkapan perhiasan rumah.',
    icon: 'Armchair',
    subcategories: ['Meja', 'Kerusi', 'Katil', 'Almari', 'Rak buku', 'Lain-lain'],
    sortOrder: 11,
  },
  {
    name: 'Peralatan Kebersihan',
    code: 'PERALATAN_KEBERSIHAN',
    description: 'Alat dan perkakas untuk mengemas rumah.',
    icon: 'Brush',
    subcategories: ['Penyapu', 'Mop', 'Kain pengelap', 'Bakul sampah', 'Pencakar', 'Lain-lain'],
    sortOrder: 12,
  },
  {
    name: 'Penyelenggaraan dan Servis',
    code: 'PENYELENGGARAAN_DAN_SERVIS',
    description: 'Kos perkhidmatan penyelenggaraan dan baik pulih.',
    icon: 'Wrench',
    subcategories: ['Servis penghawa dingin', 'Servis kereta', 'Baiki paip', 'Pendawaian elektrik', 'Lain-lain'],
    sortOrder: 13,
  },
  {
    name: 'Lain-lain',
    code: 'LAIN_LAIN',
    description: 'Perbelanjaan atau barang pelbagai.',
    icon: 'Package',
    subcategories: ['Am', 'Pelbagai', 'Lain-lain'],
    sortOrder: 14,
  },
];
