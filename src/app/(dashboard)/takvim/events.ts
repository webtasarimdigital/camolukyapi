// Takvim olay modeli ve kaynak → olay dönüştürücüleri.
// "use server" / "use client" direktifi YOK: hem server hem client tarafında kullanılabilir.

import type { TaskSourceRef } from "@/lib/tasks/types";

export type CalendarCategory =
  | "sevkiyat"
  | "tahsilat"
  | "odeme"
  | "nakliye"
  | "cek"
  | "vergi"
  | "kredi"
  | "kira"
  | "arac";

export type CalendarStatus = "done" | "pending" | "overdue";

export interface CalendarEvent {
  id: string;
  date: string; // YYYY-MM-DD
  time?: string | null; // HH:mm
  category: CalendarCategory;
  title: string; // Örn: "Araç Sigortası Son Gün"
  subtitle?: string; // Örn: müşteri / plaka / banka
  detail?: string; // Ek açıklama
  amount?: number | null;
  direction?: "in" | "out" | null; // Para girişi / çıkışı
  status: CalendarStatus;
  statusLabel: string;
  href: string;
  place?: string | null; // Ham sevk yeri (koordinat ise ekranda semt adına çevrilir)
  ref: TaskSourceRef; // Görev atama & tamamlama için asıl kayıt bağlantısı
}

export const CATEGORY_META: Record<
  CalendarCategory,
  { label: string; plural: string; href: string; dot: string; chip: string; soft: string; ring: string; bar: string }
> = {
  sevkiyat: {
    label: "Sevkiyat",
    plural: "Sevkiyat",
    href: "/sevkiyat",
    dot: "bg-sky-500",
    chip: "bg-sky-50 text-sky-800 border-sky-200",
    soft: "bg-sky-100 text-sky-700",
    ring: "ring-sky-500",
    bar: "border-l-sky-500",
  },
  tahsilat: {
    label: "Tahsilat",
    plural: "Tahsilat",
    href: "/odemeler",
    dot: "bg-emerald-500",
    chip: "bg-emerald-50 text-emerald-800 border-emerald-200",
    soft: "bg-emerald-100 text-emerald-700",
    ring: "ring-emerald-500",
    bar: "border-l-emerald-500",
  },
  odeme: {
    label: "Ödeme",
    plural: "Ödeme",
    href: "/odemeler",
    dot: "bg-rose-500",
    chip: "bg-rose-50 text-rose-800 border-rose-200",
    soft: "bg-rose-100 text-rose-700",
    ring: "ring-rose-500",
    bar: "border-l-rose-500",
  },
  nakliye: {
    label: "Nakliyeci Ödemesi",
    plural: "Nakliyeci",
    href: "/nakliyeler",
    dot: "bg-orange-500",
    chip: "bg-orange-50 text-orange-800 border-orange-200",
    soft: "bg-orange-100 text-orange-700",
    ring: "ring-orange-500",
    bar: "border-l-orange-500",
  },
  cek: {
    label: "Çek",
    plural: "Çek",
    href: "/finans/cekler",
    dot: "bg-violet-500",
    chip: "bg-violet-50 text-violet-800 border-violet-200",
    soft: "bg-violet-100 text-violet-700",
    ring: "ring-violet-500",
    bar: "border-l-violet-500",
  },
  vergi: {
    label: "Vergi / SSK",
    plural: "Vergi/SSK",
    href: "/finans/vergi-ssk",
    dot: "bg-red-700",
    chip: "bg-red-50 text-red-900 border-red-200",
    soft: "bg-red-100 text-red-800",
    ring: "ring-red-700",
    bar: "border-l-red-700",
  },
  kredi: {
    label: "Kredi Taksiti",
    plural: "Kredi",
    href: "/finans/bankalar",
    dot: "bg-indigo-500",
    chip: "bg-indigo-50 text-indigo-800 border-indigo-200",
    soft: "bg-indigo-100 text-indigo-700",
    ring: "ring-indigo-500",
    bar: "border-l-indigo-500",
  },
  kira: {
    label: "Kira",
    plural: "Kira",
    href: "/kiralar",
    dot: "bg-teal-500",
    chip: "bg-teal-50 text-teal-800 border-teal-200",
    soft: "bg-teal-100 text-teal-700",
    ring: "ring-teal-500",
    bar: "border-l-teal-500",
  },
  arac: {
    label: "Araç (Sigorta/Muayene)",
    plural: "Araç",
    href: "/otobil-gps",
    dot: "bg-amber-500",
    chip: "bg-amber-50 text-amber-900 border-amber-200",
    soft: "bg-amber-100 text-amber-800",
    ring: "ring-amber-500",
    bar: "border-l-amber-500",
  },
};

export const CATEGORY_ORDER: CalendarCategory[] = [
  "sevkiyat",
  "tahsilat",
  "odeme",
  "nakliye",
  "cek",
  "kredi",
  "vergi",
  "kira",
  "arac",
];

// ───────────────────────── Tarih yardımcıları ─────────────────────────

const TZ = "Europe/Istanbul";

/** Herhangi bir tarih/zaman değerini İstanbul saatine göre YYYY-MM-DD'ye çevirir. */
export function toDateKey(value: string | null | undefined): string | null {
  if (!value) return null;
  const raw = String(value).trim();
  if (!raw) return null;
  // Saf tarih (YYYY-MM-DD) ise saat dilimi kaymasına uğratmadan al
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  // TR formatı (GG.AA.YYYY)
  const tr = raw.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
  if (tr) return `${tr[3]}-${tr[2].padStart(2, "0")}-${tr[1].padStart(2, "0")}`;
  const d = new Date(raw);
  if (isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-CA", { timeZone: TZ });
}

export function todayKey(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: TZ });
}

function statusFor(dateKey: string, isDone: boolean, today: string): CalendarStatus {
  if (isDone) return "done";
  return dateKey < today ? "overdue" : "pending";
}

function num(v: unknown): number {
  const n = Number(v);
  return isFinite(n) ? n : 0;
}

// ───────────────────────── Dönüştürücüler ─────────────────────────

export function shipmentEvents(rows: any[], today: string): CalendarEvent[] {
  const out: CalendarEvent[] = [];
  for (const s of rows || []) {
    const date = toDateKey(s.shipment_date) || toDateKey(s.created_at);
    if (!date) continue;
    const done = s.status === "Teslim Edildi";
    const st = statusFor(date, done, today);
    const parts = [
      s.m2 ? `${num(s.m2).toLocaleString("tr-TR")} m²` : null,
      s.pallet_count ? `${s.pallet_count} palet` : null,
      s.vehicle_plate ? `🚚 ${s.vehicle_plate}` : null,
    ].filter(Boolean);
    out.push({
      id: `sevk-${s.id}`,
      ref: { kind: "sevkiyat", id: s.id, eventId: `sevk-${s.id}` },
      date,
      time: s.shipment_time ? String(s.shipment_time).slice(0, 5) : null,
      category: "sevkiyat",
      title: s.customer_name || "Sevkiyat",
      subtitle: parts.join(" · "),
      detail: s.receipt_no ? `Fiş: ${s.receipt_no}` : undefined,
      place: s.destination || null,
      status: st,
      statusLabel: done ? "Teslim Edildi" : st === "overdue" ? `Gecikti · ${s.status}` : s.status || "Bekliyor",
      href: "/sevkiyat",
    });
  }
  return out;
}

export function paymentFollowupEvents(rows: any[], today: string): CalendarEvent[] {
  const out: CalendarEvent[] = [];
  for (const p of rows || []) {
    const date = toDateKey(p.due_date);
    if (!date) continue;
    const isIn = p.type === "alacak";
    const remaining = Math.max(0, num(p.total_amount) - num(p.paid_amount));
    const done = p.status === "Ödendi" || remaining <= 0;
    const st = statusFor(date, done, today);
    out.push({
      id: `vade-${p.id}`,
      ref: { kind: isIn ? "tahsilat" : "odeme", id: p.id, eventId: `vade-${p.id}`, isIn },
      date,
      category: isIn ? "tahsilat" : "odeme",
      title: p.contact_name || (isIn ? "Tahsilat" : "Ödeme"),
      subtitle: [p.payment_method, p.description].filter(Boolean).join(" · "),
      detail: p.notes || undefined,
      amount: done ? num(p.total_amount) : remaining,
      direction: isIn ? "in" : "out",
      status: st,
      statusLabel: done
        ? isIn
          ? "Tahsil Edildi"
          : "Ödendi"
        : st === "overdue"
        ? "Vadesi Geçti"
        : p.status || "Bekliyor",
      href: "/odemeler",
    });
  }
  return out;
}

export function transporterEvents(rows: any[], today: string): CalendarEvent[] {
  const out: CalendarEvent[] = [];
  for (const t of rows || []) {
    const date = toDateKey(t.due_date);
    if (!date) continue;
    const done = t.status === "Ödendi";
    const st = statusFor(date, done, today);
    out.push({
      id: `nak-${t.id}`,
      ref: { kind: "nakliye", id: t.id, eventId: `nak-${t.id}` },
      date,
      category: "nakliye",
      title: t.transporter_name || "Nakliyeci",
      subtitle: [
        t.transport_date ? `Nakliye: ${toDateKey(t.transport_date)?.split("-").reverse().join(".")}` : null,
        t.invoice_no ? `Fatura: ${t.invoice_no}` : null,
      ]
        .filter(Boolean)
        .join(" · "),
      detail: t.iban ? `IBAN: ${t.iban}` : undefined,
      amount: num(t.amount),
      direction: "out",
      status: st,
      statusLabel: done ? "Ödendi" : st === "overdue" ? "12 Gün Doldu · Ödenmedi" : "Ödenecek",
      href: "/nakliyeler",
    });
  }
  return out;
}

export function checkEvents(rows: any[], today: string): CalendarEvent[] {
  const out: CalendarEvent[] = [];
  for (const c of rows || []) {
    const date = toDateKey(c.due_date);
    if (!date) continue;
    const isIn = c.type === "alinan";
    const done = c.status === "Ödendi" || c.status === "Tahsil Edildi";
    const st = statusFor(date, done, today);
    out.push({
      id: `cek-${c.id}`,
      ref: { kind: "cek", id: c.id, eventId: `cek-${c.id}`, isIn },
      date,
      category: "cek",
      title: `${isIn ? "Alınan" : "Verilen"} Çek · ${c.company_name || "-"}`,
      subtitle: [c.bank_name, c.check_no ? `No: ${c.check_no}` : null].filter(Boolean).join(" · "),
      detail: c.notes || undefined,
      amount: num(c.amount),
      direction: isIn ? "in" : "out",
      status: c.status === "Karşılıksız" ? "overdue" : st,
      statusLabel: done ? c.status : c.status === "Karşılıksız" ? "Karşılıksız" : st === "overdue" ? "Vadesi Geçti" : c.status || "Bekliyor",
      href: "/finans/cekler",
    });
  }
  return out;
}

export function taxEvents(rows: any[], today: string): CalendarEvent[] {
  const out: CalendarEvent[] = [];
  for (const r of rows || []) {
    const date = toDateKey(r.due_date);
    if (!date) continue;
    const done = r.status === "Ödendi";
    const st = statusFor(date, done, today);
    out.push({
      id: `vergi-${r.id}`,
      ref: { kind: "vergi", id: r.id, eventId: `vergi-${r.id}` },
      date,
      category: "vergi",
      title: `${r.tax_type || "Vergi"} Son Ödeme`,
      subtitle: r.period ? `Dönem: ${r.period}` : undefined,
      detail: r.notes || undefined,
      amount: num(r.amount),
      direction: "out",
      status: st,
      statusLabel: done ? "Ödendi" : st === "overdue" ? "Gecikti" : "Ödenecek",
      href: "/finans/vergi-ssk",
    });
  }
  return out;
}

export function loanInstallmentEvents(loans: any[], today: string): CalendarEvent[] {
  const out: CalendarEvent[] = [];
  for (const l of loans || []) {
    const total = (l.installments || []).length || l.total_installments;
    for (const i of l.installments || []) {
      const date = toDateKey(i.due_date);
      if (!date) continue;
      const done = i.status === "Ödendi";
      const st = statusFor(date, done, today);
      out.push({
        id: `kredi-${i.id}`,
        ref: { kind: "kredi", id: i.id, eventId: `kredi-${i.id}`, loanId: l.id },
        date,
        category: "kredi",
        title: `${l.bank_name || "Banka"} · ${l.loan_name || "Kredi"}`,
        subtitle: `Taksit ${i.installment_no}/${total}`,
        amount: num(i.amount),
        direction: "out",
        status: st,
        statusLabel: done ? "Ödendi" : st === "overdue" ? "Gecikti" : "Ödenecek",
        href: "/finans/bankalar",
      });
    }
  }
  return out;
}

/** Kiralar aylık tekrar eder: bugünden 12 ay geri, 12 ay ileri üretilir. */
export function rentEvents(rows: any[], today: string): CalendarEvent[] {
  const out: CalendarEvent[] = [];
  const [ty, tm] = today.split("-").map(Number);
  for (const r of rows || []) {
    const day = Math.min(Math.max(1, num(r.payment_day) || 1), 31);
    const startKey = toDateKey(r.created_at);
    const startPeriod = startKey ? startKey.slice(0, 7) : null;
    const isIn = r.type === "toplanan";
    for (let offset = -12; offset <= 12; offset++) {
      const d = new Date(Date.UTC(ty, tm - 1 + offset, 1));
      const y = d.getUTCFullYear();
      const m = d.getUTCMonth() + 1;
      const period = `${y}-${String(m).padStart(2, "0")}`;
      if (startPeriod && period < startPeriod) continue; // kayıttan önceki aylar
      const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const date = `${period}-${String(Math.min(day, lastDay)).padStart(2, "0")}`;
      const paid = (r.payments || [])
        .filter((p: any) => p.period === period)
        .reduce((s: number, p: any) => s + num(p.amount), 0);
      const amount = num(r.amount);
      const done = amount > 0 ? paid >= amount : paid > 0;
      const st = statusFor(date, done, today);
      out.push({
        id: `kira-${r.id}-${period}`,
        ref: { kind: "kira", id: `${r.id}-${period}`, eventId: `kira-${r.id}-${period}`, rentId: r.id, period, isIn },
        date,
        category: "kira",
        title: `${isIn ? "Kira Tahsilatı" : "Kira Ödemesi"} · ${r.title || "-"}`,
        subtitle: [r.counterpart_name, r.payment_method].filter(Boolean).join(" · "),
        amount: done ? amount : Math.max(0, amount - paid),
        direction: isIn ? "in" : "out",
        status: st,
        statusLabel: done
          ? isIn
            ? "Tahsil Edildi"
            : "Ödendi"
          : paid > 0
          ? "Kısmi Ödendi"
          : st === "overdue"
          ? "Gecikti"
          : "Bekliyor",
        href: isIn ? "/ortak-cari#toplanacak-kiralar" : "/kiralar",
      });
    }
  }
  return out;
}

export function vehicleEvents(rows: any[], today: string): CalendarEvent[] {
  const out: CalendarEvent[] = [];
  const fields: { key: "insurance_date" | "license_date" | "inspection_date"; title: string }[] = [
    { key: "insurance_date", title: "Trafik Sigortası Son Gün" },
    { key: "license_date", title: "Kasko Bitiş Günü" },
    { key: "inspection_date", title: "Araç Muayene Son Gün" },
  ];
  for (const v of rows || []) {
    for (const f of fields) {
      const date = toDateKey(v[f.key]);
      if (!date) continue;
      const expired = date < today;
      out.push({
        id: `arac-${v.id}-${f.key}`,
        ref: { kind: "arac", id: v.id, eventId: `arac-${v.id}-${f.key}`, vehicleField: f.key },
        date,
        category: "arac",
        title: f.title,
        subtitle: [v.plate, v.vehicle_type, v.driver_name].filter(Boolean).join(" · "),
        status: expired ? "overdue" : "pending",
        statusLabel: expired ? "Süresi Doldu" : "Yenilenecek",
        href: "/otobil-gps",
      });
    }
  }
  return out;
}
