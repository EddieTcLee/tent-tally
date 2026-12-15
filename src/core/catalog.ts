/** Item presets (built-in typical sizes and brand products) and the campsite database. */
import type { CampData, CatalogApi, CatalogEntry, ItemKind, ItemPreset, ItemShape, TarpShape, TentShape } from '../api';

export const KIND_LABELS: Record<ItemKind, string> = {
  tent: '帳篷',
  tarp: '天幕',
  car: '車輛',
  table: '桌子',
  chair: '椅子',
  person: '人物',
};

export const SHAPE_LABELS: Record<string, string> = {
  dome: '圓頂帳',
  tunnel: '隧道帳',
  tworoom: '一房一廳',
  cabin: '屋型帳',
  bell: '鐘型帳',
  tipi: '金字塔帳',
  hexa: '六角天幕',
  rect: '方形天幕',
  sedan: '轎車',
  suv: '休旅車',
  van: '廂型車',
} satisfies Record<Exclude<ItemShape, ''>, string>;

/** Muted default colour per kind (0xRRGGBB). */
const KIND_COLORS: Record<ItemKind, number> = {
  tent: 0x6f8f72, // sage
  tarp: 0xc8b48c, // sand
  car: 0x7b8794, // slate
  table: 0x9c7b5c, // oak
  chair: 0x5e6b78, // charcoal blue
  person: 0xc98a62, // terracotta, stands out as the scale reference
};

function generic(kind: ItemKind, shape: ItemShape, name: string, l: number, w: number, h: number): ItemPreset {
  return { kind, shape, name, l, w, h, color: KIND_COLORS[kind], generic: true };
}

const GENERIC_PRESETS: readonly ItemPreset[] = [
  generic('tent', 'dome', '圓頂帳（3–4 人）', 2.7, 2.7, 1.7),
  generic('tent', 'dome', '圓頂帳（大）', 3.0, 3.0, 1.85),
  generic('tent', 'dome', '小型帳（1–2 人）', 2.1, 1.3, 1.05),
  generic('tent', 'tunnel', '隧道帳', 5.2, 3.0, 2.0),
  generic('tent', 'tworoom', '一房一廳', 5.6, 3.4, 2.1),
  generic('tent', 'cabin', '屋型帳', 3.0, 3.0, 2.1),
  generic('tent', 'bell', '鐘型帳 4 m', 4.0, 4.0, 2.5),
  generic('tent', 'tipi', '金字塔帳', 4.2, 4.2, 2.6),
  generic('tarp', 'hexa', '六角天幕', 5.7, 5.0, 2.8),
  generic('tarp', 'rect', '方形天幕 4×4', 4.0, 4.0, 2.4),
  generic('tarp', 'rect', '方形天幕 5×5', 5.0, 5.0, 2.6),
  generic('car', 'sedan', '轎車', 4.7, 1.8, 1.45),
  generic('car', 'suv', '休旅車', 4.7, 1.85, 1.7),
  generic('car', 'van', '廂型車', 5.0, 1.95, 1.95),
  generic('table', '', '摺疊桌', 1.2, 0.6, 0.7),
  generic('chair', '', '露營椅', 0.6, 0.55, 0.8),
  generic('person', '', '人（比例參考）', 0.5, 0.35, 1.7),
];

export const genericPresets: CatalogApi['genericPresets'] = (kind) =>
  GENERIC_PRESETS.filter((p) => p.kind === kind).map((p) => ({ ...p }));

const TENT_SHAPES: Record<string, TentShape> = {
  dome: 'dome',
  'dome-vestibule': 'tworoom',
  'two-room': 'tworoom',
  tunnel: 'tunnel',
  bell: 'bell',
  tipi: 'tipi',
};

/** A brand product as a preset: centimetres become metres and the file's shape words become ours. */
export function presetFromEntry(entry: CatalogEntry): ItemPreset {
  const shape: ItemShape =
    entry.kind === 'tent'
      ? (TENT_SHAPES[entry.shape] ?? 'cabin')
      : ((entry.shape === 'hexa-tarp' ? 'hexa' : 'rect') satisfies TarpShape);
  const preset: ItemPreset = {
    kind: entry.kind,
    shape,
    name: `${entry.brand} ${entry.nameZh || entry.model}`,
    l: entry.lengthCm / 100,
    w: entry.widthCm / 100,
    h: entry.heightCm / 100,
    color: KIND_COLORS[entry.kind],
    generic: false,
    catalogId: entry.id,
    brand: entry.brand,
    sourceUrl: entry.sourceUrl,
  };
  if (entry.capacity) preset.capacity = entry.capacity;
  return preset;
}

const dataUrl = (file: string) => `${import.meta.env.BASE_URL}data/${file}`;

let brandPresets: Promise<ItemPreset[]> | undefined;
let camps: Promise<CampData> | undefined;

export const loadBrandPresets: CatalogApi['loadBrandPresets'] = () =>
  (brandPresets ??= fetchJson(dataUrl('tents.json'))
    .then((file) => readCatalogEntries(file).map(presetFromEntry))
    .catch(() => []));

export const loadCamps: CatalogApi['loadCamps'] = () => {
  if (!camps) {
    camps = fetchJson(dataUrl('campsites.json')).then((data) => {
      if (!isCampData(data)) throw new Error('營區資料格式不正確（campsites.json）');
      return data;
    });
    // Forget a failure so a later call can retry.
    camps.catch(() => {
      camps = undefined;
    });
  }
  return camps;
};

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`無法載入 ${url}（HTTP ${res.status}）`);
  return res.json();
}

/** The usable entries of a tents.json file; [] when the file itself is malformed. */
function readCatalogEntries(file: unknown): CatalogEntry[] {
  const items = (file as { items?: unknown } | null)?.items;
  return Array.isArray(items) ? items.filter(isCatalogEntry) : [];
}

function isCatalogEntry(v: unknown): v is CatalogEntry {
  const e = v as Partial<CatalogEntry> | null;
  return (
    typeof e === 'object' &&
    e !== null &&
    (e.kind === 'tent' || e.kind === 'tarp') &&
    typeof e.id === 'string' &&
    typeof e.brand === 'string' &&
    typeof e.model === 'string' &&
    typeof e.shape === 'string' &&
    typeof e.sourceUrl === 'string' &&
    isOptionalString(e.nameZh) &&
    isOptionalString(e.capacity) &&
    [e.lengthCm, e.widthCm, e.heightCm].every((cm) => typeof cm === 'number' && cm > 0 && cm < 10_000)
  );
}

function isOptionalString(v: unknown): boolean {
  return v === undefined || v === null || typeof v === 'string';
}

function isCampData(v: unknown): v is CampData {
  const d = v as Partial<CampData> | null;
  return typeof d === 'object' && d !== null && Array.isArray(d.camps) && typeof d.updatedAt === 'string';
}
