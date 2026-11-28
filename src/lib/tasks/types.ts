// Görev (iş atama) sistemi — ortak tipler. Server + client tarafında kullanılabilir.

export type TaskSourceKind =
  | "sevkiyat"
  | "tahsilat"
  | "odeme"
  | "nakliye"
  | "cek"
  | "vergi"
  | "kredi"
  | "kira"
  | "arac"
  | "serbest";

/** Görevin bağlı olduğu asıl kayıt (takvim olayı). Tamamlanınca bu kayıt güncellenir. */
export interface TaskSourceRef {
  kind: TaskSourceKind;
  id: string; // kaynak kaydın id'si (çek id, vade id, taksit id, kira id ...)
  eventId: string; // takvim olay id'si (örn: "cek-<uuid>")
  loanId?: string; // kredi taksiti için
  rentId?: string; // kira için
  period?: string; // kira dönemi YYYY-MM
  vehicleField?: "insurance_date" | "license_date" | "inspection_date";
  isIn?: boolean; // para girişi mi (tahsilat / alınan çek / kira tahsilatı)
}

export const TASK_STATUSES = ["Atandı", "İşleme Alındı", "Tamamlandı", "İptal Edildi"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export interface TaskHistoryItem {
  status: TaskStatus | string;
  by: string;
  at: string;
  note?: string;
}

export interface Task {
  id: string;
  ref: TaskSourceRef;
  title: string;
  subtitle?: string;
  amount?: number | null;
  direction?: "in" | "out" | null;
  event_date: string; // YYYY-MM-DD
  due_date: string; // YYYY-MM-DD
  href: string;
  instruction: string;
  assignee_id: string;
  assignee_name: string;
  assigned_by_id: string;
  assigned_by_name: string;
  status: TaskStatus;
  completion_note?: string | null;
  source_done?: boolean;
  created_at: string;
  updated_at: string;
  history: TaskHistoryItem[];
}

export interface AssignableUser {
  id: string;
  full_name: string;
  role: string;
}

export const ROLE_LABELS: Record<string, string> = {
  admin: "Yönetici",
  muhasebe1: "Muhasebe",
  satis: "Satış",
  depo: "Depo",
  sofor: "Şoför",
};

export const TASK_STATUS_META: Record<TaskStatus, { emoji: string; badge: string; dot: string; active: string }> = {
  Atandı: {
    emoji: "📌",
    badge: "bg-amber-50 text-amber-800 border-amber-200",
    dot: "bg-amber-500",
    active: "bg-amber-500 text-white border-amber-500",
  },
  "İşleme Alındı": {
    emoji: "🔄",
    badge: "bg-blue-50 text-blue-700 border-blue-200",
    dot: "bg-blue-500",
    active: "bg-blue-600 text-white border-blue-600",
  },
  Tamamlandı: {
    emoji: "✅",
    badge: "bg-emerald-50 text-emerald-700 border-emerald-200",
    dot: "bg-emerald-500",
    active: "bg-emerald-600 text-white border-emerald-600",
  },
  "İptal Edildi": {
    emoji: "✖️",
    badge: "bg-rose-50 text-rose-700 border-rose-200",
    dot: "bg-rose-500",
    active: "bg-rose-600 text-white border-rose-600",
  },
};

export const isTaskOpen = (s: TaskStatus) => s === "Atandı" || s === "İşleme Alındı";

/** Tamamlama butonunun kaynak türüne göre etiketi */
export function completeLabel(ref: TaskSourceRef): string {
  switch (ref.kind) {
    case "tahsilat":
      return "Ödeme Alındı";
    case "odeme":
      return "Ödeme Yapıldı";
    case "nakliye":
      return "Nakliyeci Ödendi";
    case "cek":
      return ref.isIn ? "Çek Tahsil Edildi" : "Çek Ödendi";
    case "kredi":
      return "Taksit Ödendi";
    case "vergi":
      return "Vergi/SSK Ödendi";
    case "kira":
      return ref.isIn ? "Kira Tahsil Edildi" : "Kira Ödendi";
    case "sevkiyat":
      return "Teslim Edildi";
    case "arac":
      return "Yenilendi";
    default:
      return "Tamamlandı";
  }
}

/** Görev talimatı için varsayılan metin */
export function defaultInstruction(ref: TaskSourceRef, title: string, amountText?: string): string {
  const amt = amountText ? ` (${amountText})` : "";
  switch (ref.kind) {
    case "tahsilat":
      return `${title} tahsilatını al${amt}.`;
    case "odeme":
      return `${title} ödemesini yap${amt}.`;
    case "nakliye":
      return `${title} nakliye ödemesini yap${amt}.`;
    case "cek":
      return ref.isIn ? `${title} — çeki tahsil et / bankaya ver${amt}.` : `${title} — çek ödemesini karşıla${amt}.`;
    case "kredi":
      return `${title} kredi taksitini öde${amt}.`;
    case "vergi":
      return `${title} ödemesini yap${amt}.`;
    case "kira":
      return ref.isIn ? `${title} — kirayı tahsil et${amt}.` : `${title} — kirayı öde${amt}.`;
    case "sevkiyat":
      return `${title} sevkiyatını teslim et.`;
    case "arac":
      return `${title} — yenile ve yeni bitiş tarihini gir.`;
    default:
      return title;
  }
}
