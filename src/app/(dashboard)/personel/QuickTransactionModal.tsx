"use client";

import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { X, Wallet, Palmtree, Loader2, Plus, Check } from "lucide-react";
import type { Employee, EmployeeTransaction } from "@/lib/data/types";
import { actionGetEmployeeTransactions, actionSaveEmployeeTransaction } from "@/lib/data/actions";
import { formatCurrency } from "@/lib/formatters";
import { isAdvanceResmi } from "./EmployeeDetailDrawer";

function todayIso() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
}
function trDate(iso: string) {
  const [y, m, d] = iso.split("-");
  return `${d}.${m}.${y}`;
}

interface Props {
  employee: Employee;
  type: "avans" | "izin";
  onClose: () => void;
  onSaved: (updated: Employee) => void;
}

export function QuickTransactionModal({ employee, type, onClose, onSaved }: Props) {
  const isAdv = type === "avans";
  const [emp, setEmp] = useState<Employee>(employee);
  const [date, setDate] = useState(todayIso());
  const [amount, setAmount] = useState("");
  const [days, setDays] = useState("1");
  const [source, setSource] = useState<"resmi" | "gayriresmi">("resmi");
  const [desc, setDesc] = useState("");
  const [recent, setRecent] = useState<EmployeeTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    let alive = true;
    actionGetEmployeeTransactions(employee.id).then((txs) => {
      if (!alive) return;
      setRecent((txs || []).filter((t) => t.type === type));
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [employee.id, type]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const resmiSum = recent.filter((t) => isAdv && isAdvanceResmi(t)).reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const eldenSum = recent.filter((t) => isAdv && !isAdvanceResmi(t)).reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const legacyAdv = isAdv ? Math.round(((Number(emp.total_advances) || 0) - resmiSum - eldenSum) * 100) / 100 : 0;

  function save(keepOpen: boolean) {
    const amt = parseFloat(amount);
    const d = parseFloat(days);
    if (!date) return toast.error("Tarih seçin.");
    if (isAdv && (!amt || amt <= 0)) return toast.error("Geçerli bir avans tutarı girin.");
    if (!isAdv && (!d || d <= 0)) return toast.error("Geçerli bir gün sayısı girin.");

    startTransition(async () => {
      const fd = new FormData();
      fd.set("employee_id", emp.id);
      fd.set("type", type);
      fd.set("transaction_date", date);
      if (isAdv) {
        fd.set("amount", String(amt));
        fd.set("payment_source", source);
      } else {
        fd.set("days", String(d));
      }
      fd.set("description", desc.trim());
      const res = await actionSaveEmployeeTransaction(fd);
      if (!res.success || !res.transaction) {
        toast.error(res.error || "Kaydedilemedi.");
        return;
      }
      // Sunucu ile aynı mantık: toplamlar fark kadar güncellenir
      const updated: Employee = isAdv
        ? { ...emp, total_advances: (Number(emp.total_advances) || 0) + amt }
        : {
            ...emp,
            used_leave_days: (Number(emp.used_leave_days) || 0) + d,
            remaining_leave_days: Math.max(0, (Number(emp.remaining_leave_days) || 0) - d),
          };
      setEmp(updated);
      onSaved(updated);
      const tx = { ...res.transaction, payment_source: isAdv ? source : undefined } as EmployeeTransaction;
      setRecent((prev) => [tx, ...prev]);
      toast.success(
        isAdv
          ? `${emp.full_name}: ${formatCurrency(amt)} avans (${source === "resmi" ? "Resmi" : "Elden"}) eklendi`
          : `${emp.full_name}: ${d} gün izin eklendi`
      );
      setAmount("");
      setDays("1");
      setDesc("");
      if (!keepOpen) onClose();
    });
  }

  const accent = isAdv
    ? { head: "bg-amber-600", btn: "bg-amber-600 hover:bg-amber-700", ring: "focus:border-amber-500", soft: "bg-amber-50 border-amber-200" }
    : { head: "bg-emerald-600", btn: "bg-emerald-600 hover:bg-emerald-700", ring: "focus:border-emerald-500", soft: "bg-emerald-50 border-emerald-200" };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150" onClick={onClose}>
      <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150" onClick={(e) => e.stopPropagation()}>
        <div className={`${accent.head} text-white px-5 py-3.5 flex items-center justify-between`}>
          <div className="flex items-center gap-2">
            {isAdv ? <Wallet size={18} /> : <Palmtree size={18} />}
            <div>
              <div className="text-sm font-black">{isAdv ? "Avans Ekle" : "İzin Ekle"}</div>
              <div className="text-[11px] opacity-90">
                {emp.full_name} · {emp.position}
              </div>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer" aria-label="Kapat">
            <X size={18} />
          </button>
        </div>

        <div className="p-5 space-y-3.5">
          {/* Özet */}
          <div className={`rounded-xl border px-3 py-2 text-[11px] font-semibold flex flex-wrap justify-between gap-2 ${accent.soft}`}>
            {isAdv ? (
              <>
                <span>Toplam avans: <b>{formatCurrency(Number(emp.total_advances) || 0)}</b></span>
                <span>Resmi {formatCurrency(resmiSum)} · Elden {formatCurrency(eldenSum)}</span>
              </>
            ) : (
              <>
                <span>Kullanılan: <b>{emp.used_leave_days} gün</b></span>
                <span>Kalan: <b>{emp.remaining_leave_days} gün</b></span>
              </>
            )}
          </div>
          {isAdv && !loading && legacyAdv > 0 && (
            <div className="text-[10px] text-amber-800 -mt-2">
              Bunun {formatCurrency(legacyAdv)}&apos;si daha önce tarihsiz girilmiş eski avans; korunuyor.
            </div>
          )}

          {isAdv && (
            <div>
              <label className="block text-[11px] font-bold text-text-muted mb-1.5">Ödeme Kanalı *</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setSource("resmi")}
                  className={`py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                    source === "resmi" ? "bg-blue-600 text-white border-blue-600" : "bg-white text-blue-900 border-border hover:bg-blue-50"
                  }`}
                >
                  🏦 Resmi (Banka)
                </button>
                <button
                  type="button"
                  onClick={() => setSource("gayriresmi")}
                  className={`py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                    source === "gayriresmi" ? "bg-amber-600 text-white border-amber-600" : "bg-white text-amber-900 border-border hover:bg-amber-50"
                  }`}
                >
                  💵 Gayriresmi (Elden)
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-text-muted mb-1">{isAdv ? "Tarih *" : "İzin Tarihi *"}</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className={`w-full text-xs border border-border rounded-lg px-2.5 py-2 bg-white outline-none ${accent.ring}`}
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-text-muted mb-1">{isAdv ? "Tutar (₺) *" : "Gün Sayısı *"}</label>
              {isAdv ? (
                <input
                  type="number"
                  step="any"
                  min="1"
                  autoFocus
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && save(false)}
                  placeholder="Örn: 5000"
                  className={`w-full text-sm font-black border border-border rounded-lg px-2.5 py-1.5 bg-white outline-none ${accent.ring}`}
                />
              ) : (
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  autoFocus
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && save(false)}
                  className={`w-full text-sm font-black border border-border rounded-lg px-2.5 py-1.5 bg-white outline-none ${accent.ring}`}
                />
              )}
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-text-muted mb-1">{isAdv ? "Açıklama" : "İzin Sebebi"}</label>
            <input
              type="text"
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && save(false)}
              placeholder={isAdv ? "Acil ihtiyaç, bayram harçlığı..." : "Yıllık izin, rapor, mazeret..."}
              className={`w-full text-xs border border-border rounded-lg px-2.5 py-2 bg-white outline-none ${accent.ring}`}
            />
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={() => save(true)}
              disabled={isPending}
              className="flex-1 flex items-center justify-center gap-1.5 bg-white border border-border hover:bg-surface text-text text-xs font-bold py-2.5 rounded-xl transition cursor-pointer disabled:opacity-60"
              title="Kaydet, pencere açık kalsın (parça parça giriş için)"
            >
              <Plus size={14} /> Kaydet & Yeni
            </button>
            <button
              type="button"
              onClick={() => save(false)}
              disabled={isPending}
              className={`flex-1 flex items-center justify-center gap-1.5 ${accent.btn} text-white text-xs font-black py-2.5 rounded-xl transition shadow-xs cursor-pointer disabled:opacity-60`}
            >
              {isPending ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Kaydet
            </button>
          </div>

          {/* Son kayıtlar */}
          <div className="border-t border-border pt-3">
            <div className="text-[10px] font-bold text-text-muted uppercase mb-1.5">Son {isAdv ? "Avanslar" : "İzinler"}</div>
            {loading ? (
              <div className="text-[11px] text-text-muted flex items-center gap-1">
                <Loader2 size={12} className="animate-spin" /> Yükleniyor…
              </div>
            ) : recent.length === 0 ? (
              <div className="text-[11px] text-text-muted italic">Henüz tarihli kayıt yok.</div>
            ) : (
              <ul className="space-y-1 max-h-36 overflow-y-auto">
                {[...recent]
                  .sort((a, b) => b.transaction_date.localeCompare(a.transaction_date))
                  .slice(0, 6)
                  .map((t) => (
                    <li key={t.id} className="flex items-center justify-between text-[11px] bg-surface/60 rounded-lg px-2.5 py-1.5">
                      <span className="font-semibold text-text">{trDate(t.transaction_date)}</span>
                      {isAdv ? (
                        <>
                          <span className="text-text-muted">{isAdvanceResmi(t) ? "🏦 Resmi" : "💵 Elden"}</span>
                          <span className="font-black text-rose-700">{formatCurrency(Number(t.amount) || 0)}</span>
                        </>
                      ) : (
                        <span className="font-black text-emerald-700">{t.days} gün</span>
                      )}
                    </li>
                  ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
