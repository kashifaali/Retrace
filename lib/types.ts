/* The simple model every export format is turned into. */

/** A point in time. `off` is the UTC offset in minutes from the export, or null if it had none. */
export type Moment = { ms: number; off: number | null };
export type LatLng = { lat: number; lng: number };
export type RoutePoint = LatLng & { ms: number | null };

/** How far a drawn line can be trusted. */
export type LineStyle =
  | 'recorded'  // joins location points recorded close together
  | 'inferred'  // part of a path worked out by Google (older exports only)
  | 'approx';   // a straight line across a gap; the real route is unknown

type Base = { id: string; start: Moment; end: Moment; startDay: string; endDay: string };

export type Visit = Base & {
  kind: 'visit';
  point: LatLng | null;
  name: string | null;
  /** 'Home' or 'Work' when the export says so. */
  label: string | null;
  /** True when Google inferred the label rather than you setting it. */
  labelIsGuess: boolean;
  address: string | null;
  placeKey: string | null;
  nested: boolean;
};

export type Journey = Base & {
  kind: 'journey';
  mode: string;
  route: RoutePoint[];
  /** 'none' means there are not enough coordinates to draw anything. */
  quality: LineStyle | 'none';
  pointCount: number;
  distance: number | null;
  distanceSource: 'export' | 'measured';
  unclassified: boolean;
};

export type Item = Visit | Journey;

export type ParsedTimeline = { visits: Visit[]; journeys: Journey[]; skipped: number };

export type Timeline = ParsedTimeline & {
  firstDay: string;
  lastDay: string;
  files: string[];
  problems: string[];
  isSample: boolean;
};

export type SettingsInfo = { retentionDays: number | null; devicesWithData: string[] };
