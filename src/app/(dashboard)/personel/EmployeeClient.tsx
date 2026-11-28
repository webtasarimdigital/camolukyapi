"use client";

import { useState, useTransition } from "react";
import { Employee } from "@/lib/data/types";
import {
  actionSaveEmployee,
  actionDeleteEmployee,
  actionGetEmployeeTransactions,
  actionSaveEmployeeTransaction,
} from "@/lib/data/actions";
import { formatCurrency } from "@/lib/formatters";
import { toast } from "sonner";
import * as XLSX from "xlsx";
import {
  Users,
  Plus,
  Search,
  Wallet,
  Calendar,
  Trash2,
  Edit3,
  Phone,
  Briefcase,
  UserCheck,
  Palmtree,
  User,
  Eye,
  CreditCard,
  Copy,
  Check,
  Download,
  ShieldCheck,
  ShieldAlert,
  X,
} from "lucide-react";
import { EmployeeDetailDrawer } from "./EmployeeDetailDrawer";

interface AdvanceRow {
  key: string;
  date: string;
  amount: string;
  source: "resmi" | "gayriresmi";
  desc: string;
  legacy?: boolean;
}

function todayIso() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
}

function newAdvanceRow(partial: Partial<AdvanceRow> = {}): AdvanceRow {
  return {
    key: Math.random().toString(36).slice(2),
    date: todayIso(),
    amount: "",
    source: "resmi",
    desc: "",
    ...partial,
  };
}

interface Props {
  initialItems: Employee[];
  userRole: string;
  userName: string;
}

export function EmployeeClient({ initialItems, userName }: Props) {
  const [items, setItems] = useState<Employee[]>(initialItems);
  const [search, setSearch] = useState("");
  const [insuranceFilter, setInsuranceFilter] = useState<"all" | "sigortali" | "sigortasiz">("all");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<Employee | null>(null);
  const [detailEmployee, setDetailEmployee] = useState<Employee | null>(null);
  const [copiedIban, setCopiedIban] = useState<string | null>(null);
  const [formOfficialSalary, setFormOfficialSalary] = useState<number | "">("");
  const [formUnofficialSalary, setFormUnofficialSalary] = useState<number | "">("");
  const [formInsuranceStatus, setFormInsuranceStatus] = useState<"sigortali" | "sigortasiz">("sigortali");
  const [isPending, startTransition] = useTransition();

  // Düzenle modalı: parçalı (tarihli) avans satırları
  const [advRows, setAdvRows] = useState<AdvanceRow[]>([]);
  const [existingAdvSum, setExistingAdvSum] = useState(0);
  const [existingAdvCount, setExistingAdvCount] = useState(0);
  const [advLoading, setAdvLoading] = useState(false);

  const filtered = items.filter((item) => {
    if (insuranceFilter === "sigortali" && item.insurance_status !== "sigortali") return false;
    if (insuranceFilter === "sigortasiz" && item.insurance_status !== "sigortasiz") return false;
    const q = search.toLowerCase().trim();
    if (!q) return true;
    return (
      item.full_name.toLowerCase().includes(q) ||
      item.position.toLowerCase().includes(q) ||
      item.phone.includes(q)
    );
  });

  const totalSalary = items.reduce((sum, i) => sum + i.salary, 0);
  const totalAdvances = items.reduce((sum, i) => sum + i.total_advances, 0);

  function handleOpenNew() {
    setEditingItem(null);
    setFormOfficialSalary("");
    setFormUnofficialSalary("");
    setFormInsuranceStatus("sigortali");
    setAdvRows([]);
    setExistingAdvSum(0);
    setExistingAdvCount(0);
    setIsModalOpen(true);
  }

  function handleEdit(item: Employee) {
    setEditingItem(item);
    setFormOfficialSalary(item.official_salary ?? "");
    setFormUnofficialSalary(item.unofficial_salary ?? "");
    setFormInsuranceStatus(item.insurance_status || (item.is_insured === false ? "sigortasiz" : "sigortali"));
    setAdvRows([]);
    setExistingAdvSum(0);
    setExistingAdvCount(0);
    setIsModalOpen(true);

    // Mevcut tarihli avansları yükle; tarihsiz (eski elle girilmiş) toplam varsa satır olarak öner
    setAdvLoading(true);
    actionGetEmployeeTransactions(item.id)
      .then((txs) => {
        const advs = (txs || []).filter((t) => t.type === "avans");
        const sum = advs.reduce((s, t) => s + (Number(t.amount) || 0), 0);
        setExistingAdvSum(sum);
        setExistingAdvCount(advs.length);
        const legacy = Math.round(((Number(item.total_advances) || 0) - sum) * 100) / 100;
        if (legacy > 0) {
          setAdvRows([
            newAdvanceRow({
              amount: String(legacy),
              desc: "Önceki toplam avans (tarihsiz kayıt)",
              legacy: true,
            }),
          ]);
        }
      })
      .finally(() => setAdvLoading(false));
  }

  function updateAdvRow(key: string, patch: Partial<AdvanceRow>) {
    setAdvRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  function handleCopyIban(iban: string, e: React.MouseEvent) {
    e.stopPropagation();
    navigator.clipboard.writeText(iban);
    setCopiedIban(iban);
    toast.success("IBAN kopyalandı!");
    setTimeout(() => setCopiedIban(null), 2000);
  }

  async function handleDelete(id: string) {
    if (!confirm("Bu personel kaydını silmek istediğinize emin misiniz?")) return;
    startTransition(async () => {
      await actionDeleteEmployee(id);
      setItems((prev) => prev.filter((i) => i.id !== id));
      toast.success("Personel kaydı silindi.");
    });
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const formData = new FormData(form);

    startTransition(async () => {
      const res = await actionSaveEmployee(formData);
      if (res.success && res.employee) {
        let savedEmployee = res.employee;

        // Parçalı avans satırlarını tarih ve ödeme kanalıyla hareket olarak kaydet
        const validRows = advRows.filter((r) => (parseFloat(r.amount) || 0) > 0 && r.date);
        if (validRows.length > 0) {
          let added = 0;
          let failed = 0;
          for (const r of validRows) {
            const fd = new FormData();
            fd.set("employee_id", savedEmployee.id);
            fd.set("type", "avans");
            fd.set("transaction_date", r.date);
            fd.set("amount", String(parseFloat(r.amount)));
            fd.set("payment_source", r.source);
            fd.set("description", r.desc.trim());
            const tr = await actionSaveEmployeeTransaction(fd);
            if (tr.success) added += parseFloat(r.amount);
            else failed++;
          }
          savedEmployee = { ...savedEmployee, total_advances: existingAdvSum + added };
          if (failed > 0) toast.error(`${failed} avans satırı kaydedilemedi.`);
          else toast.success(`${validRows.length} avans kaydı tarihleriyle eklendi.`);
        }

        setItems((prev) => {
          const idx = prev.findIndex((i) => i.id === savedEmployee.id);
          if (idx !== -1) {
            const next = [...prev];
            next[idx] = savedEmployee;
            return next;
          }
          return [savedEmployee, ...prev];
        });
        toast.success(editingItem ? "Personel bilgileri güncellendi!" : "Yeni personel kaydedildi!");
        setIsModalOpen(false);
      }
    });
  }

  function handleExportEmployeesExcel() {
    if (filtered.length === 0) {
      toast.error("İndirilecek personel kaydı bulunamadı.");
      return;
    }
    const rows = filtered.map((item, idx) => ({
      "Sıra": idx + 1,
      "Personel Adı": item.full_name,
      "Sigorta Durumu": item.insurance_status === "sigortali" ? "Sigortalı" : "Sigortasız",
      "Görevi / Pozisyon": item.position,
      "Telefon": item.phone,
      "İşe Başlama Tarihi": item.start_date || "-",
      "Toplam Maaş (₺)": item.salary,
      "Resmi Banka Maaşı (₺)": item.official_salary ?? "-",
      "Elden Maaş (₺)": item.unofficial_salary ?? "-",
      "Toplam Avans (₺)": item.total_advances,
      "Kalan Net Maaş (₺)": Math.max(0, item.salary - item.total_advances),
      "Kullanılan İzin (Gün)": item.used_leave_days,
      "Kalan İzin (Gün)": item.remaining_leave_days,
      "IBAN": item.iban || "-",
      "Notlar": item.notes || "-",
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Personel_Listesi");
    XLSX.writeFile(wb, `Personel_Listesi_${new Date().toISOString().split("T")[0]}.xlsx`);
    toast.success("Personel listesi Excel olarak indirildi.");
  }

  const insuredCount = items.filter((i) => i.insurance_status === "sigortali").length;
  const uninsuredCount = items.filter((i) => i.insurance_status === "sigortasiz").length;

  return (
    <div className="space-y-6">
      {/* Üst Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-text flex items-center gap-2">
            <Users className="text-brand-navy" size={24} />
            Personel Yönetimi
          </h1>
          <p className="text-xs text-text-muted mt-0.5">
            Maaşlar, çekilen avanslar, yıllık izin kullanımı ve personel özlük bilgileri
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={handleExportEmployeesExcel}
            className="flex items-center gap-1.5 bg-surface hover:bg-neutral-100 text-text border border-border px-3.5 py-2 rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
            title="Tüm personel listesini Excel olarak indir"
          >
            <Download size={15} /> Excel İndir
          </button>

          <button
            onClick={handleOpenNew}
            className="flex items-center gap-1.5 bg-brand-gold hover:bg-brand-gold-light text-brand-navy px-4 py-2 rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
          >
            <Plus size={16} /> + Yeni Personel Ekle
          </button>
        </div>
      </div>

      {/* KPI Kartları */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-border shadow-xs">
          <span className="text-xs font-bold text-text-muted flex items-center gap-1.5">
            <UserCheck size={15} className="text-blue-600" /> Toplam Personel
          </span>
          <p className="text-2xl font-black text-text mt-1">{items.length} Çalışan</p>
          <p className="text-[11px] text-text-muted mt-0.5">
            <span className="text-emerald-700 font-bold">{insuredCount} Sigortalı</span> • <span className="text-slate-600 font-semibold">{uninsuredCount} Sigortasız</span>
          </p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-border shadow-xs">
          <span className="text-xs font-bold text-text-muted flex items-center gap-1.5">
            <Wallet size={15} className="text-emerald-600" /> Aylık Toplam Maaş Yükü
          </span>
          <p className="text-2xl font-black text-emerald-950 mt-1">{formatCurrency(totalSalary)}</p>
          <p className="text-[11px] text-emerald-700 font-semibold mt-0.5">
            Kalan Net: {formatCurrency(totalSalary - totalAdvances)}
          </p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-border shadow-xs">
          <span className="text-xs font-bold text-text-muted flex items-center gap-1.5">
            <Briefcase size={15} className="text-amber-600" /> Bu Ayki Toplam Avanslar
          </span>
          <p className="text-2xl font-black text-amber-950 mt-1">{formatCurrency(totalAdvances)}</p>
          <p className="text-[11px] text-amber-700 font-semibold mt-0.5">Maaşlardan mahsup edilecek</p>
        </div>
      </div>

      {/* Arama ve Sigorta Filtresi */}
      <div className="bg-white p-4 rounded-2xl border border-border flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" size={16} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Personel adı, görev veya telefon ara..."
            className="w-full pl-9 pr-3 py-2 bg-surface border border-border rounded-xl text-xs outline-none focus:border-brand-navy"
          />
        </div>

        {/* Sigorta Durumu Filtre Butonları */}
        <div className="flex items-center gap-1.5 bg-surface p-1 rounded-xl border border-border">
          <button
            type="button"
            onClick={() => setInsuranceFilter("all")}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
              insuranceFilter === "all"
                ? "bg-white text-brand-navy shadow-xs border border-border/80"
                : "text-text-muted hover:text-text"
            }`}
          >
            Tümü ({items.length})
          </button>
          <button
            type="button"
            onClick={() => setInsuranceFilter("sigortali")}
            className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
              insuranceFilter === "sigortali"
                ? "bg-emerald-600 text-white shadow-xs"
                : "text-emerald-800 hover:bg-emerald-50"
            }`}
          >
            <ShieldCheck size={13} />
            Sigortalılar ({insuredCount})
          </button>
          <button
            type="button"
            onClick={() => setInsuranceFilter("sigortasiz")}
            className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
              insuranceFilter === "sigortasiz"
                ? "bg-slate-700 text-white shadow-xs"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            <ShieldAlert size={13} />
            Sigortasızlar ({uninsuredCount})
          </button>
        </div>
      </div>

      {/* Tablo */}
      <div className="bg-white rounded-2xl border border-border shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[850px]">
            <thead className="bg-surface border-b border-border text-text-muted uppercase font-semibold">
              <tr>
                <th className="py-3 px-4">Personel Adı Soyadı</th>
                <th className="py-3 px-4">Görev / Pozisyon</th>
                <th className="py-3 px-4">Telefon</th>
                <th className="py-3 px-4">İşe Giriş Tarihi</th>
                <th className="py-3 px-4 text-right">Maaş (₺)</th>
                <th className="py-3 px-4 text-right">Toplam Avans</th>
                <th className="py-3 px-4 text-right">Kalan Net Maaş</th>
                <th className="py-3 px-4 text-center">İzin (Kullanılan / Kalan)</th>
                <th className="py-3 px-4">Genel Bilgi / Not</th>
                <th className="py-3 px-4 text-center w-16">İşlem</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-12 text-center text-text-muted">
                    Kayıtlı personel bulunamadı.
                  </td>
                </tr>
              ) : (
                filtered.map((item) => {
                  const netSalary = Math.max(0, item.salary - item.total_advances);

                  return (
                    <tr key={item.id} className="hover:bg-surface/50 transition">
                      <td className="py-3 px-4 font-bold text-text">
                        <div className="flex items-center gap-2">
                          <div className="w-7 h-7 rounded-full bg-brand-navy/10 text-brand-navy font-bold flex items-center justify-center text-xs shrink-0">
                            {item.full_name.charAt(0)}
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <span>{item.full_name}</span>
                              {item.insurance_status === "sigortali" ? (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  <ShieldCheck size={10} className="text-emerald-600" /> Sigortalı
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                                  <ShieldAlert size={10} className="text-slate-400" /> Sigortasız
                                </span>
                              )}
                            </div>
                            {item.iban && (
                              <button
                                type="button"
                                onClick={(e) => handleCopyIban(item.iban!, e)}
                                className="inline-flex items-center gap-1 text-[10px] text-text-muted hover:text-brand-navy font-mono bg-surface px-1.5 py-0.5 rounded border border-border mt-0.5"
                                title="IBAN Kopyala"
                              >
                                <CreditCard size={10} className="text-brand-navy" />
                                <span className="truncate max-w-[130px]">{item.iban}</span>
                                {copiedIban === item.iban ? <Check size={10} className="text-emerald-600" /> : <Copy size={10} />}
                              </button>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <span className="bg-surface px-2 py-0.5 rounded font-semibold text-text border border-border">
                          {item.position}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-text-muted">{item.phone || "-"}</td>
                      <td className="py-3 px-4 text-text-muted">{item.start_date || "-"}</td>
                      <td className="py-3 px-4 text-right font-bold text-text tabular-nums">
                        <div>{formatCurrency(item.salary)}</div>
                        {(Boolean(item.official_salary) || Boolean(item.unofficial_salary)) && (
                          <div className="text-[10px] text-text-muted font-normal leading-tight mt-0.5">
                            {item.official_salary ? `Banka: ${formatCurrency(item.official_salary)}` : ""}
                            {item.official_salary && item.unofficial_salary ? " • " : ""}
                            {item.unofficial_salary ? `Elden: ${formatCurrency(item.unofficial_salary)}` : ""}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-bold text-amber-700 tabular-nums">
                        {item.total_advances > 0 ? formatCurrency(item.total_advances) : "-"}
                      </td>
                      <td className="py-3 px-4 text-right font-black text-emerald-700 tabular-nums">
                        {formatCurrency(netSalary)}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span className="font-semibold text-text">
                          {item.used_leave_days} gün
                        </span>
                        <span className="text-text-muted ml-1">
                          / {item.remaining_leave_days} gün kaldı
                        </span>
                      </td>
                      <td className="py-3 px-4 max-w-xs truncate text-text-muted">
                        {item.notes || "-"}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            onClick={() => setDetailEmployee(item)}
                            className="p-1 rounded text-blue-600 hover:bg-blue-50 transition"
                            title="Detay & Hareketler (Avans/İzin Geçmişi)"
                          >
                            <Eye size={15} />
                          </button>
                          <button
                            onClick={() => handleEdit(item)}
                            className="p-1 rounded text-brand-navy hover:bg-surface transition"
                            title="Düzenle"
                          >
                            <Edit3 size={15} />
                          </button>
                          <button
                            onClick={() => handleDelete(item.id)}
                            className="p-1 rounded text-rose-400 hover:text-rose-600 transition"
                            title="Sil"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* YENİ / DÜZENLEME MODALI */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-border space-y-4 animate-in fade-in zoom-in-95 duration-150 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="font-bold text-base text-text flex items-center gap-2">
                <Users className="text-brand-navy" size={20} />
                {editingItem ? "Personel Bilgilerini Düzenle" : "Yeni Personel Ekle"}
              </h3>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-text-muted hover:text-text font-bold text-lg"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3 text-xs">
              {editingItem && <input type="hidden" name="id" value={editingItem.id} />}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-text mb-1">Ad Soyad *</label>
                  <input
                    type="text"
                    required
                    name="full_name"
                    defaultValue={editingItem?.full_name || ""}
                    placeholder="Ahmet Duvarbaşı"
                    className="w-full border border-border rounded-lg px-3 py-2 bg-surface outline-none focus:bg-white focus:border-brand-navy font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-text mb-1">Telefon</label>
                  <input
                    type="text"
                    name="phone"
                    defaultValue={editingItem?.phone || ""}
                    placeholder="05xx xxx xx xx"
                    className="w-full border border-border rounded-lg px-3 py-2 bg-surface outline-none focus:bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-text mb-1">Görevi / Pozisyon *</label>
                  <input
                    type="text"
                    required
                    name="position"
                    defaultValue={editingItem?.position || ""}
                    placeholder="Satış Temsilcisi, Sevkiyat..."
                    className="w-full border border-border rounded-lg px-3 py-2 bg-surface outline-none focus:bg-white focus:border-brand-navy"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-text mb-1">İşe Giriş Tarihi</label>
                  <input
                    type="date"
                    name="start_date"
                    defaultValue={editingItem?.start_date || ""}
                    className="w-full border border-border rounded-lg px-3 py-2 bg-surface outline-none focus:bg-white"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-text mb-1">IBAN Numarası</label>
                <input
                  type="text"
                  name="iban"
                  defaultValue={editingItem?.iban || ""}
                  placeholder="TR00 0000 0000 0000 0000 0000 00"
                  className="w-full border border-border rounded-lg px-3 py-2 bg-surface outline-none focus:bg-white focus:border-brand-navy font-mono text-xs uppercase"
                />
              </div>

              {/* Sigorta Durumu */}
              <div>
                <label className="block font-semibold text-text mb-1">Sigorta Durumu</label>
                <div className="grid grid-cols-2 gap-2">
                  <label
                    className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer transition ${
                      formInsuranceStatus === "sigortali"
                        ? "border-emerald-600 bg-emerald-50/70 text-emerald-950 font-bold"
                        : "border-border bg-surface text-text-muted hover:bg-white"
                    }`}
                  >
                    <input
                      type="radio"
                      name="insurance_status"
                      value="sigortali"
                      checked={formInsuranceStatus === "sigortali"}
                      onChange={() => setFormInsuranceStatus("sigortali")}
                      className="accent-emerald-600"
                    />
                    <ShieldCheck size={14} className="text-emerald-600" />
                    <span>Sigortalı (SGK Aktif)</span>
                  </label>
                  <label
                    className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer transition ${
                      formInsuranceStatus === "sigortasiz"
                        ? "border-slate-600 bg-slate-100 text-slate-900 font-bold"
                        : "border-border bg-surface text-text-muted hover:bg-white"
                    }`}
                  >
                    <input
                      type="radio"
                      name="insurance_status"
                      value="sigortasiz"
                      checked={formInsuranceStatus === "sigortasiz"}
                      onChange={() => setFormInsuranceStatus("sigortasiz")}
                      className="accent-slate-600"
                    />
                    <ShieldAlert size={14} className="text-slate-400" />
                    <span>Sigortasız</span>
                  </label>
                </div>
              </div>

              {/* Maaş Bölümü (Resmi + Gayriresmi + Toplam) */}
              <div className="bg-surface/80 p-3 rounded-xl border border-border space-y-3">
                <div className="text-[11px] font-bold text-text-muted uppercase">Maaş & Ödeme Dağılımı</div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-text mb-1">Resmi (Banka) Maaş (₺)</label>
                    <input
                      type="number"
                      step="any"
                      name="official_salary"
                      value={formOfficialSalary}
                      onChange={(e) => setFormOfficialSalary(e.target.value === "" ? "" : parseFloat(e.target.value))}
                      placeholder="Örn: 22104"
                      className="w-full border border-border rounded-lg px-3 py-2 bg-white outline-none focus:border-brand-navy font-semibold text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-text mb-1">Elden / Gayriresmi (₺)</label>
                    <input
                      type="number"
                      step="any"
                      name="unofficial_salary"
                      value={formUnofficialSalary}
                      onChange={(e) => setFormUnofficialSalary(e.target.value === "" ? "" : parseFloat(e.target.value))}
                      placeholder="Örn: 15000"
                      className="w-full border border-border rounded-lg px-3 py-2 bg-white outline-none focus:border-brand-navy font-semibold text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-1 border-t border-border/60">
                  <div>
                    <label className="block font-bold text-text mb-1">Toplam Net Maaş (₺) *</label>
                    <input
                      type="number"
                      step="any"
                      required
                      name="salary"
                      value={
                        (formOfficialSalary !== "" || formUnofficialSalary !== "")
                          ? (Number(formOfficialSalary) || 0) + (Number(formUnofficialSalary) || 0)
                          : (editingItem?.salary ?? "")
                      }
                      onChange={(e) => {
                        // User can override manually
                        const val = parseFloat(e.target.value) || 0;
                        setFormOfficialSalary(val);
                        setFormUnofficialSalary(0);
                      }}
                      placeholder="45000"
                      className="w-full border border-brand-navy/30 rounded-lg px-3 py-2 bg-white outline-none focus:border-brand-navy font-black text-sm text-brand-navy"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-amber-900 mb-1">Alınan Avans Toplamı (₺)</label>
                    <input type="hidden" name="total_advances" value={editingItem?.total_advances || 0} />
                    <div className="w-full border border-amber-200 rounded-lg px-3 py-2 bg-amber-50/60 font-bold text-sm text-amber-950">
                      {formatCurrency(Number(editingItem?.total_advances) || 0)}
                    </div>
                    <span className="text-[10px] text-text-muted">Aşağıdan tarihli & parçalı ekleyin</span>
                  </div>
                </div>
              </div>

              {/* Parçalı Avans Girişi (Tarih + Resmi/Gayriresmi) */}
              <div className="bg-amber-50/50 p-3 rounded-xl border border-amber-200 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[11px] font-bold text-amber-900 uppercase flex items-center gap-1.5">
                    <Wallet size={13} /> Parçalı Avans Girişi
                  </div>
                  <button
                    type="button"
                    onClick={() => setAdvRows((prev) => [...prev, newAdvanceRow()])}
                    className="flex items-center gap-1 text-[11px] font-bold bg-amber-600 hover:bg-amber-700 text-white px-2.5 py-1 rounded-lg transition cursor-pointer"
                  >
                    <Plus size={12} /> Avans Satırı Ekle
                  </button>
                </div>

                {editingItem && (
                  <div className="text-[11px] text-amber-900/80">
                    {advLoading
                      ? "Mevcut avanslar yükleniyor…"
                      : `Kayıtlı ${existingAdvCount} tarihli avans: ${formatCurrency(existingAdvSum)} — tüm dökümü göz (👁) simgesinden görebilirsiniz.`}
                  </div>
                )}

                {advRows.length === 0 && (
                  <div className="text-[11px] text-text-muted italic">
                    Yeni avans vermek için &quot;Avans Satırı Ekle&quot;ye basın. Her satıra ayrı tarih ve ödeme kanalı girebilirsiniz.
                  </div>
                )}

                {advRows.map((r) => (
                  <div
                    key={r.key}
                    className={`grid grid-cols-12 gap-2 items-end bg-white rounded-lg border p-2 ${r.legacy ? "border-amber-400" : "border-amber-200"}`}
                  >
                    {r.legacy && (
                      <div className="col-span-12 text-[10px] font-semibold text-amber-800">
                        ⚠️ Bu tutar daha önce tarihsiz girilmiş. Doğru tarihi ve kanalı seçip kaydedin (silerseniz toplamdan düşer).
                      </div>
                    )}
                    <div className="col-span-6 sm:col-span-3">
                      <label className="block text-[10px] font-semibold text-text-muted mb-0.5">Tarih</label>
                      <input
                        type="date"
                        value={r.date}
                        onChange={(e) => updateAdvRow(r.key, { date: e.target.value })}
                        className="w-full border border-border rounded-md px-2 py-1.5 text-xs bg-white outline-none focus:border-amber-500"
                      />
                    </div>
                    <div className="col-span-6 sm:col-span-3">
                      <label className="block text-[10px] font-semibold text-text-muted mb-0.5">Tutar (₺)</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={r.amount}
                        onChange={(e) => updateAdvRow(r.key, { amount: e.target.value })}
                        placeholder="5000"
                        className="w-full border border-border rounded-md px-2 py-1.5 text-xs bg-white outline-none focus:border-amber-500 font-bold"
                      />
                    </div>
                    <div className="col-span-12 sm:col-span-3">
                      <label className="block text-[10px] font-semibold text-text-muted mb-0.5">Ödeme Kanalı</label>
                      <div className="grid grid-cols-2 gap-1">
                        <button
                          type="button"
                          onClick={() => updateAdvRow(r.key, { source: "resmi" })}
                          className={`py-1.5 rounded-md text-[10px] font-bold border transition cursor-pointer ${
                            r.source === "resmi" ? "bg-blue-600 text-white border-blue-600" : "bg-white text-blue-900 border-border hover:bg-blue-50"
                          }`}
                        >
                          🏦 Resmi
                        </button>
                        <button
                          type="button"
                          onClick={() => updateAdvRow(r.key, { source: "gayriresmi" })}
                          className={`py-1.5 rounded-md text-[10px] font-bold border transition cursor-pointer ${
                            r.source === "gayriresmi" ? "bg-amber-600 text-white border-amber-600" : "bg-white text-amber-900 border-border hover:bg-amber-50"
                          }`}
                        >
                          💵 Elden
                        </button>
                      </div>
                    </div>
                    <div className="col-span-10 sm:col-span-2">
                      <label className="block text-[10px] font-semibold text-text-muted mb-0.5">Açıklama</label>
                      <input
                        type="text"
                        value={r.desc}
                        onChange={(e) => updateAdvRow(r.key, { desc: e.target.value })}
                        placeholder="Not"
                        className="w-full border border-border rounded-md px-2 py-1.5 text-xs bg-white outline-none focus:border-amber-500"
                      />
                    </div>
                    <div className="col-span-2 sm:col-span-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => setAdvRows((prev) => prev.filter((x) => x.key !== r.key))}
                        className="p-1.5 rounded-md text-text-muted hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                        title="Satırı kaldır"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  </div>
                ))}

                {advRows.length > 0 && (
                  <div className="flex justify-between text-[11px] font-bold text-amber-900 pt-1 border-t border-amber-200">
                    <span>
                      Eklenecek: {formatCurrency(advRows.reduce((s, r) => s + (parseFloat(r.amount) || 0), 0))}
                      {" "}(Resmi {formatCurrency(advRows.filter((r) => r.source === "resmi").reduce((s, r) => s + (parseFloat(r.amount) || 0), 0))}
                      {" "}• Elden {formatCurrency(advRows.filter((r) => r.source === "gayriresmi").reduce((s, r) => s + (parseFloat(r.amount) || 0), 0))})
                    </span>
                    <span>
                      Yeni Toplam: {formatCurrency(existingAdvSum + advRows.reduce((s, r) => s + (parseFloat(r.amount) || 0), 0))}
                    </span>
                  </div>
                )}
              </div>

              {/* İzin Takibi */}
              <div className="bg-surface/80 p-3 rounded-xl border border-border grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-text mb-1">Kullanılan İzin (Gün)</label>
                  <input
                    type="number"
                    step="any"
                    name="used_leave_days"
                    defaultValue={editingItem?.used_leave_days || 0}
                    placeholder="0"
                    className="w-full border border-border rounded-lg px-3 py-2 bg-white outline-none focus:border-brand-navy"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-text mb-1">Kalan Yıllık İzin (Gün)</label>
                  <input
                    type="number"
                    step="any"
                    name="remaining_leave_days"
                    defaultValue={editingItem?.remaining_leave_days ?? 14}
                    placeholder="14"
                    className="w-full border border-border rounded-lg px-3 py-2 bg-white outline-none focus:border-brand-navy font-bold text-emerald-800"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-text mb-1">Genel Bilgi / Notlar</label>
                <textarea
                  name="notes"
                  rows={2}
                  defaultValue={editingItem?.notes || ""}
                  placeholder="Ehliyet sınıfı, acil durum irtibatı veya personel notları..."
                  className="w-full border border-border rounded-lg p-2.5 bg-surface outline-none focus:bg-white"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 border border-border rounded-lg text-text-muted hover:text-text font-semibold"
                >
                  İptal
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="bg-brand-navy text-white px-5 py-2 rounded-lg font-bold hover:bg-brand-navy/90 transition shadow-xs"
                >
                  {isPending ? "Kaydediliyor..." : "Personeli Kaydet"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PERSONEL DETAY DRAWER */}
      {detailEmployee && (
        <EmployeeDetailDrawer
          employee={detailEmployee}
          userName={userName}
          onClose={() => setDetailEmployee(null)}
          onEmployeeUpdated={(updated) => {
            setItems((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
            setDetailEmployee(updated);
          }}
        />
      )}
    </div>
  );
}
