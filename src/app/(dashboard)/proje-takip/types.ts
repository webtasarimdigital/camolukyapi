// Proje Takip — ortak tipler (server + client)

export const PROJECT_STATUSES = ["Takipte", "Teklif Verildi", "Görüşülüyor", "Kazanıldı", "Kaybedildi", "Pasif"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const PROJECT_STATUS_META: Record<ProjectStatus, string> = {
  Takipte: "bg-slate-100 text-slate-700 border-slate-300",
  "Teklif Verildi": "bg-blue-50 text-blue-700 border-blue-200",
  Görüşülüyor: "bg-amber-50 text-amber-800 border-amber-200",
  Kazanıldı: "bg-emerald-50 text-emerald-700 border-emerald-200",
  Kaybedildi: "bg-rose-50 text-rose-700 border-rose-200",
  Pasif: "bg-neutral-100 text-neutral-500 border-neutral-200",
};

export interface ProjectQuoteLink {
  quote_id: string;
  quote_code: string;
  customer_name: string;
  grand_total: number;
  assigned_by: string;
  assigned_at: string;
}

export interface Project {
  id: string;
  firm_name: string; // İnşaat Firma Adı / Ünvanı
  contact_name: string; // Yetkili
  phone: string; // İletişim
  date: string; // Tarih (YYYY-MM-DD)
  description: string; // Açıklama (konum / şantiye)
  location: string; // Konum: koordinat veya Google Maps linki / adres
  images: string[]; // Görseller (şantiye fotoğrafları, plan vb.) — public URL
  status: ProjectStatus;
  notes: string;
  quotes: ProjectQuoteLink[];
  created_by_name: string;
  created_at: string;
  updated_at: string;
}

/** Teklifin güncel durumu (proje sayfasında canlı gösterim için) */
export interface QuoteLive {
  id: string;
  quote_code: string;
  status: string;
  grand_total: number;
  customer_name: string;
  created_at: string;
  deleted: boolean;
}

export const QUOTE_STATUS_LABELS: Record<string, { label: string; cls: string }> = {
  draft: { label: "Taslak", cls: "bg-gray-100 text-gray-700" },
  sent: { label: "Müşteride", cls: "bg-blue-100 text-blue-700" },
  accepted: { label: "Kabul Edildi", cls: "bg-emerald-100 text-emerald-700" },
  rejected: { label: "Reddedildi", cls: "bg-rose-100 text-rose-700" },
  expired: { label: "Süresi Doldu", cls: "bg-orange-100 text-orange-700" },
  converted_to_sale: { label: "Satışa Döndü", cls: "bg-purple-100 text-purple-700" },
  cancelled: { label: "İptal", cls: "bg-gray-200 text-gray-600" },
};

/** Kâğıt listedeki ilk kayıtlar (tek tıkla içe aktarmak için) */
export const SEED_PROJECTS: Omit<Project, "id" | "quotes" | "created_by_name" | "created_at" | "updated_at" | "status" | "notes" | "location" | "images">[] = [
  { firm_name: "HC İnşaat Hulusi", contact_name: "Hulusi", phone: "0532 653 49 68", date: "2019-12-17", description: "Çengelköy" },
  { firm_name: "Koza İnşaat Mustafa Bey", contact_name: "Mustafa", phone: "0533 217 87 63", date: "2019-12-17", description: "Çengelköy" },
  { firm_name: "Koza İnşaat Şantiye Şefi", contact_name: "Bekir", phone: "0533 362 36 73", date: "2019-12-17", description: "Çengelköy" },
  { firm_name: "İmar İnşaat", contact_name: "Selman", phone: "0506 976 01 13", date: "2019-12-17", description: "Yenidoğan / Sancaktepe" },
  { firm_name: "Mefa Yapı", contact_name: "", phone: "0532 575 27 00", date: "2019-12-17", description: "İstiklal Mh." },
  { firm_name: "YS Uçar Yapı 1", contact_name: "Vedat", phone: "0532 554 82 47", date: "2019-12-21", description: "Kayışdağı" },
  { firm_name: "İkizel Yapı", contact_name: "Mustafa", phone: "0216 308 83 08", date: "2020-01-25", description: "Ümraniye" },
];
