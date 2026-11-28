"use client";

import { useState, useEffect, useTransition, useMemo } from "react";
import type { Employee, EmployeeTransaction } from "@/lib/data/types";
import { formatCurrency } from "@/lib/formatters";
import { toast } from "sonner";
import {
  actionGetEmployeeTransactions,
  actionSaveEmployeeTransaction,
  actionDeleteEmployeeTransaction,
  actionUpdateEmployeeTransaction,
} from "@/lib/data/actions";
import * as XLSX from "xlsx";
import { LeaveFormModal } from "./LeaveFormModal";
import { parseLeave, printLeaveForm, leaveRangeText, leaveDurationText } from "./leave-utils";
import {
  X,
  Wallet,
  Palmtree,
  Copy,
  Check,
  Plus,
  Trash2,
  Loader2,
  Building,
  CreditCard,
  ChevronDown,
  ChevronRight,
  TrendingDown,
  CalendarDays,
  CircleAlert,
  Download,
  ShieldCheck,
  ShieldAlert,
  Scale,
  Edit3,
  Printer,
} from "lucide-react";

interface Props {
  employee: Employee;
  userName: string;
  onClose: () => void;
  onEmployeeUpdated?: (updated: Employee) => void;
  initialTab?: "advances" | "leaves" | "salary";
}

const MONTHS_TR = [
  "Ocak","Şubat","Mart","Nisan","Mayıs","Haziran",
  "Temmuz","Ağustos","Eylül","Ekim","Kasım","Aralık",
];

function monthLabel(dateStr: string) {
  try {
    const [y, m] = dateStr.split("-");
    return `${MONTHS_TR[parseInt(m, 10) - 1]} ${y}`;
  } catch {
    return dateStr;
  }
}

function monthKey(dateStr: string) {
  try {
    return dateStr.slice(0, 7); // "2026-09"
  } catch {
    return dateStr;
  }
}

function formatDate(dateStr: string) {
  try {
    const [y, m, d] = dateStr.split("-");
    return `${d} ${MONTHS_TR[parseInt(m, 10) - 1]} ${y}`;
  } catch {
    return dateStr;
  }
}

export function isAdvanceResmi(a: EmployeeTransaction): boolean {
  if (a.payment_source) return a.payment_source === "resmi";
  const desc = a.description || "";
  if (desc.includes("[RESMİ]") || desc.includes("[RESMI]")) return true;
  if (desc.includes("[GAYRİRESMİ]") || desc.includes("[GAYRIRESMI]") || desc.includes("[ELDEN]")) return false;
  return true;
}

export function EmployeeDetailDrawer({
  employee,
  userName,
  onClose,
  onEmployeeUpdated,
  initialTab = "advances",
}: Props) {
  const [activeTab, setActiveTab] = useState<"advances" | "leaves" | "salary">(initialTab);
  const [transactions, setTransactions] = useState<EmployeeTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [copiedIban, setCopiedIban] = useState(false);
  const [isPending, startTransition] = useTransition();

  // Hangi aylar açık (accordion)
  const [openMonths, setOpenMonths] = useState<Record<string, boolean>>({});

  // Yeni Avans Formu
  const [advanceDate, setAdvanceDate] = useState(new Date().toISOString().split("T")[0]);
  const [advanceAmount, setAdvanceAmount] = useState("");
  const [advancePaymentSource, setAdvancePaymentSource] = useState<"resmi" | "gayriresmi">("resmi");
  const [advanceDesc, setAdvanceDesc] = useState("");

  const [leaveModalOpen, setLeaveModalOpen] = useState(false);

  // Avans düzenleme (satır içi)
  const [editingAdvId, setEditingAdvId] = useState<string | null>(null);
  const [editAdv, setEditAdv] = useState<{ date: string; amount: string; source: "resmi" | "gayriresmi"; desc: string }>({
    date: "",
    amount: "",
    source: "resmi",
    desc: "",
  });

  // Yeni İzin Formu
  const [leaveDate, setLeaveDate] = useState(new Date().toISOString().split("T")[0]);
  const [leaveDays, setLeaveDays] = useState("1");
  const [leaveDesc, setLeaveDesc] = useState("");

  useEffect(() => {
    async function loadData() {
      setLoading(true);
      const data = await actionGetEmployeeTransactions(employee.id);
      setTransactions(data);
      setLoading(false);
      // En son ayı otomatik aç
      if (data.length > 0) {
        const latestKey = monthKey(data[0].transaction_date);
        setOpenMonths({ [latestKey]: true });
      }
    }
    loadData();
  }, [employee.id]);

  function copyIban() {
    if (!employee.iban) return;
    navigator.clipboard.writeText(employee.iban.replace(/\s+/g, ""));
    setCopiedIban(true);
    toast.success("IBAN panoya kopyalandı!");
    setTimeout(() => setCopiedIban(false), 2000);
  }

  function toggleMonth(key: string) {
    setOpenMonths((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  // Listeyi (ana tablo) senkronize et — sunucudaki gibi FARK kadar güncelle
  function notifyParent(next: EmployeeTransaction[]) {
    if (!onEmployeeUpdated) return;
    const sumAdv = (l: EmployeeTransaction[]) => l.filter((t) => t.type === "avans").reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const sumDays = (l: EmployeeTransaction[]) => l.filter((t) => t.type === "izin").reduce((s, t) => s + (Number(t.days) || 0), 0);
    const advDelta = sumAdv(next) - sumAdv(transactions);
    const dayDelta = sumDays(next) - sumDays(transactions);
    onEmployeeUpdated({
      ...employee,
      total_advances: Math.max(0, (Number(employee.total_advances) || 0) + advDelta),
      used_leave_days: Math.max(0, (Number(employee.used_leave_days) || 0) + dayDelta),
      remaining_leave_days: Math.round(((Number(employee.remaining_leave_days) || 0) - dayDelta) * 100) / 100,
    });
  }

  function cleanAdvanceDesc(desc?: string | null) {
    return (desc || "").replace(/^\[(RESMİ|RESMI|GAYRİRESMİ|GAYRIRESMI|ELDEN)\]\s*/i, "").trim();
  }

  function startEditAdvance(adv: EmployeeTransaction) {
    setEditingAdvId(adv.id);
    setEditAdv({
      date: adv.transaction_date,
      amount: String(adv.amount ?? ""),
      source: isAdvanceResmi(adv) ? "resmi" : "gayriresmi",
      desc: cleanAdvanceDesc(adv.description),
    });
  }

  function handleSaveAdvanceEdit(id: string) {
    const amt = parseFloat(editAdv.amount);
    if (!amt || amt <= 0) {
      toast.error("Geçerli bir tutar giriniz.");
      return;
    }
    if (!editAdv.date) {
      toast.error("Tarih seçiniz.");
      return;
    }
    startTransition(async () => {
      const fd = new FormData();
      fd.set("id", id);
      fd.set("employee_id", employee.id);
      fd.set("transaction_date", editAdv.date);
      fd.set("amount", String(amt));
      fd.set("payment_source", editAdv.source);
      fd.set("description", editAdv.desc.trim());
      const res = await actionUpdateEmployeeTransaction(fd);
      if (res.success && res.transaction) {
        const next = transactions.map((t) => (t.id === id ? (res.transaction as EmployeeTransaction) : t));
        setTransactions(next);
        notifyParent(next);
        setEditingAdvId(null);
        setOpenMonths((prev) => ({ ...prev, [monthKey(editAdv.date)]: true }));
        toast.success("Avans güncellendi.");
      } else {
        toast.error(res.error || "Avans güncellenemedi.");
      }
    });
  }

  function handleExportAdvancesExcel() {
    if (advances.length === 0) {
      toast.error("İndirilecek avans kaydı bulunamadı.");
      return;
    }
    const sorted = [...advances].sort((a, b) => a.transaction_date.localeCompare(b.transaction_date));
    let running = 0;
    const rows: Record<string, any>[] = sorted.map((a, idx) => {
      const amt = Number(a.amount) || 0;
      running += amt;
      const resmi = isAdvanceResmi(a);
      return {
        "Sıra": idx + 1,
        "Tarih": a.transaction_date.split("-").reverse().join("."),
        "Ay": monthLabel(a.transaction_date),
        "Ödeme Kanalı": resmi ? "Resmi (Banka)" : "Gayriresmi (Elden)",
        "Resmi Tutar (₺)": resmi ? amt : 0,
        "Elden Tutar (₺)": resmi ? 0 : amt,
        "Tutar (₺)": amt,
        "Kümülatif Toplam (₺)": running,
        "Açıklama": cleanAdvanceDesc(a.description) || "-",
        "İşlemi Yapan": a.created_by_name || "-",
      };
    });
    const legacyAdv = Math.round(((Number(employee.total_advances) || 0) - totalAdvFromTrans) * 100) / 100;
    if (legacyAdv > 0) {
      rows.push({
        "Sıra": "-",
        "Tarih": "Tarihsiz",
        "Ödeme Kanalı": "Eski kayıt (tarihsiz)",
        "Tutar (₺)": legacyAdv,
        "Kümülatif Toplam (₺)": running + legacyAdv,
        "Açıklama": "Sisteme tarihsiz girilmiş önceki avans toplamı",
      });
    }
    rows.push({});
    rows.push({
      "Ödeme Kanalı": "TOPLAM",
      "Resmi Tutar (₺)": resmiAdvances,
      "Elden Tutar (₺)": gayriresmiAdvances,
      "Tutar (₺)": totalAdvFromTrans + Math.max(0, legacyAdv),
    });

    const monthly = advanceGroups
      .slice()
      .reverse()
      .map(([key, items]) => {
        const r = items.filter(isAdvanceResmi).reduce((s, i) => s + (Number(i.amount) || 0), 0);
        const t = items.reduce((s, i) => s + (Number(i.amount) || 0), 0);
        return { "Ay": monthLabel(key), "Adet": items.length, "Resmi (₺)": r, "Elden (₺)": t - r, "Toplam (₺)": t };
      });

    const info = [
      { "Bilgi": "Personel", "Değer": employee.full_name },
      { "Bilgi": "Görev", "Değer": employee.position || "-" },
      { "Bilgi": "Resmi Maaş (₺)", "Değer": official },
      { "Bilgi": "Elden Maaş (₺)", "Değer": unofficial },
      { "Bilgi": "Toplam Maaş (₺)", "Değer": totalSalary },
      { "Bilgi": "Resmi Avans Toplamı (₺)", "Değer": resmiAdvances },
      { "Bilgi": "Elden Avans Toplamı (₺)", "Değer": gayriresmiAdvances },
      { "Bilgi": "Toplam Avans (₺)", "Değer": totalAdvFromTrans },
      { "Bilgi": "Kalan Resmi Maaş (₺)", "Değer": remainingOfficial },
      { "Bilgi": "Kalan Elden Maaş (₺)", "Değer": remainingUnofficial },
      { "Bilgi": "Rapor Tarihi", "Değer": new Date().toLocaleDateString("tr-TR") },
    ];

    const wb = XLSX.utils.book_new();
    const ws1 = XLSX.utils.json_to_sheet(rows);
    ws1["!cols"] = [{ wch: 5 }, { wch: 11 }, { wch: 13 }, { wch: 18 }, { wch: 15 }, { wch: 15 }, { wch: 13 }, { wch: 19 }, { wch: 32 }, { wch: 16 }];
    XLSX.utils.book_append_sheet(wb, ws1, "Avans_Dokumu");
    const ws2 = XLSX.utils.json_to_sheet(monthly);
    ws2["!cols"] = [{ wch: 15 }, { wch: 7 }, { wch: 14 }, { wch: 14 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(wb, ws2, "Aylik_Ozet");
    const ws3 = XLSX.utils.json_to_sheet(info);
    ws3["!cols"] = [{ wch: 26 }, { wch: 24 }];
    XLSX.utils.book_append_sheet(wb, ws3, "Personel_Ozeti");
    XLSX.writeFile(wb, `${employee.full_name.replace(/\s+/g, "_")}_Avans_Dokumu.xlsx`);
    toast.success("Avans dökümü Excel olarak indirildi.");
  }

  const advances = useMemo(
    () => transactions.filter((t) => t.type === "avans").sort((a, b) => b.transaction_date.localeCompare(a.transaction_date)),
    [transactions]
  );
  const leaves = useMemo(
    () => transactions.filter((t) => t.type === "izin").sort((a, b) => b.transaction_date.localeCompare(a.transaction_date)),
    [transactions]
  );

  // ─── İzin özeti ───────────────────────────────────────────────
  const totalLeaveEntitlement =
    (Number(employee.used_leave_days) || 0) + (Number(employee.remaining_leave_days) || 0);
  const usedLeaveDaysFromTrans = leaves.reduce((s, l) => s + (Number(l.days) || 0), 0);
  const usedLeaveDays = Math.max(Number(employee.used_leave_days) || 0, usedLeaveDaysFromTrans);
  const remainingLeaveDays = Math.round((totalLeaveEntitlement - usedLeaveDays) * 100) / 100; // eksiye düşebilir

  // ─── Avans özeti (Resmi vs Gayriresmi ayrımı) ──────────────────
  const official = Number(employee.official_salary) || 0;
  const unofficial = Number(employee.unofficial_salary) || 0;
  const totalSalary = Number(employee.salary) || (official + unofficial);

  const resmiAdvances = useMemo(
    () => advances.filter(isAdvanceResmi).reduce((s, a) => s + (Number(a.amount) || 0), 0),
    [advances]
  );
  const gayriresmiAdvances = useMemo(
    () => advances.filter((a) => !isAdvanceResmi(a)).reduce((s, a) => s + (Number(a.amount) || 0), 0),
    [advances]
  );

  const totalAdvFromTrans = resmiAdvances + gayriresmiAdvances;
  const totalAdvances = Math.max(Number(employee.total_advances) || 0, totalAdvFromTrans);

  // Kalanlar
  const remainingOfficial = official - resmiAdvances;
  const remainingUnofficial = unofficial - gayriresmiAdvances;
  const netSalaryToPay = Math.max(0, totalSalary - totalAdvances);
  const totalRemainingDebt = remainingOfficial + remainingUnofficial;

  // Bu ayın avansı
  const thisMonthKey = new Date().toISOString().slice(0, 7);
  const thisMonthAdvances = advances
    .filter((a) => monthKey(a.transaction_date) === thisMonthKey)
    .reduce((s, a) => s + (Number(a.amount) || 0), 0);

  // ─── Aylara göre gruplama ─────────────────────────────────────
  function groupByMonth(items: EmployeeTransaction[]) {
    const groups: Record<string, EmployeeTransaction[]> = {};
    for (const item of items) {
      const key = monthKey(item.transaction_date);
      if (!groups[key]) groups[key] = [];
      groups[key].push(item);
    }
    // En yeni ay üste
    return Object.entries(groups).sort(([a], [b]) => b.localeCompare(a));
  }

  const advanceGroups = useMemo(() => groupByMonth(advances), [advances]);
  const leaveGroups = useMemo(() => groupByMonth(leaves), [leaves]);

  async function handleAddAdvance(e: React.FormEvent) {
    e.preventDefault();
    const amt = parseFloat(advanceAmount);
    if (!amt || amt <= 0) {
      toast.error("Lütfen geçerli bir avans tutarı giriniz.");
      return;
    }
    startTransition(async () => {
      const formData = new FormData();
      formData.set("employee_id", employee.id);
      formData.set("type", "avans");
      formData.set("transaction_date", advanceDate);
      formData.set("amount", String(amt));
      formData.set("payment_source", advancePaymentSource);
      formData.set("description", advanceDesc.trim());
      const res = await actionSaveEmployeeTransaction(formData);
      if (res.success && res.transaction) {
        const next = [res.transaction!, ...transactions];
        setTransactions(next);
        notifyParent(next);
        setAdvanceAmount("");
        setAdvanceDesc("");
        // Yeni avansın ayını aç
        const newKey = monthKey(advanceDate);
        setOpenMonths((prev) => ({ ...prev, [newKey]: true }));
        toast.success(`Avans (${advancePaymentSource === "resmi" ? "Resmi / Banka" : "Gayriresmi / Elden"}) başarıyla eklendi!`);
      } else {
        toast.error(res.error || "Avans kaydedilemedi.");
      }
    });
  }

  async function handleAddLeave(e: React.FormEvent) {
    e.preventDefault();
    const days = parseFloat(leaveDays);
    if (!days || days <= 0) {
      toast.error("Lütfen geçerli bir gün sayısı giriniz.");
      return;
    }
    startTransition(async () => {
      const formData = new FormData();
      formData.set("employee_id", employee.id);
      formData.set("type", "izin");
      formData.set("transaction_date", leaveDate);
      formData.set("days", String(days));
      formData.set("description", leaveDesc.trim());
      const res = await actionSaveEmployeeTransaction(formData);
      if (res.success && res.transaction) {
        const next = [res.transaction!, ...transactions];
        setTransactions(next);
        notifyParent(next);
        setLeaveDays("1");
        setLeaveDesc("");
        const newKey = monthKey(leaveDate);
        setOpenMonths((prev) => ({ ...prev, [newKey]: true }));
        toast.success("İzin kaydı başarıyla eklendi!");
      } else {
        toast.error(res.error || "İzin kaydedilemedi.");
      }
    });
  }

  async function handleDeleteTransaction(id: string) {
    if (!confirm("Bu kaydı silmek istediğinize emin misiniz?")) return;
    startTransition(async () => {
      const res = await actionDeleteEmployeeTransaction(id, employee.id);
      if (res.success) {
        const next = transactions.filter((t) => t.id !== id);
        setTransactions(next);
        notifyParent(next);
        toast.success("Kayıt silindi.");
      } else {
        toast.error("Silinemedi.");
      }
    });
  }

  function handleExportLeavesExcel() {
    if (leaves.length === 0) {
      toast.error("İndirilecek izin kaydı bulunamadı.");
      return;
    }
    const rows = leaves.map((item, idx) => {
      const m = parseLeave(item);
      return {
      "Sıra": idx + 1,
      "Personel Adı": employee.full_name,
      "Görev": employee.position,
      "İzin Türü": m.type,
      "Şekil": m.mode === "saatlik" ? "Saatlik" : "Günlük",
      "Başlangıç": m.start,
      "Bitiş": m.end,
      "İşe Dönüş": m.returnDate,
      "Saat": m.mode === "saatlik" ? `${m.startTime}-${m.endTime}` : "",
      "Süre (Saat)": m.mode === "saatlik" ? m.hours : "",
      "Süre (Gün)": m.days,
      "Yıllık İzinden Düşüldü": m.deduct ? "Evet" : "Hayır",
      "İzin Sebebi / Açıklama": m.note || "-",
      "İşlemi Yapan": item.created_by_name || "-",
      "Kayıt Tarihi": item.created_at ? item.created_at.substring(0, 10) : "",
      };
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Izin_Gecmisi");
    XLSX.writeFile(wb, `${employee.full_name.replace(/\s+/g, "_")}_Izin_Gecmisi.xlsx`);
    toast.success("İzin geçmişi Excel olarak indirildi.");
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex justify-end animate-in fade-in duration-200">
      <div className="bg-white w-full max-w-2xl h-full shadow-2xl flex flex-col border-l border-border animate-in slide-in-from-right duration-200 overflow-hidden">

        {/* ── BAŞLIK ── */}
        <div className="p-5 border-b border-border flex items-center justify-between bg-surface/40">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-brand-navy text-brand-gold flex items-center justify-center font-bold text-base shadow-xs">
              {employee.full_name.charAt(0).toUpperCase()}
            </div>
            <div>
              <h2 className="text-base font-bold text-text flex items-center gap-2">
                {employee.full_name}
                <span className="text-[11px] font-semibold text-brand-navy bg-brand-navy/10 px-2 py-0.5 rounded-full">
                  {employee.position}
                </span>
                {employee.insurance_status === "sigortali" ? (
                  <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full flex items-center gap-1">
                    <ShieldCheck size={11} className="text-emerald-600" /> Sigortalı
                  </span>
                ) : (
                  <span className="text-[10px] font-bold text-slate-600 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-full flex items-center gap-1">
                    <ShieldAlert size={11} className="text-slate-400" /> Sigortasız
                  </span>
                )}
              </h2>
              <p className="text-xs text-text-muted flex items-center gap-2 mt-0.5">
                {employee.phone && <span>Tel: {employee.phone}</span>}
                {employee.start_date && <span>• İşe Başlama: {formatDate(employee.start_date)}</span>}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-text-muted hover:text-text hover:bg-surface rounded-xl transition"
          >
            <X size={20} />
          </button>
        </div>

        {/* ── GÖVDE ── */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">

          {/* IBAN & MAAŞ KARTI */}
          <div className="bg-surface/50 border border-border rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <CreditCard size={18} className="text-brand-navy" />
                <span className="text-xs font-semibold text-text-muted uppercase">Banka IBAN:</span>
                <span className="font-mono text-xs font-bold text-text tracking-wider">
                  {employee.iban || "Henüz IBAN girilmemiş"}
                </span>
              </div>
              {employee.iban && (
                <button
                  type="button"
                  onClick={copyIban}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-navy bg-white hover:bg-neutral-100 border border-border px-3 py-1.5 rounded-lg transition shadow-2xs cursor-pointer"
                >
                  {copiedIban ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                  <span>{copiedIban ? "Kopyalandı!" : "IBAN Kopyala"}</span>
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="bg-white p-3 rounded-xl border border-border">
                <span className="text-text-muted block text-[10px] font-semibold uppercase">Resmi (Banka)</span>
                <strong className="text-sm font-bold text-text font-mono mt-0.5 block">{formatCurrency(official)}</strong>
                <span className="text-[10px] text-blue-600 font-semibold block mt-0.5">Kalan: {formatCurrency(remainingOfficial)}</span>
              </div>
              <div className="bg-white p-3 rounded-xl border border-border">
                <span className="text-text-muted block text-[10px] font-semibold uppercase">Elden (Gayriresmi)</span>
                <strong className="text-sm font-bold text-text font-mono mt-0.5 block">{formatCurrency(unofficial)}</strong>
                <span className="text-[10px] text-amber-600 font-semibold block mt-0.5">Kalan: {formatCurrency(remainingUnofficial)}</span>
              </div>
              <div className="bg-white p-3 rounded-xl border border-border">
                <span className="text-text-muted block text-[10px] font-semibold uppercase">Toplam Net Maaş</span>
                <strong className="text-sm font-black text-brand-navy font-mono mt-0.5 block">{formatCurrency(totalSalary)}</strong>
                <span className="text-[10px] text-text-muted font-medium block mt-0.5">Avans: -{formatCurrency(totalAdvances)}</span>
              </div>
              <div className={`p-3 rounded-xl border ${totalRemainingDebt > 0 ? "bg-emerald-50 border-emerald-200 text-emerald-900" : totalRemainingDebt < 0 ? "bg-rose-50 border-rose-200 text-rose-900" : "bg-slate-50 border-slate-200 text-slate-800"}`}>
                <span className="block text-[10px] font-bold uppercase">Şirket Kalan Borcu</span>
                <strong className="text-sm font-black font-mono mt-0.5 block">{formatCurrency(totalRemainingDebt)}</strong>
                <span className="text-[10px] font-semibold block mt-0.5">
                  {totalRemainingDebt > 0 ? "Personele Ödenecek" : totalRemainingDebt < 0 ? "Fazla Avans Verilmiş" : "Borç Yok / Kapalı"}
                </span>
              </div>
            </div>
          </div>

          {/* SEKMELER */}
          <div className="flex border-b border-border">
            <button
              onClick={() => setActiveTab("leaves")}
              className={`flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold border-b-2 transition ${
                activeTab === "leaves"
                  ? "border-blue-600 text-blue-700"
                  : "border-transparent text-text-muted hover:text-text"
              }`}
            >
              <Palmtree size={15} />
              İzin Geçmişi
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${activeTab === "leaves" ? "bg-blue-100 text-blue-700" : "bg-surface text-text-muted"}`}>
                {leaves.length}
              </span>
            </button>
            <button
              onClick={() => setActiveTab("advances")}
              className={`flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold border-b-2 transition ${
                activeTab === "advances"
                  ? "border-amber-600 text-amber-700"
                  : "border-transparent text-text-muted hover:text-text"
              }`}
            >
              <Wallet size={15} />
              Avans Geçmişi
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${activeTab === "advances" ? "bg-amber-100 text-amber-700" : "bg-surface text-text-muted"}`}>
                {advances.length}
              </span>
            </button>
            <button
              onClick={() => setActiveTab("salary")}
              className={`flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold border-b-2 transition ${
                activeTab === "salary"
                  ? "border-brand-navy text-brand-navy"
                  : "border-transparent text-text-muted hover:text-text"
              }`}
            >
              <Building size={15} />
              Bordro
            </button>
          </div>

          {/* ── SEKME: İZİN GEÇMİŞİ ── */}
          {activeTab === "leaves" && (
            <div className="space-y-4">

              {/* İzin Özet Kartları */}
              <div className="grid grid-cols-3 gap-3">
                <div className="bg-blue-50 border border-blue-200 rounded-2xl p-4 text-center">
                  <CalendarDays size={20} className="text-blue-500 mx-auto mb-1" />
                  <div className="text-[10px] font-bold text-blue-700 uppercase mb-1">Toplam Hak</div>
                  <div className="text-2xl font-black text-blue-800">{totalLeaveEntitlement || "—"}</div>
                  <div className="text-[10px] text-blue-600 mt-0.5">gün</div>
                </div>
                <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 text-center">
                  <TrendingDown size={20} className="text-rose-500 mx-auto mb-1" />
                  <div className="text-[10px] font-bold text-rose-700 uppercase mb-1">Kullanılan</div>
                  <div className="text-2xl font-black text-rose-700">{usedLeaveDays}</div>
                  <div className="text-[10px] text-rose-600 mt-0.5">gün ({leaveGroups.length} dönem)</div>
                </div>
                <div className={`rounded-2xl p-4 text-center border ${remainingLeaveDays > 0 ? "bg-emerald-50 border-emerald-200" : remainingLeaveDays < 0 ? "bg-rose-50 border-rose-300" : "bg-gray-50 border-gray-200"}`}>
                  <Palmtree size={20} className={`mx-auto mb-1 ${remainingLeaveDays > 0 ? "text-emerald-500" : "text-gray-400"}`} />
                  <div className={`text-[10px] font-bold uppercase mb-1 ${remainingLeaveDays > 0 ? "text-emerald-700" : "text-gray-500"}`}>Kalan</div>
                  <div className={`text-2xl font-black ${remainingLeaveDays > 0 ? "text-emerald-800" : remainingLeaveDays < 0 ? "text-rose-700" : "text-gray-500"}`}>{remainingLeaveDays}</div>
                  <div className={`text-[10px] mt-0.5 ${remainingLeaveDays > 0 ? "text-emerald-600" : "text-gray-400"}`}>{remainingLeaveDays < 0 ? "gün (hak aşıldı)" : "gün bakiye"}</div>
                </div>
              </div>

              {/* Yeni İzin Formu */}
              <button
                type="button"
                onClick={() => setLeaveModalOpen(true)}
                className="w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black py-3 rounded-2xl transition shadow-xs cursor-pointer"
              >
                <Plus size={15} /> İzin Gir (Günlük / Saatlik) & Form Yazdır
              </button>

              {/* İzin Geçmişi Başlığı ve Excel İndir */}
              <div className="flex items-center justify-between pt-1">
                <span className="text-xs font-bold text-text flex items-center gap-1.5 uppercase tracking-wide">
                  <Palmtree size={14} className="text-blue-600" />
                  Kayıtlı İzin Geçmişi Dökümü
                </span>
                {leaves.length > 0 && (
                  <button
                    type="button"
                    onClick={handleExportLeavesExcel}
                    className="flex items-center gap-1.5 text-[11px] font-bold text-blue-700 hover:text-blue-900 bg-blue-50 hover:bg-blue-100 border border-blue-200 px-3 py-1.5 rounded-lg transition shadow-2xs cursor-pointer"
                    title="Bu personelin tüm izin dökümünü Excel dosyası olarak indir"
                  >
                    <Download size={13} />
                    İzinleri Excel'e İndir
                  </button>
                )}
              </div>

              {/* İzin Geçmişi - Aylara Göre Accordion */}
              {loading ? (
                <div className="flex items-center justify-center py-10 text-text-muted">
                  <Loader2 size={20} className="animate-spin mr-2" /> Yükleniyor…
                </div>
              ) : leaveGroups.length === 0 ? (
                <div className="text-center py-10 text-text-muted text-sm">
                  <Palmtree size={32} className="mx-auto mb-2 opacity-30" />
                  Henüz kayıtlı izin hareketi bulunmuyor.
                </div>
              ) : (
                <div className="space-y-2">
                  {leaveGroups.map(([key, items]) => {
                    const monthTotal = Math.round(items.reduce((s, i) => s + (parseLeave(i).days || 0), 0) * 100) / 100;
                    const isOpen = !!openMonths[key];
                    return (
                      <div key={key} className="border border-border rounded-xl overflow-hidden">
                        {/* Ay başlığı */}
                        <button
                          type="button"
                          onClick={() => toggleMonth(key)}
                          className="w-full flex items-center justify-between px-4 py-3 bg-surface/60 hover:bg-surface transition text-left"
                        >
                          <div className="flex items-center gap-2">
                            {isOpen ? <ChevronDown size={15} className="text-blue-600" /> : <ChevronRight size={15} className="text-text-muted" />}
                            <span className="text-sm font-bold text-text">{monthLabel(key)}</span>
                            <span className="text-[10px] bg-blue-100 text-blue-700 font-bold px-2 py-0.5 rounded-full">
                              {items.length} kayıt
                            </span>
                          </div>
                          <span className="text-base font-black text-blue-700">
                            {monthTotal} Gün
                          </span>
                        </button>
                        {/* İzin satırları */}
                        {isOpen && (
                          <table className="w-full text-left text-xs">
                            <thead className="bg-white border-t border-border">
                              <tr className="text-text-muted font-semibold uppercase">
                                <th className="py-2 px-4">Tarih</th>
                                <th className="py-2 px-4">Tür / Açıklama</th>
                                <th className="py-2 px-4 text-center">Süre</th>
                                <th className="py-2 px-4 text-center w-24">İşlem</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-border">
                              {items.map((l) => {
                                const meta = parseLeave(l);
                                return (
                                  <tr key={l.id} className="hover:bg-blue-50/30">
                                    <td className="py-2.5 px-4 font-semibold text-text whitespace-nowrap">
                                      {leaveRangeText(meta)}
                                      {meta.mode === "saatlik" && meta.startTime && (
                                        <div className="text-[10px] text-text-muted font-normal">
                                          {meta.startTime}–{meta.endTime}
                                        </div>
                                      )}
                                    </td>
                                    <td className="py-2.5 px-4 text-text-muted">
                                      <span className="text-[10px] font-bold text-blue-800 bg-blue-50 border border-blue-200 rounded px-1.5 py-0.5 mr-1">
                                        {meta.type}
                                        {meta.mode === "saatlik" ? " · Saatlik" : ""}
                                      </span>
                                      {!meta.deduct && <span className="text-[10px] font-bold text-slate-500 mr-1">(izinden düşülmedi)</span>}
                                      {meta.note || ""}
                                    </td>
                                    <td className="py-2.5 px-4 text-center">
                                      <span className="inline-flex items-center justify-center bg-blue-100 text-blue-800 font-black text-xs px-2.5 py-1 rounded-lg whitespace-nowrap">
                                        {leaveDurationText(meta).replace(/ \(.*\)/, "")}
                                      </span>
                                    </td>
                                    <td className="py-2.5 px-4 text-center whitespace-nowrap">
                                      <button
                                        type="button"
                                        onClick={() => printLeaveForm({ employee, tx: l, preparedBy: userName, remainingAfter: remainingLeaveDays })}
                                        className="text-text-muted hover:text-emerald-700 transition p-1 cursor-pointer"
                                        title="İzin formunu yazdır"
                                      >
                                        <Printer size={13} />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteTransaction(l.id)}
                                        disabled={isPending}
                                        className="text-text-muted hover:text-rose-600 transition p-1"
                                        title="Sil"
                                      >
                                        <Trash2 size={13} />
                                      </button>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Kümülatif özet şeridi */}
              {leaveGroups.length > 0 && (
                <div className="flex items-center justify-between bg-blue-900 text-white rounded-2xl px-5 py-3 text-sm font-bold">
                  <span>Toplam Kullanılan İzin:</span>
                  <span className="text-lg font-black text-blue-200">{usedLeaveDays} Gün</span>
                  <span className="text-blue-300 text-xs">→ Kalan: <strong className="text-white text-base">{remainingLeaveDays} Gün</strong></span>
                </div>
              )}
            </div>
          )}

          {/* ── SEKME: AVANS GEÇMİŞİ ── */}
          {activeTab === "advances" && (
            <div className="space-y-4">

              {/* Avans Özet Kartları (Resmi vs Gayriresmi) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="bg-blue-50 border border-blue-200 rounded-2xl p-3.5 text-center">
                  <div className="flex items-center justify-center gap-1.5 text-[11px] font-bold text-blue-800 uppercase mb-1">
                    <span>🏦 Resmi (Banka)</span>
                  </div>
                  <div className="text-lg font-black text-blue-900">{formatCurrency(resmiAdvances)}</div>
                  <div className="text-[11px] text-blue-700 font-semibold mt-1 pt-1 border-t border-blue-200/60">
                    Kalan Resmi Maaş: <strong className={remainingOfficial >= 0 ? "text-blue-950" : "text-rose-600"}>{formatCurrency(remainingOfficial)}</strong>
                  </div>
                </div>

                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 text-center">
                  <div className="flex items-center justify-center gap-1.5 text-[11px] font-bold text-amber-800 uppercase mb-1">
                    <span>💵 Gayriresmi (Elden)</span>
                  </div>
                  <div className="text-lg font-black text-amber-900">{formatCurrency(gayriresmiAdvances)}</div>
                  <div className="text-[11px] text-amber-700 font-semibold mt-1 pt-1 border-t border-amber-200/60">
                    Kalan Elden Maaş: <strong className={remainingUnofficial >= 0 ? "text-amber-950" : "text-rose-600"}>{formatCurrency(remainingUnofficial)}</strong>
                  </div>
                </div>

                <div className={`rounded-2xl p-3.5 text-center border ${totalRemainingDebt > 0 ? "bg-emerald-50 border-emerald-200 text-emerald-900" : totalRemainingDebt < 0 ? "bg-rose-50 border-rose-200 text-rose-900" : "bg-slate-50 border-slate-200 text-slate-800"}`}>
                  <div className="flex items-center justify-center gap-1.5 text-[11px] font-bold uppercase mb-1">
                    <Scale size={13} />
                    <span>Toplam Kalan Borç</span>
                  </div>
                  <div className="text-lg font-black font-mono">{formatCurrency(totalRemainingDebt)}</div>
                  <div className="text-[11px] font-semibold mt-1 pt-1 border-t border-current/20">
                    Toplam Avans: {formatCurrency(totalAdvances)}
                  </div>
                </div>
              </div>

              {/* Yeni Avans Formu */}
              <form onSubmit={handleAddAdvance} className="bg-amber-50/40 border border-amber-200 rounded-2xl p-4 space-y-3">
                <h4 className="text-xs font-bold text-amber-900 flex items-center gap-1.5 uppercase">
                  <Plus size={14} /> Yeni Avans Girişi
                </h4>

                {/* Ödeme Kaynağı Seçimi (Resmi vs Gayriresmi) */}
                <div>
                  <label className="block text-[11px] font-bold text-text-muted mb-1.5">
                    Ödeme Kanalı (Para Nasıl Verildi?) *
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setAdvancePaymentSource("resmi")}
                      className={`flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        advancePaymentSource === "resmi"
                          ? "bg-blue-600 text-white border-blue-600 shadow-2xs"
                          : "bg-white text-blue-900 border-border hover:bg-blue-50"
                      }`}
                    >
                      🏦 Resmi (Banka Hesabından)
                    </button>
                    <button
                      type="button"
                      onClick={() => setAdvancePaymentSource("gayriresmi")}
                      className={`flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        advancePaymentSource === "gayriresmi"
                          ? "bg-amber-600 text-white border-amber-600 shadow-2xs"
                          : "bg-white text-amber-900 border-border hover:bg-amber-50"
                      }`}
                    >
                      💵 Gayriresmi (Elden / Nakit)
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-text-muted mb-1">Tarih</label>
                    <input
                      type="date"
                      value={advanceDate}
                      onChange={(e) => setAdvanceDate(e.target.value)}
                      required
                      className="w-full text-xs border border-border rounded-lg px-2.5 py-1.5 bg-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-text-muted mb-1">Avans Tutarı (₺) *</label>
                    <input
                      type="number"
                      step="any"
                      min="1"
                      placeholder="Örn: 5000"
                      value={advanceAmount}
                      onChange={(e) => setAdvanceAmount(e.target.value)}
                      required
                      className="w-full text-xs border border-border rounded-lg px-2.5 py-1.5 bg-white font-bold outline-none focus:border-amber-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-text-muted mb-1">Neden / Açıklama</label>
                    <input
                      type="text"
                      placeholder="Acil ihtiyaç, bayram harçlığı..."
                      value={advanceDesc}
                      onChange={(e) => setAdvanceDesc(e.target.value)}
                      className="w-full text-xs border border-border rounded-lg px-2.5 py-1.5 bg-white outline-none"
                    />
                  </div>
                </div>
                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    disabled={isPending}
                    className="bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold px-4 py-2 rounded-xl transition flex items-center gap-1.5 shadow-2xs cursor-pointer"
                  >
                    {isPending ? <Loader2 size={13} className="animate-spin" /> : <Plus size={14} />}
                    Avansı Kaydet
                  </button>
                </div>
              </form>

              {/* Avans Dökümü Başlığı + Excel */}
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-black text-text uppercase flex items-center gap-1.5">
                  <Wallet size={14} className="text-amber-600" /> Avans Dökümü
                  <span className="text-[10px] font-semibold text-text-muted normal-case">(satırdaki kalem ile tarih/kanal/tutar düzenlenebilir)</span>
                </h4>
                <button
                  type="button"
                  onClick={handleExportAdvancesExcel}
                  className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold px-3 py-1.5 rounded-lg transition shadow-2xs cursor-pointer"
                >
                  <Download size={13} /> Excel&apos;e Aktar
                </button>
              </div>

              {/* Avans Geçmişi - Aylara Göre Accordion */}
              {loading ? (
                <div className="flex items-center justify-center py-10 text-text-muted">
                  <Loader2 size={20} className="animate-spin mr-2" /> Yükleniyor…
                </div>
              ) : advanceGroups.length === 0 ? (
                <div className="text-center py-10 text-text-muted text-sm">
                  <Wallet size={32} className="mx-auto mb-2 opacity-30" />
                  Henüz kayıtlı avans hareketi bulunmuyor.
                </div>
              ) : (
                <div className="space-y-2">
                  {advanceGroups.map(([key, items]) => {
                    const monthTotal = items.reduce((s, i) => s + (Number(i.amount) || 0), 0);
                    const isOpen = !!openMonths[key];
                    return (
                      <div key={key} className="border border-border rounded-xl overflow-hidden">
                        <button
                          type="button"
                          onClick={() => toggleMonth(key)}
                          className="w-full flex items-center justify-between px-4 py-3 bg-surface/60 hover:bg-surface transition text-left"
                        >
                          <div className="flex items-center gap-2">
                            {isOpen ? <ChevronDown size={15} className="text-amber-600" /> : <ChevronRight size={15} className="text-text-muted" />}
                            <span className="text-sm font-bold text-text">{monthLabel(key)}</span>
                            <span className="text-[10px] bg-amber-100 text-amber-700 font-bold px-2 py-0.5 rounded-full">
                              {items.length} kayıt
                            </span>
                          </div>
                          <span className="text-base font-black text-amber-700">
                            {formatCurrency(monthTotal)}
                          </span>
                        </button>
                        {isOpen && (
                          <table className="w-full text-left text-xs">
                            <thead className="bg-white border-t border-border">
                              <tr className="text-text-muted font-semibold uppercase">
                                <th className="py-2 px-4">Tarih</th>
                                <th className="py-2 px-4">Ödeme Kanalı</th>
                                <th className="py-2 px-4">Neden / Açıklama</th>
                                <th className="py-2 px-4 text-right">Tutar</th>
                                <th className="py-2 px-4 text-center w-10">Sil</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-border">
                              {items.map((adv) => {
                                const isResmi = isAdvanceResmi(adv);
                                const cleanDesc = (adv.description || "")
                                  .replace(/^\[(RESMİ|RESMI|GAYRİRESMİ|GAYRIRESMI|ELDEN)\]\s*/i, "")
                                  .trim();

                                if (editingAdvId === adv.id) {
                                  return (
                                    <tr key={adv.id} className="bg-amber-50/60">
                                      <td className="py-2 px-2">
                                        <input
                                          type="date"
                                          value={editAdv.date}
                                          onChange={(e) => setEditAdv({ ...editAdv, date: e.target.value })}
                                          className="w-full text-xs border border-amber-300 rounded-md px-1.5 py-1 bg-white outline-none"
                                        />
                                      </td>
                                      <td className="py-2 px-2">
                                        <select
                                          value={editAdv.source}
                                          onChange={(e) => setEditAdv({ ...editAdv, source: e.target.value as "resmi" | "gayriresmi" })}
                                          className="w-full text-xs border border-amber-300 rounded-md px-1.5 py-1 bg-white outline-none font-semibold"
                                        >
                                          <option value="resmi">🏦 Resmi (Banka)</option>
                                          <option value="gayriresmi">💵 Gayriresmi (Elden)</option>
                                        </select>
                                      </td>
                                      <td className="py-2 px-2">
                                        <input
                                          type="text"
                                          value={editAdv.desc}
                                          onChange={(e) => setEditAdv({ ...editAdv, desc: e.target.value })}
                                          placeholder="Açıklama"
                                          className="w-full text-xs border border-amber-300 rounded-md px-1.5 py-1 bg-white outline-none"
                                        />
                                      </td>
                                      <td className="py-2 px-2">
                                        <input
                                          type="number"
                                          step="any"
                                          min="1"
                                          value={editAdv.amount}
                                          onChange={(e) => setEditAdv({ ...editAdv, amount: e.target.value })}
                                          className="w-24 ml-auto block text-xs text-right border border-amber-300 rounded-md px-1.5 py-1 bg-white outline-none font-bold"
                                        />
                                      </td>
                                      <td className="py-2 px-2 text-center whitespace-nowrap">
                                        <button
                                          type="button"
                                          onClick={() => handleSaveAdvanceEdit(adv.id)}
                                          disabled={isPending}
                                          className="text-white bg-emerald-600 hover:bg-emerald-700 rounded-md p-1 mr-1 cursor-pointer"
                                          title="Kaydet"
                                        >
                                          {isPending ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setEditingAdvId(null)}
                                          className="text-text-muted hover:text-text bg-white border border-border rounded-md p-1 cursor-pointer"
                                          title="Vazgeç"
                                        >
                                          <X size={13} />
                                        </button>
                                      </td>
                                    </tr>
                                  );
                                }

                                return (
                                  <tr key={adv.id} className="hover:bg-amber-50/30">
                                    <td className="py-2.5 px-4 font-semibold text-text whitespace-nowrap">
                                      {formatDate(adv.transaction_date)}
                                    </td>
                                    <td className="py-2.5 px-4 whitespace-nowrap">
                                      {isResmi ? (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                                          🏦 Resmi (Banka)
                                        </span>
                                      ) : (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                          💵 Gayriresmi (Elden)
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-2.5 px-4 text-text-muted">
                                      {cleanDesc || <span className="italic opacity-50">—</span>}
                                    </td>
                                    <td className="py-2.5 px-4 text-right font-mono font-black text-rose-700 whitespace-nowrap">
                                      {formatCurrency(adv.amount)}
                                    </td>
                                    <td className="py-2.5 px-4 text-center whitespace-nowrap">
                                      <button
                                        type="button"
                                        onClick={() => startEditAdvance(adv)}
                                        disabled={isPending}
                                        className="text-text-muted hover:text-brand-navy transition p-1 cursor-pointer"
                                        title="Düzenle (tarih, kanal, tutar)"
                                      >
                                        <Edit3 size={13} />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteTransaction(adv.id)}
                                        disabled={isPending}
                                        className="text-text-muted hover:text-rose-600 transition p-1 cursor-pointer"
                                        title="Sil"
                                      >
                                        <Trash2 size={13} />
                                      </button>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Kümülatif özet şeridi */}
              {advanceGroups.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900 text-white rounded-2xl p-4 text-xs font-bold">
                  <div>
                    <span className="text-slate-400 block text-[10px]">Toplam Çekilen Avans:</span>
                    <span className="text-base font-black text-amber-400 font-mono">{formatCurrency(totalAdvances)}</span>
                    <span className="text-[10px] text-slate-400 ml-2">
                      (Resmi: {formatCurrency(resmiAdvances)} • Elden: {formatCurrency(gayriresmiAdvances)})
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-slate-400 block text-[10px]">Şirket Kalan Net Borcu:</span>
                    <span className={`text-base font-black font-mono ${totalRemainingDebt >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                      {formatCurrency(totalRemainingDebt)}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ── SEKME: BORDRO & MUTABAKAT ── */}
          {activeTab === "salary" && (
            <div className="space-y-4">
              <div className="bg-white border border-border rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-border pb-3">
                  <h4 className="text-xs font-bold text-text uppercase tracking-wider flex items-center gap-2">
                    <Building size={16} className="text-brand-navy" />
                    Personel Bordro & Maaş Hesabı Detayları
                  </h4>
                  <div className="flex items-center gap-1.5 text-xs font-bold text-text-muted">
                    <Scale size={14} className="text-brand-navy" />
                    Resmi / Gayriresmi Mutabakat
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Resmi (Banka) Kolonu */}
                  <div className="bg-blue-50/50 border border-blue-200 rounded-xl p-4 space-y-2.5">
                    <div className="flex items-center justify-between border-b border-blue-200/60 pb-2">
                      <span className="font-bold text-xs text-blue-950 flex items-center gap-1.5">
                        🏦 Resmi (Banka) Hesabı
                      </span>
                      <span className="text-[10px] font-bold bg-blue-100 text-blue-800 px-2 py-0.5 rounded-full">
                        Banka Kayıtlı
                      </span>
                    </div>
                    <div className="flex justify-between items-center text-xs">
                      <span className="text-blue-900">Resmi Banka Maaşı:</span>
                      <strong className="font-mono text-sm text-blue-950">{formatCurrency(official)}</strong>
                    </div>
                    <div className="flex justify-between items-center text-xs">
                      <span className="text-amber-800">Verilen Resmi Avanslar:</span>
                      <strong className="font-mono text-sm text-amber-700">-{formatCurrency(resmiAdvances)}</strong>
                    </div>
                    <div className="flex justify-between items-center text-xs pt-2 border-t border-blue-200/70 font-bold">
                      <span className="text-blue-950">Kalan Resmi Maaş Borcu:</span>
                      <strong className={`font-mono text-base ${remainingOfficial >= 0 ? "text-blue-900" : "text-rose-600"}`}>
                        {formatCurrency(remainingOfficial)}
                      </strong>
                    </div>
                  </div>

                  {/* Gayriresmi (Elden) Kolonu */}
                  <div className="bg-amber-50/50 border border-amber-200 rounded-xl p-4 space-y-2.5">
                    <div className="flex items-center justify-between border-b border-amber-200/60 pb-2">
                      <span className="font-bold text-xs text-amber-950 flex items-center gap-1.5">
                        💵 Gayriresmi (Elden / Nakit) Hesabı
                      </span>
                      <span className="text-[10px] font-bold bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full">
                        Elden / Nakit
                      </span>
                    </div>
                    <div className="flex justify-between items-center text-xs">
                      <span className="text-amber-900">Elden Anlaşılan Maaş:</span>
                      <strong className="font-mono text-sm text-amber-950">{formatCurrency(unofficial)}</strong>
                    </div>
                    <div className="flex justify-between items-center text-xs">
                      <span className="text-amber-800">Verilen Elden Avanslar:</span>
                      <strong className="font-mono text-sm text-amber-700">-{formatCurrency(gayriresmiAdvances)}</strong>
                    </div>
                    <div className="flex justify-between items-center text-xs pt-2 border-t border-amber-200/70 font-bold">
                      <span className="text-amber-950">Kalan Elden Maaş Borcu:</span>
                      <strong className={`font-mono text-base ${remainingUnofficial >= 0 ? "text-amber-900" : "text-rose-600"}`}>
                        {formatCurrency(remainingUnofficial)}
                      </strong>
                    </div>
                  </div>
                </div>

                {/* Konsolide Genel Toplam */}
                <div className="p-4 bg-slate-900 text-white rounded-xl space-y-2">
                  <div className="flex justify-between items-center text-xs border-b border-slate-700 pb-2">
                    <span className="text-slate-300">Toplam Aylık Net Maaş (Resmi + Elden):</span>
                    <strong className="font-mono text-sm text-white">{formatCurrency(totalSalary)}</strong>
                  </div>
                  <div className="flex justify-between items-center text-xs border-b border-slate-700 pb-2">
                    <span className="text-amber-400">Toplam Verilen Avanslar:</span>
                    <strong className="font-mono text-sm text-amber-300">-{formatCurrency(totalAdvances)}</strong>
                  </div>
                  <div className="flex justify-between items-center text-sm pt-1">
                    <span className="font-bold text-emerald-400">Şirketin Personele Kalan Toplam Net Borcu:</span>
                    <strong className="font-mono text-xl font-black text-emerald-300">{formatCurrency(totalRemainingDebt)}</strong>
                  </div>
                </div>

                {/* İzin durumu bilgi kartı */}
                <div className="p-3 bg-blue-50 rounded-xl border border-blue-100 flex items-center gap-3">
                  <Palmtree size={18} className="text-blue-500 shrink-0" />
                  <div className="text-xs text-blue-900">
                    <span className="font-semibold">{usedLeaveDays} gün izin kullandı</span>
                    {totalLeaveEntitlement > 0 && (
                      <span className="text-blue-600"> / {totalLeaveEntitlement} günlük haktan</span>
                    )}
                    {remainingLeaveDays > 0 && (
                      <span className="font-bold text-blue-800"> → Bakiye: {remainingLeaveDays} gün</span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

        </div>
      </div>
      {leaveModalOpen && (
        <LeaveFormModal
          employees={[employee]}
          initialEmployee={employee}
          preparedBy={userName}
          onClose={() => setLeaveModalOpen(false)}
          onSavedEmployee={(_updated, tx) => {
            const next = [tx, ...transactions];
            setTransactions(next);
            notifyParent(next);
            setOpenMonths((prev) => ({ ...prev, [monthKey(tx.transaction_date)]: true }));
          }}
        />
      )}
    </div>
  );
}
