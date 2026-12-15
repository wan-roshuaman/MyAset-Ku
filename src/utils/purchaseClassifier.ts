import type { Category } from '../types';

export const PAYMENT_METHOD_OPTIONS = [
  'Tunai',
  'Pemindahan Bank / FPX',
  'Kad Debit / Kredit',
  'Dompet Digital (e-Wallet)',
  'Ansuran',
  'Lain-lain',
] as const;

interface CategoryKeywordRule {
  categoryCode: string;
  categoryKeywords: string[];
  subcategoryRules: Array<{
    subcategory: string;
    keywords: string[];
  }>;
  fallbackSubcategory: string;
}

const CLASSIFICATION_RULES: CategoryKeywordRule[] = [
  {
    categoryCode: 'ALAT_GANTI_MOTOSIKAL',
    categoryKeywords: [
      'moto',
      'motosikal',
      'scooter',
      'skuter',
      'kapcai',
      'belting',
      'v-belt',
      'tps',
      'roller',
      'pulley',
      'clutch',
      'sprocket',
      'rantai',
      'minyak hitam',
      '4t',
      '2t',
      'palam pencucuh',
      'spark plug',
      'yamaha',
      'honda rs',
      'modenas',
      'wmoto',
      'sym',
      'rt3',
      'nvx',
      'y15',
      'y16',
      'vario',
      'visor',
      'helmet',
    ],
    subcategoryRules: [
      { subcategory: 'Minyak hitam', keywords: ['minyak hitam', '4t', '2t', 'engine oil moto', 'pelincir moto'] },
      { subcategory: 'Rantai', keywords: ['rantai', 'sprocket', 'belting', 'belt', 'v-belt', 'roller', 'pulley', 'clutch'] },
      { subcategory: 'Tayar', keywords: ['tayar', 'tubeless', 'tiub', 'valve'] },
      { subcategory: 'Bateri', keywords: ['bateri', 'battery', 'yuasa'] },
      { subcategory: 'Palam pencucuh', keywords: ['palam pencucuh', 'spark plug', 'plug', 'tps', 'sensor', 'injector', 'coil'] },
    ],
    fallbackSubcategory: 'Lain-lain',
  },
  {
    categoryCode: 'ALAT_GANTI_KERETA',
    categoryKeywords: [
      'kereta',
      'car',
      'myvi',
      'axia',
      'bezza',
      'alza',
      'ativa',
      'aruz',
      'saga',
      'persona',
      'x50',
      'x70',
      'civic',
      'city',
      'vios',
      'brake pad',
      'brake',
      'brek',
      'wiper',
      'penapis minyak',
      'oil filter',
      'air filter',
      'atf',
      'gearbox',
      'coolant',
      'absorber',
      'radiator',
      'alternator',
      'alignment',
      'balancing',
    ],
    subcategoryRules: [
      { subcategory: 'Tayar', keywords: ['tayar', 'rim', 'balancing', 'alignment'] },
      { subcategory: 'Bateri', keywords: ['bateri', 'battery', 'amaron', 'century'] },
      { subcategory: 'Minyak enjin', keywords: ['minyak enjin', 'minyak hitam', 'atf', 'coolant', 'engine oil', 'synthetic', 'castrol', 'petronas syntium', 'shell helix'] },
      { subcategory: 'Brake pad', keywords: ['brake', 'brek', 'disc', 'caliper'] },
      { subcategory: 'Penapis minyak', keywords: ['penapis minyak', 'oil filter', 'air filter', 'cabin filter', 'filter'] },
    ],
    fallbackSubcategory: 'Lain-lain',
  },
  {
    categoryCode: 'PENYELENGGARAAN_DAN_SERVIS',
    categoryKeywords: [
      'servis',
      'penyelenggaraan',
      'baik pulih',
      'baiki',
      'repair',
      'upah',
      'bengkel',
      'tukang',
      'paip',
      'plumbing',
      'pendawaian',
      'wiring',
      'cuci aircond',
      'topup gas aircond',
      'inspection',
      'overhaul',
      'tuning',
    ],
    subcategoryRules: [
      { subcategory: 'Servis penghawa dingin', keywords: ['aircond', 'penghawa dingin', 'compressor', 'chemical wash'] },
      { subcategory: 'Servis kereta', keywords: ['kereta', 'bengkel', 'moto', 'motosikal', 'tuning', 'overhaul', 'servis'] },
      { subcategory: 'Baiki paip', keywords: ['paip', 'sinki', 'tandas', 'bocor', 'plumbing', 'tangki air'] },
      { subcategory: 'Pendawaian elektrik', keywords: ['pendawaian', 'wiring', 'suis', 'soket', 'db box', 'mcb', 'elektrik'] },
    ],
    fallbackSubcategory: 'Lain-lain',
  },
  {
    categoryCode: 'LPG_TONG_GAS',
    categoryKeywords: ['tong gas', 'gas memasak', 'lpg', 'petronas gas', 'mira gas', 'regulator gas', 'hos gas'],
    subcategoryRules: [
      { subcategory: 'Tong gas 14kg', keywords: ['14kg', '14 kg', 'besar'] },
      { subcategory: 'Tong gas 12kg', keywords: ['12kg', '12 kg'] },
      { subcategory: 'Tong gas kecil', keywords: ['kecil', 'butane', 'camping'] },
      { subcategory: 'Regulator dan hos', keywords: ['regulator', 'hos', 'kepala gas', 'klip'] },
    ],
    fallbackSubcategory: 'Tong gas 14kg',
  },
  {
    categoryCode: 'ALATAN_ELEKTRIK',
    categoryKeywords: [
      'peti sejuk',
      'fridge',
      'freezer',
      'mesin basuh',
      'washing machine',
      'dryer',
      'penghawa dingin',
      'aircond',
      'air cond',
      'kipas',
      'fan',
      'pemanas air',
      'water heater',
      'periuk nasi',
      'rice cooker',
      'blender',
      'pengisar',
      'cerek',
      'kettle',
      'seterika',
      'iron',
      'oven',
      'ketuhar',
      'microwave',
      'air fryer',
      'vacuum',
      'vakum',
      'penapis air',
      'coway',
      'cuckoo',
      'hood',
      'dapur induksi',
    ],
    subcategoryRules: [
      { subcategory: 'Peti sejuk', keywords: ['peti sejuk', 'peti ais', 'fridge', 'freezer'] },
      { subcategory: 'Mesin basuh', keywords: ['mesin basuh', 'washing machine', 'dryer'] },
      { subcategory: 'Penghawa dingin', keywords: ['penghawa dingin', 'aircond', 'air cond'] },
      { subcategory: 'Kipas', keywords: ['kipas', 'fan'] },
      { subcategory: 'Pemanas air', keywords: ['pemanas air', 'water heater', 'shower heater'] },
    ],
    fallbackSubcategory: 'Lain-lain',
  },
  {
    categoryCode: 'ALATAN_ELEKTRONIK',
    categoryKeywords: [
      'tv',
      'televisyen',
      'smart tv',
      'komputer',
      'pc',
      'desktop',
      'komputer riba',
      'laptop',
      'macbook',
      'router',
      'modem',
      'wifi',
      'mesh',
      'printer',
      'pencetak',
      'dakwat',
      'ink',
      'toner',
      'telefon',
      'phone',
      'smartphone',
      'tablet',
      'ipad',
      'monitor',
      'mouse',
      'tetikus',
      'keyboard',
      'papan kekunci',
      'speaker',
      'earphone',
      'headphone',
      'powerbank',
      'ssd',
      'pendrive',
      'kamera',
      'cctv',
      'charger',
      'kabel usb',
      'hdmi',
    ],
    subcategoryRules: [
      { subcategory: 'Televisyen', keywords: ['tv', 'televisyen', 'android tv', 'google tv'] },
      { subcategory: 'Komputer riba', keywords: ['komputer riba', 'laptop', 'macbook', 'notebook'] },
      { subcategory: 'Komputer', keywords: ['komputer', 'desktop', 'pc', 'monitor', 'mouse', 'keyboard', 'ssd'] },
      { subcategory: 'Router', keywords: ['router', 'modem', 'wifi', 'mesh', 'unifi'] },
      { subcategory: 'Printer', keywords: ['printer', 'pencetak', 'toner', 'ink', 'dakwat', 'cartridge'] },
    ],
    fallbackSubcategory: 'Lain-lain',
  },
  {
    categoryCode: 'SAYUR_SAYURAN',
    categoryKeywords: [
      'sayur',
      'bayam',
      'kangkung',
      'sawi',
      'kobis',
      'kubis',
      'salad',
      'pak choy',
      'kailan',
      'ulam',
      'daun',
      'tomato',
      'timun',
      'terung',
      'bendi',
      'petola',
      'peria',
      'labu',
      'cili',
      'lada',
      'kacang panjang',
      'buncis',
      'jagung',
      'ubi',
      'kentang',
      'keledek',
      'keladi',
      'bawang',
      'halia',
      'kunyit',
      'lengkuas',
      'serai',
      'lobak',
      'carrot',
      'tauge',
      'cendawan',
    ],
    subcategoryRules: [
      { subcategory: 'Sayur berdaun', keywords: ['bayam', 'kangkung', 'sawi', 'kobis', 'kubis', 'salad', 'pak choy', 'kailan', 'daun', 'ulam'] },
      { subcategory: 'Sayur berbuah', keywords: ['tomato', 'timun', 'terung', 'bendi', 'petola', 'peria', 'labu', 'cili', 'lada', 'kacang', 'jagung'] },
      { subcategory: 'Ubi-ubian', keywords: ['ubi', 'kentang', 'keledek', 'keladi', 'sengkuang'] },
      { subcategory: 'Sayur akar', keywords: ['lobak', 'carrot', 'bawang', 'halia', 'kunyit', 'lengkuas', 'radish'] },
    ],
    fallbackSubcategory: 'Lain-lain',
  },
  {
    categoryCode: 'BUAH_BUAHAN',
    categoryKeywords: [
      'buah',
      'pisang',
      'betik',
      'nanas',
      'tembikai',
      'jambu',
      'belimbing',
      'nangka',
      'cempedak',
      'kelapa',
      'epal',
      'apple',
      'oren',
      'orange',
      'anggur',
      'grape',
      'pear',
      'kiwi',
      'strawberi',
      'beri',
      'kurma',
      'lemon',
      'durian',
      'rambutan',
      'mangga',
      'manggis',
      'langsat',
      'dokong',
      'mata kucing',
      'laici',
      'delima',
      'limau',
    ],
    subcategoryRules: [
      { subcategory: 'Buah tempatan', keywords: ['pisang', 'betik', 'nanas', 'tembikai', 'jambu', 'belimbing', 'nangka', 'kelapa', 'limau'] },
      { subcategory: 'Buah import', keywords: ['epal', 'apple', 'oren', 'orange', 'anggur', 'pear', 'kiwi', 'strawberi', 'lemon', 'kurma', 'delima'] },
      { subcategory: 'Buah bermusim', keywords: ['durian', 'rambutan', 'mangga', 'manggis', 'langsat', 'dokong', 'cempedak'] },
    ],
    fallbackSubcategory: 'Lain-lain',
  },
  {
    categoryCode: 'BARANGAN_DAPUR',
    categoryKeywords: [
      'beras',
      'minyak masak',
      'tepung',
      'gula',
      'garam',
      'rempah',
      'serbuk kari',
      'kunyit serbuk',
      'kicap',
      'sos',
      'susu',
      'santan',
      'telur',
      'roti',
      'ayam',
      'ikan',
      'daging',
      'udang',
      'sotong',
      'mee',
      'mi ',
      'bihun',
      'kuey teow',
      'spaghetti',
      'kopi',
      'teh',
      'milo',
      'nescafe',
      'biskut',
      'snek',
      'coklat',
      'mentega',
      'marjerin',
      'keju',
      'cheese',
      'air mineral',
      'minuman',
      'asam jawa',
      'belacan',
      'ikan bilis',
      'tauhu',
      'tempe',
    ],
    subcategoryRules: [
      { subcategory: 'Beras', keywords: ['beras', 'basmati', 'pulut', 'wangi'] },
      { subcategory: 'Minyak masak', keywords: ['minyak masak', 'minyak jagung', 'minyak zaitun', 'olive oil'] },
      { subcategory: 'Tepung', keywords: ['tepung', 'gandum', 'jagung'] },
      { subcategory: 'Gula', keywords: ['gula', 'perang', 'stevia', 'madu'] },
      { subcategory: 'Rempah ratus', keywords: ['rempah', 'kari', 'kurma', 'sup', 'kayu manis', 'cengkih', 'lada hitam', 'sos', 'kicap', 'garam'] },
      { subcategory: 'Susu', keywords: ['susu', 'krimer', 'santan', 'yogurt'] },
    ],
    fallbackSubcategory: 'Lain-lain',
  },
  {
    categoryCode: 'ALATAN_MANDIAN',
    categoryKeywords: [
      'sabun mandi',
      'mandian',
      'shower',
      'body wash',
      'syampu',
      'shampoo',
      'perapi',
      'conditioner',
      'ubat gigi',
      'toothpaste',
      'berus gigi',
      'pencuci muka',
      'cleanser',
      'tuala',
      'towel',
      'deodorant',
      'bedak',
      'pencukur',
      'shaver',
    ],
    subcategoryRules: [
      { subcategory: 'Sabun mandi', keywords: ['sabun mandi', 'body wash', 'shower', 'mandian'] },
      { subcategory: 'Syampu', keywords: ['syampu', 'shampoo', 'conditioner', 'perapi'] },
      { subcategory: 'Ubat gigi', keywords: ['ubat gigi', 'toothpaste', 'berus gigi', 'colgate', 'darlie'] },
      { subcategory: 'Pencuci muka', keywords: ['pencuci muka', 'cleanser', 'facial', 'skincare'] },
      { subcategory: 'Tuala', keywords: ['tuala', 'towel'] },
    ],
    fallbackSubcategory: 'Lain-lain',
  },
  {
    categoryCode: 'BARANG_KEPERLUAN_RUMAH',
    categoryKeywords: [
      'detergen',
      'sabun basuh',
      'pelembut kain',
      'softlan',
      'clorox',
      'peluntur',
      'pencuci pinggan',
      'sunlight',
      'tisu',
      'tissue',
      'kitchen towel',
      'pencuci lantai',
      'dettol',
      'febreze',
      'pewangi',
      'mentol',
      'lampu led',
      'bulb',
      'bateri aa',
      'bateri aaa',
      'plastik sampah',
      'aluminium foil',
      'cling wrap',
      'lilin',
      'ubat nyamuk',
      'ridsect',
      'penyegar udara',
    ],
    subcategoryRules: [
      { subcategory: 'Detergen', keywords: ['detergen', 'sabun basuh', 'pelembut', 'softlan', 'dynamo', 'breeze', 'top', 'pencuci pinggan', 'sunlight'] },
      { subcategory: 'Tisu', keywords: ['tisu', 'tissue', 'napkin', 'kitchen towel'] },
      { subcategory: 'Pencuci lantai', keywords: ['pencuci lantai', 'dettol', 'clorox', 'ajax', 'lantai', 'tandas'] },
      { subcategory: 'Mentol lampu', keywords: ['mentol', 'lampu', 'bulb', 'led'] },
      { subcategory: 'Bateri', keywords: ['bateri', 'energizer', 'alkaline', 'aa', 'aaa'] },
    ],
    fallbackSubcategory: 'Lain-lain',
  },
  {
    categoryCode: 'PERABOT',
    categoryKeywords: [
      'meja',
      'table',
      'kerusi',
      'chair',
      'sofa',
      'katil',
      'bed',
      'tilam',
      'mattress',
      'bantal',
      'pillow',
      'almari',
      'wardrobe',
      'kabinet',
      'cabinet',
      'rak',
      'shelf',
      'cermin',
      'langsir',
      'karpet',
      'permaidani',
    ],
    subcategoryRules: [
      { subcategory: 'Meja', keywords: ['meja', 'table', 'desk'] },
      { subcategory: 'Kerusi', keywords: ['kerusi', 'chair', 'sofa', 'bangku'] },
      { subcategory: 'Katil', keywords: ['katil', 'tilam', 'bantal', 'cadar', 'mattress'] },
      { subcategory: 'Almari', keywords: ['almari', 'kabinet', 'wardrobe'] },
      { subcategory: 'Rak buku', keywords: ['rak', 'shelf'] },
    ],
    fallbackSubcategory: 'Lain-lain',
  },
  {
    categoryCode: 'PERALATAN_KEBERSIHAN',
    categoryKeywords: [
      'penyapu',
      'broom',
      'mop',
      'kain pengelap',
      'kain lap',
      'microfiber',
      'span',
      'sponge',
      'bakul sampah',
      'tong sampah',
      'dustbin',
      'pencakar',
      'skop sampah',
      'dustpan',
      'berus',
      'baldi',
      'penyembur',
    ],
    subcategoryRules: [
      { subcategory: 'Penyapu', keywords: ['penyapu', 'broom'] },
      { subcategory: 'Mop', keywords: ['mop', 'baldi mop'] },
      { subcategory: 'Kain pengelap', keywords: ['kain', 'lap', 'microfiber', 'towel dapur', 'span'] },
      { subcategory: 'Bakul sampah', keywords: ['bakul sampah', 'tong sampah', 'dustbin'] },
      { subcategory: 'Pencakar', keywords: ['pencakar', 'skop sampah', 'dustpan'] },
    ],
    fallbackSubcategory: 'Lain-lain',
  },
];

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s/-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function scoreKeywordMatch(haystack: string, keyword: string): number {
  const cleanKey = keyword.trim().toLowerCase();
  if (!cleanKey || !haystack.includes(cleanKey)) return 0;
  // Exact word boundary or multi-word phrase gets slightly higher weight
  const escaped = cleanKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const wordRegex = new RegExp(`(^|\\s)${escaped}(\\s|$)`, 'i');
  return wordRegex.test(haystack) ? cleanKey.length + 4 : cleanKey.length;
}

export function suggestSubcategoryForCategory(itemName: string, category?: Category): string {
  if (!category) return 'Am';
  const text = normalizeText(itemName);
  const subs = category.subcategories || [];

  if (text.length >= 2) {
    // 1. Direct match against category's own subcategories
    let bestDirect = '';
    let bestDirectScore = 0;
    for (const sub of subs) {
      const score = scoreKeywordMatch(text, sub);
      if (score > bestDirectScore) {
        bestDirectScore = score;
        bestDirect = sub;
      }
    }
    if (bestDirect) return bestDirect;

    // 2. Keyword rule match for this category code
    const rule = CLASSIFICATION_RULES.find(
      (r) => r.categoryCode === category.code.toUpperCase() || category.name.toLowerCase().includes(r.categoryCode.replace(/_/g, ' ').toLowerCase())
    );
    if (rule) {
      let bestRuleSub = '';
      let bestRuleScore = 0;
      for (const subRule of rule.subcategoryRules) {
        for (const kw of subRule.keywords) {
          const score = scoreKeywordMatch(text, kw);
          if (score > bestRuleScore) {
            bestRuleScore = score;
            bestRuleSub = subRule.subcategory;
          }
        }
      }
      if (bestRuleSub) {
        const matchedExisting = subs.find((s) => s.toLowerCase() === bestRuleSub.toLowerCase());
        return matchedExisting || bestRuleSub;
      }
      const fallbackMatched = subs.find((s) => s.toLowerCase() === rule.fallbackSubcategory.toLowerCase());
      if (fallbackMatched) return fallbackMatched;
    }
  }

  return subs[0] || 'Am';
}

export function suggestCategoryAndSubcategory(
  itemName: string,
  categories: Category[],
  preferredCategoryId?: string
): {
  categoryId: string;
  categoryName: string;
  subcategory: string;
  matched: boolean;
} {
  const activeCategories = categories.filter((c) => !c.isArchived);
  const pool = activeCategories.length > 0 ? activeCategories : categories;
  const fallbackCat =
    (preferredCategoryId ? pool.find((c) => c.id === preferredCategoryId) : undefined) ||
    pool.find((c) => c.code === 'LAIN_LAIN') ||
    pool[0];

  const text = normalizeText(itemName);
  if (!text || text.length < 2 || pool.length === 0) {
    return {
      categoryId: fallbackCat?.id || '',
      categoryName: fallbackCat?.name || 'Lain-lain',
      subcategory: suggestSubcategoryForCategory(itemName, fallbackCat),
      matched: false,
    };
  }

  // 1. Score direct match against existing family category names & subcategories
  let bestCat: Category | undefined;
  let bestSub = '';
  let bestScore = 0;

  for (const cat of pool) {
    let catScore = scoreKeywordMatch(text, cat.name);
    let candidateSub = '';
    for (const sub of cat.subcategories || []) {
      if (sub.toLowerCase() === 'lain-lain' || sub.toLowerCase() === 'am') continue;
      const subScore = scoreKeywordMatch(text, sub);
      if (subScore > 0 && subScore + 6 > catScore) {
        catScore = subScore + 6;
        candidateSub = sub;
      }
    }
    if (catScore > bestScore) {
      bestScore = catScore;
      bestCat = cat;
      bestSub = candidateSub;
    }
  }

  // 2. Score against BM/EN keyword rules
  for (const rule of CLASSIFICATION_RULES) {
    const cat = pool.find((c) => c.code.toUpperCase() === rule.categoryCode);
    if (!cat) continue;

    let ruleTopScore = 0;
    let ruleSub = '';

    for (const kw of rule.categoryKeywords) {
      const s = scoreKeywordMatch(text, kw);
      if (s > ruleTopScore) {
        ruleTopScore = s;
      }
    }

    for (const subRule of rule.subcategoryRules) {
      for (const kw of subRule.keywords) {
        const s = scoreKeywordMatch(text, kw);
        if (s > 0 && s + 3 > ruleTopScore) {
          ruleTopScore = s + 3;
          ruleSub = subRule.subcategory;
        } else if (s > 0 && !ruleSub) {
          ruleSub = subRule.subcategory;
        }
      }
    }

    if (ruleTopScore > bestScore) {
      bestScore = ruleTopScore;
      bestCat = cat;
      const existingSub = (cat.subcategories || []).find(
        (s) => s.toLowerCase() === ruleSub.toLowerCase()
      );
      bestSub = existingSub || ruleSub || suggestSubcategoryForCategory(itemName, cat);
    }
  }

  if (bestCat && bestScore > 0) {
    return {
      categoryId: bestCat.id,
      categoryName: bestCat.name,
      subcategory: bestSub || suggestSubcategoryForCategory(itemName, bestCat),
      matched: true,
    };
  }

  return {
    categoryId: fallbackCat?.id || '',
    categoryName: fallbackCat?.name || 'Lain-lain',
    subcategory: suggestSubcategoryForCategory(itemName, fallbackCat),
    matched: false,
  };
}
