import type { GeoPolygon, SavedArea } from "@/types/peatfire";

export const AREA_EXAMPLE: GeoPolygon = {
  type: "Polygon",
  coordinates: [[[113.6, -3.05], [114.45, -3.05], [114.45, -2.1], [113.6, -2.1], [113.6, -3.05]]],
};

export const AREA_MAX_FILE = 5 * 1024 * 1024;

export function segCross(a: [number, number], b: [number, number], c: [number, number], d: [number, number]): boolean {
  const o = (p: [number, number], q: [number, number], r: [number, number]) =>
    Math.sign((q[1] - p[1]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[1] - p[1]));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

export function sketchCrosses(pts: Array<[number, number]>): boolean {
  const n = pts.length;
  if (n < 4) return false;
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 2; j < n; j += 1) {
      if (i === 0 && j === n - 1) continue;
      if (segCross(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) return true;
    }
  }
  return false;
}

export function areaBounds(geometry: unknown): [[number, number], [number, number]] | null {
  let s = 90;
  let w = 180;
  let n = -90;
  let e = -180;
  const walk = (c: unknown) => {
    if (!Array.isArray(c) || c.length === 0) return;
    if (typeof c[0] === "number" && typeof c[1] === "number") {
      w = Math.min(w, c[0]);
      e = Math.max(e, c[0]);
      s = Math.min(s, c[1]);
      n = Math.max(n, c[1]);
    } else {
      c.forEach(walk);
    }
  };
  const geom = geometry as { type?: string; coordinates?: unknown; geometry?: { coordinates?: unknown }; features?: Array<{ geometry?: { coordinates?: unknown } }> };
  const g = geom?.type === "Feature" ? geom.geometry : geom;
  if (g?.coordinates) walk(g.coordinates);
  else if (geom?.type === "FeatureCollection") {
    (geom.features || []).forEach((f) => f.geometry?.coordinates && walk(f.geometry.coordinates));
  }
  return n >= s ? [[s, w], [n, e]] : null;
}

export function downloadBlob(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(link.href);
    link.remove();
  }, 1000);
}

export function downloadAreaGeojson(a: SavedArea) {
  const fc = {
    type: "FeatureCollection",
    features: [{ type: "Feature", properties: { name: a.name }, geometry: a.geometry }],
  };
  const safe = a.name.replace(/[^\w-]+/g, "_").slice(0, 40) || "area";
  downloadBlob(`${safe}.geojson`, JSON.stringify(fc), "application/geo+json");
}
