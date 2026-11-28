"use client";

import { useEffect, useState } from "react";
import { MapPin, ExternalLink } from "lucide-react";

// ─────────────────────────────────────────────────────────────
// Sevk yeri alanına yapıştırılan konumu (koordinat / Google Maps linki)
// okunabilir adrese (Mahalle, İlçe / İl) çevirir. Tıklanınca semtin
// merkezine değil, TAM KOORDİNATA gider.
// ─────────────────────────────────────────────────────────────

export interface ParsedCoords {
  lat: number;
  lng: number;
}

function valid(lat: number, lng: number) {
  return isFinite(lat) && isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
}

function dmsToDec(deg: string, min: string, sec: string, hem: string) {
  let v = Number(deg) + Number(min || 0) / 60 + Number((sec || "0").replace(",", ".")) / 3600;
  if (/[SWGB]/i.test(hem)) v = -v; // S/W (Güney/Batı)
  return v;
}

/** Metnin içinden koordinat çıkarır. Bulamazsa null. */
export function parseCoords(input: string | null | undefined): ParsedCoords | null {
  if (!input) return null;
  const s = decodeURIComponent(String(input)).trim();

  // Google Maps link kalıpları
  const patterns = [
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/, // place pin (en hassas)
    /[?&](?:q|query|ll|destination|daddr|center)=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/,
    /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
  ];
  for (const re of patterns) {
    const m = s.match(re);
    if (m) {
      const lat = Number(m[1]);
      const lng = Number(m[2]);
      if (valid(lat, lng)) return { lat, lng };
    }
  }

  // DMS: 41°02'32.0"N 29°00'30.0"E
  const dms = s.match(
    /(\d{1,3})°\s*(\d{1,2})['′]\s*(\d{1,2}(?:[.,]\d+)?)?["″]?\s*([NSKG])[\s,]+(\d{1,3})°\s*(\d{1,2})['′]\s*(\d{1,2}(?:[.,]\d+)?)?["″]?\s*([EWDB])/i
  );
  if (dms) {
    const lat = dmsToDec(dms[1], dms[2], dms[3], dms[4]);
    const lng = dmsToDec(dms[5], dms[6], dms[7], dms[8]);
    if (valid(lat, lng)) return { lat, lng };
  }

  // Düz ondalık çift: "41.0422, 29.0083" / "41,0422 29,0083" / "41.0422;29.0083"
  const dec = s.match(/(-?\d{1,2}[.,]\d{3,})\s*[,;\s]\s*(-?\d{1,3}[.,]\d{3,})/);
  if (dec) {
    const lat = Number(dec[1].replace(",", "."));
    const lng = Number(dec[2].replace(",", "."));
    if (valid(lat, lng)) return { lat, lng };
  }
  return null;
}

export function isMapLink(input: string | null | undefined) {
  return !!input && /^https?:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|(www\.)?google\.[a-z.]+\/maps|maps\.google\.)/i.test(input.trim());
}

/** Navigasyon linki: koordinat varsa tam noktaya, yoksa metnin kendisine/aramaya. */
export function mapsHref(input: string): string {
  const c = parseCoords(input);
  if (c) return `https://www.google.com/maps/search/?api=1&query=${c.lat},${c.lng}`;
  if (/^https?:\/\//i.test(input.trim())) return input.trim();
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(input)}`;
}

// ───────────── Ters geocoding (önbellekli + sıralı) ─────────────

export interface PlaceInfo {
  short: string; // "Beşiktaş / İstanbul"
  long: string; // "Abbasağa Mah., Beşiktaş / İstanbul"
}

const CACHE_KEY = "camoluk_geo_cache_v1";
const memCache = new Map<string, PlaceInfo | null>();
const inflight = new Map<string, Promise<PlaceInfo | null>>();
let queue: Promise<unknown> = Promise.resolve();

function cacheKey(c: ParsedCoords) {
  return `${c.lat.toFixed(5)},${c.lng.toFixed(5)}`;
}

function readStore(): Record<string, PlaceInfo> {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || "{}");
  } catch {
    return {};
  }
}
function writeStore(key: string, val: PlaceInfo) {
  try {
    const all = readStore();
    all[key] = val;
    const keys = Object.keys(all);
    if (keys.length > 500) delete all[keys[0]];
    localStorage.setItem(CACHE_KEY, JSON.stringify(all));
  } catch {}
}

function build(parts: { hood?: string; district?: string; city?: string }): PlaceInfo | null {
  const { hood, district, city } = parts;
  const area = [district, city].filter((x, i, a) => x && a.indexOf(x) === i).join(" / ");
  if (!area && !hood) return null;
  const hoodText = hood ? (/(mah|mahallesi)/i.test(hood) ? hood : `${hood} Mah.`) : "";
  return {
    short: area || hoodText,
    long: [hoodText, area].filter(Boolean).join(", "),
  };
}

async function fetchNominatim(c: ParsedCoords): Promise<PlaceInfo | null> {
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${c.lat}&lon=${c.lng}&zoom=17&addressdetails=1&accept-language=tr`;
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(String(res.status));
  const j = await res.json();
  const a = j?.address || {};
  const district = a.town || a.county || a.city_district || a.district || a.municipality;
  const city = a.province || a.state || a.city;
  const hood = a.suburb || a.neighbourhood || a.quarter || a.village || a.hamlet;
  return build({ hood, district, city });
}

async function fetchBigDataCloud(c: ParsedCoords): Promise<PlaceInfo | null> {
  const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${c.lat}&longitude=${c.lng}&localityLanguage=tr`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(String(res.status));
  const j = await res.json();
  const admin: any[] = j?.localityInfo?.administrative || [];
  const byLevel = (lvl: number) => admin.find((x) => x.adminLevel === lvl)?.name;
  return build({
    hood: byLevel(8) || undefined,
    district: byLevel(6) || j.locality || undefined,
    city: byLevel(4) || j.principalSubdivision || j.city || undefined,
  });
}

export function resolvePlace(c: ParsedCoords): Promise<PlaceInfo | null> {
  const key = cacheKey(c);
  if (memCache.has(key)) return Promise.resolve(memCache.get(key)!);
  const stored = typeof window !== "undefined" ? readStore()[key] : undefined;
  if (stored) {
    memCache.set(key, stored);
    return Promise.resolve(stored);
  }
  if (inflight.has(key)) return inflight.get(key)!;

  // Nominatim kuralı: saniyede en fazla 1 istek → sıraya al
  const p = (queue = queue.then(async () => {
    let info: PlaceInfo | null = null;
    try {
      info = await fetchNominatim(c);
    } catch {
      try {
        info = await fetchBigDataCloud(c);
      } catch {
        info = null;
      }
    }
    await new Promise((r) => setTimeout(r, 1100));
    return info;
  })).then((info) => {
    const val = info as PlaceInfo | null;
    memCache.set(key, val);
    if (val) writeStore(key, val);
    inflight.delete(key);
    return val;
  });
  inflight.set(key, p);
  return p;
}

export function usePlaceName(input: string | null | undefined) {
  const coords = parseCoords(input);
  const key = coords ? cacheKey(coords) : null;
  const [place, setPlace] = useState<PlaceInfo | null>(() => (key ? memCache.get(key) ?? null : null));
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!coords || !key) {
      setPlace(null);
      return;
    }
    let alive = true;
    setLoading(true);
    resolvePlace(coords).then((p) => {
      if (!alive) return;
      setPlace(p);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return { coords, place, loading };
}

// ───────────── Görsel bileşen ─────────────

interface Props {
  destination: string;
  variant?: "table" | "card";
}

export function DestinationLink({ destination, variant = "table" }: Props) {
  const { coords, place, loading } = usePlaceName(destination);
  const href = mapsHref(destination);
  const textSize = variant === "table" ? "text-xs" : "text-xs";

  let main: React.ReactNode = destination;
  let sub: React.ReactNode = null;

  if (coords) {
    main = place ? place.short : loading ? <span className="text-text-muted italic">Adres bulunuyor…</span> : "Konum (Haritada Aç)";
    sub = place && place.long !== place.short ? place.long.replace(`, ${place.short}`, "") : null;
  } else if (isMapLink(destination)) {
    main = "Google Haritalar Konumu";
  }

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`group flex items-start gap-1.5 text-text hover:text-brand-navy transition min-w-0 ${variant === "card" ? "max-w-[240px]" : ""}`}
      title={`${place ? place.long + "\n" : ""}${destination}\n(Tam konumda Google Haritalar'da aç)`}
    >
      <MapPin size={13} className="text-brand-navy shrink-0 mt-0.5 group-hover:scale-125 transition-transform" />
      <span className="min-w-0 flex flex-col">
        <span className={`truncate font-semibold group-hover:underline ${textSize}`}>{main}</span>
        {sub && <span className="truncate text-[10px] text-text-muted">{sub}</span>}
        {coords && (
          <span className="truncate text-[10px] text-text-muted/70 tabular-nums">
            {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)}
          </span>
        )}
      </span>
      <ExternalLink size={10} className="shrink-0 mt-1 opacity-50 group-hover:opacity-100 transition-opacity text-brand-navy" />
    </a>
  );
}

/** Form içinde, input altında çözümlenen adresi gösteren küçük satır. */
export function DestinationPreview({ destination }: { destination: string }) {
  const { coords, place, loading } = usePlaceName(destination);
  if (!coords) return null;
  return (
    <div className="mt-1.5 flex items-center gap-1.5 text-[11px] bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-lg px-2.5 py-1.5">
      <MapPin size={12} className="shrink-0" />
      {loading && !place ? (
        <span className="italic">Konumun adresi bulunuyor…</span>
      ) : place ? (
        <span>
          <b>Konum:</b> {place.long}
        </span>
      ) : (
        <span>Koordinat algılandı ({coords.lat.toFixed(5)}, {coords.lng.toFixed(5)}) — adres bulunamadı, harita linki tam noktaya gider.</span>
      )}
    </div>
  );
}
