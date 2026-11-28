"use client";

import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import * as XLSX from "xlsx";
import { Receipt, Plus, Trash2, Edit3, Check, X, Loader2, ChevronLeft, ChevronRight, Download, Wallet } from "lucide-react";
import type { Rent } from "@/lib/data/types";
import { formatCurrency } from "@/lib/formatters";
import { saveRentExpense, deleteRentExpense, type RentExpense } from "./rent-expense-actions";

const CATEGORIES = [
  "Aidat",
  "Tamir / Bakım",
  "Tadilat",
  "Emlak Vergisi",
  "DASK / Sigorta",
  "Elektrik / Su / Doğalgaz",
  "Emlakçı Komisyonu",
  "Noter / Sözleşme",
  "Temizlik",
  "Diğer",
];
const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];

function todayIso() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
}
function trDate(iso: string) {
  const [y, m, d] = iso.split("-");
  return `${d}.${m}.${y}`;
}
function periodName(p: string) {
  if (!p) return "";
  const [y, m] = p.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

/** Bir mülkün alınan kiraları (dönem bazında toplanmış) — en yeni önce */
function receivedRents(r?: Rent) {
  const map = new Map<string, { period: string; amount: number; lastDate: string; count: number }>();
  for (const p of r?.payments || []) {
    if (!p.period) continue;
    const cur = map.get(p.period) || { period: p.period, amount: 0, lastDate: "", count: 0 };
    cur.amount += Number(p.amount) || 0;
    cur.count++;
    if ((p.payment_date || "") > cur.lastDate) cur.lastDate = p.payment_date || "";
    map.set(p.period, cur);
  }
  return [...map.values()].sort((a, b) => (a.period < b.period ? 1 : -1));
}

type Form = {
  id?: string;
  rent_id: string;
  rent_period: string;
  date: string;
  category: string;
  amount: string;
  paid_by: string;
  description: string;
};

interface Props {
  rents: Rent[]; // toplanan kiralar
  partners: { id: string; name: string }[];
  initialExpenses: RentExpense[];
}

export function RentExpensesSection({ rents, partners, initialExpenses }: Props) {
  const [expenses, setExpenses] = useState<RentExpense[]>(initialExpenses);
  const [period, setPeriod] = useState<string>(todayIso().slice(0, 7)); // YYYY-MM veya "all"
  const [propFilter, setPropFilter] = useState<string>("all");
  const emptyForm = (rentId?: string): Form => {
    const rid = rentId ?? rents[0]?.id ?? "";
    const latest = receivedRents(rents.find((r) => r.id === rid))[0];
    return { rent_id: rid, rent_period: latest?.period || "", date: todayIso(), category: "Aidat", amount: "", paid_by: "Şirket", description: "" };
  };
  const [form, setForm] = useState<Form>(emptyForm());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const payers = ["Şirket", ...partners.map((p) => p.name)];
  const rentMap = useMemo(() => new Map(rents.map((r) => [r.id, r])), [rents]);

  const inPeriod = useMemo(
    () =>
      expenses.filter(
        (e) => (period === "all" || e.date.startsWith(period)) && (propFilter === "all" || e.rent_id === propFilter)
      ),
    [expenses, period, propFilter]
  );
  const sortedList = useMemo(() => [...inPeriod].sort((a, b) => (a.date < b.date ? 1 : -1)), [inPeriod]);

  // Dönem özeti
  const monthlyIncome = rents
    .filter((r) => propFilter === "all" || r.id === propFilter)
    .reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const collected =
    period === "all"
      ? null
      : rents
          .filter((r) => propFilter === "all" || r.id === propFilter)
          .reduce((s, r) => s + (r.payments || []).filter((p) => p.period === period).reduce((t, p) => t + (Number(p.amount) || 0), 0), 0);
  const totalExpense = inPeriod.reduce((s, e) => s + e.amount, 0);
  const net = (period === "all" ? 0 : monthlyIncome) - totalExpense;
  const perPartner = partners.length ? net / partners.length : 0;

  // Mülk bazında
  const byProperty = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of expenses.filter((x) => period === "all" || x.date.startsWith(period))) m.set(e.rent_id, (m.get(e.rent_id) || 0) + e.amount);
    return m;
  }, [expenses, period]);

  const [py, pm] = period === "all" ? [0, 0] : period.split("-").map(Number);
  const periodLabel = period === "all" ? "Tüm Zamanlar" : `${MONTHS[pm - 1]} ${py}`;
  function shift(delta: number) {
    const base = period === "all" ? todayIso().slice(0, 7) : period;
    const [y, m] = base.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    setPeriod(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }

  function submit() {
    const amount = parseFloat(form.amount.replace(",", "."));
    if (!amount || amount <= 0) return toast.error("Tutar girin.");
    const rent = rentMap.get(form.rent_id);
    startTransition(async () => {
      const res = await saveRentExpense({
        id: editingId || undefined,
        rent_id: form.rent_id,
        rent_title: rent ? rent.title : "Genel (tüm mülkler)",
        rent_period: form.rent_id ? form.rent_period : "",
        date: form.date,
        category: form.category,
        amount,
        paid_by: form.paid_by,
        description: form.description,
      });
      if (res.success && res.item) {
        setExpenses((prev) => (editingId ? prev.map((x) => (x.id === editingId ? res.item! : x)) : [res.item!, ...prev]));
        toast.success(editingId ? "Masraf güncellendi." : `${formatCurrency(amount)} masraf eklendi.`);
        setEditingId(null);
        setForm({ ...emptyForm(form.rent_id), rent_period: form.rent_period, date: form.date });
      } else toast.error(res.error || "Kaydedilemedi.");
    });
  }

  function addForRent(rentId: string, period: string) {
    setEditingId(null);
    setForm({ ...emptyForm(rentId), rent_period: period });
    setTimeout(() => {
      document.getElementById("kira-masraf-form")?.scrollIntoView({ behavior: "smooth", block: "center" });
      (document.querySelector("#kira-masraf-form input[type=number]") as HTMLInputElement | null)?.focus();
    }, 50);
  }

  function startEdit(e: RentExpense) {
    setEditingId(e.id);
    setForm({ id: e.id, rent_id: e.rent_id, rent_period: e.rent_period, date: e.date, category: e.category, amount: String(e.amount), paid_by: e.paid_by, description: e.description });
    document.getElementById("kira-masraf-form")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function remove(e: RentExpense) {
    if (!confirm(`${trDate(e.date)} · ${e.category} · ${formatCurrency(e.amount)} masrafı silinsin mi?`)) return;
    startTransition(async () => {
      const res = await deleteRentExpense(e.id);
      if (res.success) {
        setExpenses((prev) => prev.filter((x) => x.id !== e.id));
        toast.success("Masraf silindi.");
      } else toast.error(res.error || "Silinemedi.");
    });
  }

  function exportExcel() {
    if (!sortedList.length) return toast.error("Bu dönemde masraf yok.");
    const rows = sortedList.map((e, i) => ({
      "Sıra": i + 1,
      "Tarih": trDate(e.date),
      "Mülk": e.rent_title || "Genel",
      "Hangi Kiradan": e.rent_period ? periodName(e.rent_period) : "-",
      "Masraf Türü": e.category,
      "Açıklama": e.description,
      "Ödeyen": e.paid_by,
      "Tutar (₺)": e.amount,
    }));
    rows.push({} as any);
    rows.push({ "Masraf Türü": "TOPLAM", "Tutar (₺)": totalExpense } as any);
    const ws = XLSX.utils.json_to_sheet(rows);
    ws["!cols"] = [{ wch: 5 }, { wch: 11 }, { wch: 28 }, { wch: 16 }, { wch: 22 }, { wch: 34 }, { wch: 12 }, { wch: 14 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Kira_Masraflari");
    XLSX.writeFile(wb, `Kira_Masraflari_${period}.xlsx`);
  }

  const inputCls = "w-full text-xs border border-border rounded-lg px-2.5 py-2 bg-white outline-none focus:border-rose-400";

  return (
    <div className="space-y-4">
      {/* Başlık & dönem */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-text flex items-center gap-2">
            <Receipt className="text-rose-600" size={20} /> Kira Masrafları
          </h2>
          <p className="text-xs text-text-muted mt-0.5">Kiradaki mülklerin aidat, tamir, vergi vb. giderleri — net kira geliri ve ortak payı</p>
        </div>
        <div className="flex items-center gap-2">
          <select value={propFilter} onChange={(e) => setPropFilter(e.target.value)} className="text-xs border border-border rounded-lg px-2.5 py-1.5 bg-white font-semibold outline-none">
            <option value="all">Tüm mülkler</option>
            {rents.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
            <option value="">Genel (mülke bağlı olmayan)</option>
          </select>
          <div className="flex items-center bg-surface border border-border rounded-xl p-1">
            <button onClick={() => shift(-1)} className="p-1 rounded-lg hover:bg-white cursor-pointer" aria-label="Önceki ay">
              <ChevronLeft size={15} />
            </button>
            <span className="px-2 text-xs font-bold text-brand-navy min-w-[110px] text-center">{periodLabel}</span>
            <button onClick={() => shift(1)} className="p-1 rounded-lg hover:bg-white cursor-pointer" aria-label="Sonraki ay">
              <ChevronRight size={15} />
            </button>
            <button
              onClick={() => setPeriod(period === "all" ? todayIso().slice(0, 7) : "all")}
              className="text-[10px] font-bold px-2 py-1 bg-white rounded-md border border-border ml-1 cursor-pointer"
            >
              {period === "all" ? "Bu Ay" : "Tümü"}
            </button>
          </div>
          <button onClick={exportExcel} className="flex items-center gap-1 text-xs font-bold border border-border bg-white hover:bg-surface px-3 py-1.5 rounded-lg cursor-pointer">
            <Download size={13} /> Excel
          </button>
        </div>
      </div>

      {/* Özet */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-emerald-50/60 border border-emerald-200 rounded-xl p-3">
          <div className="text-[10px] font-bold uppercase text-emerald-800">Aylık Kira Geliri</div>
          <div className="text-lg font-black text-emerald-900 tabular-nums">{formatCurrency(monthlyIncome)}</div>
          {collected !== null && <div className="text-[10px] text-emerald-700">Tahsil edilen: {formatCurrency(collected)}</div>}
        </div>
        <div className="bg-rose-50/60 border border-rose-200 rounded-xl p-3">
          <div className="text-[10px] font-bold uppercase text-rose-800">Masraf ({periodLabel})</div>
          <div className="text-lg font-black text-rose-900 tabular-nums">−{formatCurrency(totalExpense)}</div>
          <div className="text-[10px] text-rose-700">{inPeriod.length} kalem</div>
        </div>
        <div className={`rounded-xl p-3 border ${period === "all" ? "bg-surface border-border" : net >= 0 ? "bg-white border-emerald-200" : "bg-white border-rose-200"}`}>
          <div className="text-[10px] font-bold uppercase text-text-muted flex items-center gap-1">
            <Wallet size={11} /> Net Kira Geliri
          </div>
          <div className={`text-lg font-black tabular-nums ${period === "all" ? "text-text-muted" : net >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
            {period === "all" ? "—" : formatCurrency(net)}
          </div>
          <div className="text-[10px] text-text-muted">{period === "all" ? "Ay seçin" : "Gelir − masraf"}</div>
        </div>
        <div className="bg-white border border-border rounded-xl p-3">
          <div className="text-[10px] font-bold uppercase text-text-muted">Ortak Başına Net Pay</div>
          <div className="text-lg font-black text-text tabular-nums">{period === "all" ? "—" : formatCurrency(perPartner)}</div>
          <div className="text-[10px] text-text-muted">{partners.map((p) => p.name).join(" / ")}</div>
        </div>
      </div>

      {/* Masraf ekle */}
      <div id="kira-masraf-form" className={`rounded-xl border p-3 space-y-2.5 ${editingId ? "bg-amber-50/60 border-amber-300" : "bg-rose-50/30 border-rose-200"}`}>
        <div className="text-[11px] font-black uppercase text-rose-900 flex items-center gap-1.5">
          {editingId ? <Edit3 size={13} /> : <Plus size={13} />} {editingId ? "Masrafı Düzenle" : "Masraf Ekle"}
        </div>
        <div className="grid grid-cols-2 md:grid-cols-6 gap-2">
          <div className="col-span-2">
            <label className="block text-[10px] font-bold text-text-muted mb-0.5">Mülk</label>
            <select
              value={form.rent_id}
              onChange={(e) => {
                const latest = receivedRents(rentMap.get(e.target.value))[0];
                setForm({ ...form, rent_id: e.target.value, rent_period: latest?.period || "" });
              }}
              className={`${inputCls} font-semibold`}
            >
              {rents.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title}
                  {r.counterpart_name ? ` · ${r.counterpart_name}` : ""}
                </option>
              ))}
              <option value="">Genel (tüm mülkler)</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-bold text-text-muted mb-0.5">Tarih</label>
            <input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-text-muted mb-0.5">Masraf Türü</label>
            <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className={inputCls}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-bold text-text-muted mb-0.5">Tutar (₺)</label>
            <input
              type="number"
              step="any"
              min="0"
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
              onKeyDown={(e) => e.key === "Enter" && submit()}
              placeholder="0"
              className={`${inputCls} font-black`}
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-text-muted mb-0.5">Ödeyen</label>
            <select value={form.paid_by} onChange={(e) => setForm({ ...form, paid_by: e.target.value })} className={inputCls}>
              {payers.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
        </div>
        {/* Hangi aldığım kiradan? */}
        {form.rent_id &&
          (() => {
            const rent = rentMap.get(form.rent_id);
            const received = receivedRents(rent);
            const sel = received.find((x) => x.period === form.rent_period);
            const linked = expenses
              .filter((x) => x.rent_id === form.rent_id && x.rent_period && x.rent_period === form.rent_period && x.id !== editingId)
              .reduce((t, x) => t + x.amount, 0);
            const newAmt = parseFloat(form.amount.replace(",", ".")) || 0;
            return (
              <div className="grid grid-cols-1 md:grid-cols-[minmax(0,260px)_minmax(0,1fr)] gap-2 items-stretch">
                <div>
                  <label className="block text-[10px] font-bold text-text-muted mb-0.5">Hangi aldığım kiradan?</label>
                  <select value={form.rent_period} onChange={(e) => setForm({ ...form, rent_period: e.target.value })} className={`${inputCls} font-semibold`}>
                    {received.length === 0 && <option value="">Bu mülke henüz kira tahsilatı girilmemiş</option>}
                    {received.map((x) => (
                      <option key={x.period} value={x.period}>
                        {periodName(x.period)} · {formatCurrency(x.amount)} alındı{x.lastDate ? ` (${trDate(x.lastDate)})` : ""}
                      </option>
                    ))}
                    {received.length > 0 && <option value="">Belirli bir kiraya bağlama</option>}
                  </select>
                </div>
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-1.5 text-[11px] text-emerald-950 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                  {sel ? (
                    <>
                      <span>
                        🏠 <b>{rent?.title}</b> · {periodName(sel.period)} kirası
                      </span>
                      <span>
                        Alınan: <b>{formatCurrency(sel.amount)}</b>
                      </span>
                      <span>
                        Bu kiradan düşen masraf: <b className="text-rose-700">{formatCurrency(linked + newAmt)}</b>
                      </span>
                      <span>
                        Kalan: <b className={sel.amount - linked - newAmt >= 0 ? "text-emerald-700" : "text-rose-700"}>{formatCurrency(sel.amount - linked - newAmt)}</b>
                      </span>
                    </>
                  ) : (
                    <span className="text-text-muted">
                      {received.length === 0
                        ? "Önce yukarıdaki Toplanacak Kiralar listesinden bu mülke kira tahsilatı girin; masrafı o kiraya bağlayabilirsiniz."
                        : "Masraf belirli bir kira tahsilatına bağlanmayacak (sadece mülke yazılır)."}
                    </span>
                  )}
                </div>
              </div>
            );
          })()}

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            onKeyDown={(e) => e.key === "Enter" && submit()}
            placeholder="Açıklama (örn: kombi tamiri, 2026 1. taksit emlak vergisi)"
            className={`${inputCls} flex-1`}
          />
          {editingId && (
            <button
              onClick={() => {
                setEditingId(null);
                setForm(emptyForm(form.rent_id));
              }}
              className="flex items-center justify-center gap-1 text-xs font-bold border border-border bg-white px-3 py-2 rounded-lg cursor-pointer"
            >
              <X size={13} /> Vazgeç
            </button>
          )}
          <button
            onClick={submit}
            disabled={isPending}
            className="flex items-center justify-center gap-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-black px-4 py-2 rounded-lg cursor-pointer disabled:opacity-60"
          >
            {isPending ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} {editingId ? "Güncelle" : "Masrafı Ekle"}
          </button>
        </div>
      </div>

      {/* Mülk bazında özet */}
      {rents.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {rents.map((r) => {
            const exp = byProperty.get(r.id) || 0;
            return (
              <button
                key={r.id}
                onClick={() => setPropFilter(propFilter === r.id ? "all" : r.id)}
                className={`text-left rounded-lg border px-3 py-1.5 text-[11px] cursor-pointer transition ${
                  propFilter === r.id ? "border-brand-navy bg-brand-navy/5" : "border-border bg-white hover:bg-surface"
                }`}
              >
                <div className="font-bold text-text">{r.title}</div>
                <div className="text-text-muted">
                  Kira {formatCurrency(Number(r.amount) || 0)} · Masraf <b className={exp ? "text-rose-700" : ""}>{formatCurrency(exp)}</b>
                  {period !== "all" && (
                    <>
                      {" "}
                      · Net <b className="text-emerald-700">{formatCurrency((Number(r.amount) || 0) - exp)}</b>
                    </>
                  )}
                </div>
              </button>
            );
          })}
          {(byProperty.get("") || 0) > 0 && (
            <div className="rounded-lg border border-border bg-white px-3 py-1.5 text-[11px]">
              <div className="font-bold text-text">Genel</div>
              <div className="text-text-muted">
                Masraf <b className="text-rose-700">{formatCurrency(byProperty.get("") || 0)}</b>
              </div>
            </div>
          )}
        </div>
      )}

      {/* KİRA DÖKÜMÜ: seçili mülkün her aldığı kirası ve içinden yapılan harcamalar */}
      {propFilter !== "all" && propFilter !== "" && rentMap.get(propFilter) && (() => {
        const rent = rentMap.get(propFilter)!;
        const received = receivedRents(rent);
        const ofRent = expenses.filter((x) => x.rent_id === rent.id);
        const unlinked = ofRent.filter((x) => !x.rent_period || !received.some((r) => r.period === x.rent_period));
        const totalIn = received.reduce((t, r) => t + r.amount, 0);
        const totalOut = ofRent.reduce((t, x) => t + x.amount, 0);
        return (
          <div className="border border-emerald-200 rounded-xl overflow-hidden">
            <div className="bg-emerald-700 text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-black">
                🏠 {rent.title} — Kira Dökümü
                {rent.counterpart_name ? <span className="font-semibold text-emerald-100"> · Kiracı: {rent.counterpart_name}</span> : null}
              </div>
              <div className="text-[11px] font-semibold flex gap-3">
                <span>Toplam alınan: <b>{formatCurrency(totalIn)}</b></span>
                <span>Toplam masraf: <b>{formatCurrency(totalOut)}</b></span>
                <span>Net: <b className="text-brand-gold">{formatCurrency(totalIn - totalOut)}</b></span>
              </div>
            </div>
            <div className="p-3 grid grid-cols-1 lg:grid-cols-2 gap-3 bg-emerald-50/30">
              {received.length === 0 && (
                <div className="text-[11px] text-text-muted lg:col-span-2">
                  Bu mülke henüz kira tahsilatı girilmemiş. Yukarıdaki Toplanacak Kiralar listesinden “ödeme al” ile tahsilat girin.
                </div>
              )}
              {received.map((r) => {
                const items = ofRent.filter((x) => x.rent_period === r.period).sort((a, b) => (a.date < b.date ? -1 : 1));
                const spent = items.reduce((t, x) => t + x.amount, 0);
                const left = r.amount - spent;
                return (
                  <div key={r.period} className="bg-white border border-border rounded-xl overflow-hidden">
                    <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-border bg-surface/60">
                      <div>
                        <div className="text-xs font-black text-text">{periodName(r.period)} kirası</div>
                        <div className="text-[10px] text-text-muted">
                          {r.count > 1 ? `${r.count} parça ödeme` : "Tahsil edildi"}
                          {r.lastDate ? ` · ${trDate(r.lastDate)}` : ""}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-sm font-black text-emerald-700 tabular-nums">+{formatCurrency(r.amount)}</div>
                        <button
                          onClick={() => addForRent(rent.id, r.period)}
                          className="text-[10px] font-bold text-rose-700 hover:underline cursor-pointer"
                        >
                          + Bu kiraya masraf ekle
                        </button>
                      </div>
                    </div>
                    <div className="divide-y divide-border">
                      {items.length === 0 && <div className="px-3 py-2 text-[11px] text-text-muted italic">Bu kiradan masraf yapılmadı.</div>}
                      {items.map((x) => (
                        <div key={x.id} className="px-3 py-1.5 flex items-center gap-2 text-[11px]">
                          <span className="text-text-muted w-16 shrink-0">{trDate(x.date).slice(0, 5)}</span>
                          <span className="text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200 rounded px-1.5 py-0.5 shrink-0">{x.category}</span>
                          <span className="flex-1 min-w-0 truncate text-text" title={x.description}>
                            {x.description || "-"}
                            <span className="text-text-muted"> · {x.paid_by}</span>
                          </span>
                          <span className="font-black text-rose-700 tabular-nums whitespace-nowrap">−{formatCurrency(x.amount)}</span>
                          <button onClick={() => startEdit(x)} className="p-0.5 text-brand-navy cursor-pointer" title="Düzenle">
                            <Edit3 size={11} />
                          </button>
                        </div>
                      ))}
                    </div>
                    <div className={`px-3 py-1.5 flex justify-between text-[11px] font-black border-t border-border ${left >= 0 ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-800"}`}>
                      <span>Kalan (alınan − masraf)</span>
                      <span className="tabular-nums">{formatCurrency(left)}</span>
                    </div>
                  </div>
                );
              })}
              {unlinked.length > 0 && (
                <div className="bg-white border border-dashed border-border rounded-xl overflow-hidden lg:col-span-2">
                  <div className="px-3 py-2 border-b border-border text-xs font-black text-text">Belirli bir kiraya bağlanmamış masraflar</div>
                  <div className="divide-y divide-border">
                    {unlinked.map((x) => (
                      <div key={x.id} className="px-3 py-1.5 flex items-center gap-2 text-[11px]">
                        <span className="text-text-muted w-20 shrink-0">{trDate(x.date)}</span>
                        <span className="text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200 rounded px-1.5 py-0.5">{x.category}</span>
                        <span className="flex-1 truncate">{x.description || "-"}</span>
                        <span className="font-black text-rose-700 tabular-nums">−{formatCurrency(x.amount)}</span>
                        <button onClick={() => startEdit(x)} className="p-0.5 text-brand-navy cursor-pointer" title="Düzenle">
                          <Edit3 size={11} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {propFilter === "all" && rents.length > 0 && (
        <div className="text-[11px] text-text-muted">💡 Bir mülke tıklayın: o mülkün her aldığınız kirası ve içinden neye ne harcandığı detaylı görünür.</div>
      )}

      {/* Liste */}
      <div className="border border-border rounded-xl overflow-hidden">
        <table className="w-full text-xs">
          <thead className="bg-surface text-text-muted uppercase text-[10px] font-semibold">
            <tr>
              <th className="py-2 px-3 text-left">Tarih</th>
              <th className="py-2 px-3 text-left">Mülk</th>
              <th className="py-2 px-3 text-left">Hangi Kiradan</th>
              <th className="py-2 px-3 text-left">Tür</th>
              <th className="py-2 px-3 text-left">Açıklama</th>
              <th className="py-2 px-3 text-left">Ödeyen</th>
              <th className="py-2 px-3 text-right">Tutar</th>
              <th className="py-2 px-3 text-center w-16">İşlem</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {sortedList.length === 0 && (
              <tr>
                <td colSpan={8} className="py-8 text-center text-text-muted">
                  {periodLabel} için masraf kaydı yok.
                </td>
              </tr>
            )}
            {sortedList.map((e) => (
              <tr key={e.id} className={`hover:bg-surface/50 ${editingId === e.id ? "bg-amber-50" : ""}`}>
                <td className="py-2 px-3 whitespace-nowrap font-semibold">{trDate(e.date)}</td>
                <td className="py-2 px-3">{e.rent_title || "Genel"}</td>
                <td className="py-2 px-3 whitespace-nowrap">
                  {e.rent_period ? (
                    <span className="text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 rounded px-1.5 py-0.5">
                      {periodName(e.rent_period)} kirası
                    </span>
                  ) : (
                    <span className="text-text-muted">-</span>
                  )}
                </td>
                <td className="py-2 px-3">
                  <span className="text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200 rounded px-1.5 py-0.5">{e.category}</span>
                </td>
                <td className="py-2 px-3 text-text-muted">{e.description || "-"}</td>
                <td className="py-2 px-3">{e.paid_by}</td>
                <td className="py-2 px-3 text-right font-black text-rose-700 tabular-nums whitespace-nowrap">−{formatCurrency(e.amount)}</td>
                <td className="py-2 px-3 text-center whitespace-nowrap">
                  <button onClick={() => startEdit(e)} className="p-1 text-brand-navy hover:bg-surface rounded cursor-pointer" title="Düzenle">
                    <Edit3 size={13} />
                  </button>
                  <button onClick={() => remove(e)} className="p-1 text-rose-400 hover:text-rose-600 rounded cursor-pointer" title="Sil">
                    <Trash2 size={13} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
          {sortedList.length > 0 && (
            <tfoot className="bg-surface font-black">
              <tr>
                <td colSpan={6} className="py-2 px-3 text-right uppercase text-[10px]">
                  Toplam Masraf ({periodLabel})
                </td>
                <td className="py-2 px-3 text-right text-rose-700 tabular-nums">−{formatCurrency(totalExpense)}</td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
