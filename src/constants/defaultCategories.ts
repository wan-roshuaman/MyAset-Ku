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
    name: 'Elektrik',
    code: 'ELEKTRIK',
    description: 'Peralatan elektrik utama kediaman.',
    icon: 'Zap',
    subcategories: ['Peti sejuk', 'Mesin basuh', 'Kipas', 'Air conditioner', 'Water heater'],
    sortOrder: 1,
  },
  {
    name: 'Elektronik',
    code: 'ELEKTRONIK',
    description: 'Peranti digital, komputer dan rangkaian keluarga.',
    icon: 'Monitor',
    subcategories: ['Televisyen', 'Komputer', 'Laptop', 'Router', 'Printer'],
    sortOrder: 2,
  },
  {
    name: 'Kenderaan',
    code: 'KENDERAAN',
    description: 'Kereta keluarga serta komponen penyelenggaraan.',
    icon: 'Car',
    subcategories: ['Kereta', 'Bateri', 'Tayar', 'Minyak enjin', 'Alat ganti'],
    sortOrder: 3,
  },
  {
    name: 'Motosikal',
    code: 'MOTOSIKAL',
    description: 'Motosikal dan alat ganti berkala.',
    icon: 'Bike',
    subcategories: ['Minyak hitam', 'Rantai', 'Tayar', 'Bateri', 'Alat ganti'],
    sortOrder: 4,
  },
  {
    name: 'Gas',
    code: 'GAS',
    description: 'Tong gas memasak LPG, regulator dan hos.',
    icon: 'Flame',
    subcategories: ['Tong gas', 'Regulator', 'Hos gas'],
    sortOrder: 5,
  },
  {
    name: 'Peralatan Rumah',
    code: 'RUMAH',
    description: 'Kelengkapan asas dan peralatan dapur rumah.',
    icon: 'Home',
    subcategories: ['Pam air', 'Penapis air', 'Peralatan dapur'],
    sortOrder: 6,
  },
];
