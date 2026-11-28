// Takvim günlük notları — tipler ve statü tanımları (server + client ortak)

export const NOTE_STATUSES = ["Bekliyor", "İşleme Alındı", "Tamamlandı", "İptal Edildi"] as const;
export type NoteStatus = (typeof NOTE_STATUSES)[number];

export interface CalendarNote {
  id: string;
  date: string; // YYYY-MM-DD
  text: string;
  status: NoteStatus;
  created_by_name: string;
  created_by_id?: string;
  updated_by_name?: string | null;
  created_at: string;
  updated_at: string;
  history: { status: NoteStatus; by: string; at: string }[];
}

export const NOTE_STATUS_META: Record<NoteStatus, { emoji: string; badge: string; dot: string; active: string }> = {
  Bekliyor: {
    emoji: "⏳",
    badge: "bg-slate-100 text-slate-700 border-slate-300",
    dot: "bg-slate-400",
    active: "bg-slate-700 text-white border-slate-700",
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
