/** Shared data schema: produced by the crawler, consumed by the web app. All lengths are metres. */

/** One usable footprint. `w` is always the shorter side. */
export interface Dim {
  w: number;
  l: number;
  /** Clear height (roofed pitches), when the source states it. */
  h?: number;
  /** What this footprint is for when a pitch lists several, e.g. "主帳" / "客廳帳" / "全區". */
  label?: string;
  /** The footprint is the whole area shared by all pitches in the zone, not one pitch. */
  whole?: boolean;
}

export type SurfaceType = 'grass' | 'gravel' | 'deck' | 'concrete' | 'mixed' | 'other';

/** pitch = bring your own tent; furnished = tent/cabin provided, so no layout planning applies. */
export type ZoneKind = 'pitch' | 'furnished';

export interface Zone {
  id: string;
  name: string;
  /** Surface wording exactly as published. */
  surface: string;
  surfaceType: SurfaceType;
  roofed: boolean;
  kind: ZoneKind;
  /** Size wording exactly as published; kept even when it cannot be parsed. */
  sizeRaw: string;
  /** Parsed footprints. Empty when the source gives no usable numbers. */
  dims: Dim[];
  count: number | null;
  /** Counting unit as published: 帳 / 區 / 間 / 棟 … */
  unit: string | null;
}

export interface Camp {
  id: string;
  source: 'easycamp';
  name: string;
  city: string;
  district: string;
  lat?: number;
  lng?: number;
  altitude?: string;
  features: string[];
  /** Page this record was read from; the app links back to it. */
  url: string;
  /** The source page shows a layout map (not copied; follow `url` to see it). */
  hasLayoutMap: boolean;
  zones: Zone[];
}

export interface CampData {
  /** ISO date of the crawl that last changed the content. */
  updatedAt: string;
  sources: { id: string; name: string; url: string }[];
  camps: Camp[];
}
