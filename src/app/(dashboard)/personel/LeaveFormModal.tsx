"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { X, Palmtree, Printer, Loader2, Check, UserCheck, UserX, AlertTriangle } from "lucide-react";
import type { Employee, EmployeeTransaction } from "@/lib/data/types";
import { actionSaveEmployeeTransaction } from "@/lib/data/actions";
import { saveExternalLeave } from "./external-leave-actions";
import {
  DEDUCT_BY_DEFAULT,
  LEAVE_TYPES,
  WORKDAY_HOURS,
  countLeaveDays,
  encodeLeaveDescription,
  hoursBetween,
  longDateTr,
  nextWorkday,
  openPrintPlaceholder,
  printLeaveForm,
  type LeaveMeta,
  type LeaveType,
} from "./leave-utils";

function todayIso() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
}
const norm = (s: string) => s.toLocaleLowerCase("tr-TR").replace(/\s+/g, " ").trim();
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toLocaleString("tr-TR", { maximumFractionDigits: 2 }));

interface Props {
  employees: Employee[];
  initialEmployee?: Employee | null;
  preparedBy: string;
  onClose: () => void;
  /** Sistemdeki personele izin işlendiğinde */
  onSavedEmployee?: (updated: Employee, tx: EmployeeTransaction) => void;
  /** Sistemde olmayan kişi için kayıt arşivlendiğinde */
  onSavedExternal?: () => void;
}

export function LeaveFormModal({ employees, initialEmployee, preparedBy, onClose, onSavedEmployee, onSavedExternal }: Props) {
  const [name, setName] = useState(initialEmployee?.full_name || "");
  const [position, setPosition] = useState(initialEmployee?.position || "");
  const [phone, setPhone] = useState(initialEmployee?.phone || "");
  const [type, setType] = useState<LeaveType>("Yıllık İzin");
  const [mode, setMode] = useState<"gunluk" | "saatlik">("gunluk");
  const [start, setStart] = useState(todayIso());
  const [end, setEnd] = useState(todayIso());
  const [skipSundays, setSkipSundays] = useState(true);
  const [manualDays, setManualDays] = useState<string>("");
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("13:00");
  const [deduct, setDeduct] = useState(true);
  const [note, setNote] = useState("");
  const [isPending, startTransition] = useTransition();

  // Yazılan isim listedeki bir personelle eşleşiyor mu?
  const matched = useMemo(() => {
    if (initialEmployee) return initialEmployee;
    const n = norm(name);
    if (!n) return null;
    return employees.find((e) => norm(e.full_name) === n) || null;
  }, [name, employees, initialEmployee]);

  // Eşleşince görev/telefon otomatik dolsun
  useEffect(() => {
    if (matched && !initialEmployee) {
      setPosition(matched.position || "");
      setPhone(matched.phone || "");
    }
  }, [matched, initialEmployee]);

  useEffect(() => setDeduct(DEDUCT_BY_DEFAULT[type]), [type]);
  useEffect(() => {
    if (end < start) setEnd(start);
  }, [start, end]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const autoDays = countLeaveDays(start, end, skipSundays);
  const hours = hoursBetween(startTime, endTime);
  const days =
    mode === "saatlik"
      ? Math.round((hours / WORKDAY_HOURS) * 100) / 100
      : manualDays !== "" && Number(manualDays) > 0
      ? Number(manualDays)
      : autoDays;
  const returnDate = mode === "saatlik" ? start : nextWorkday(end);

  const remainingNow = matched ? Number(matched.remaining_leave_days) || 0 : 0;
  const remainingAfter = matched && deduct ? Math.round((remainingNow - days) * 100) / 100 : remainingNow;

  function buildMeta(): LeaveMeta | null {
    if (!name.trim()) {
      toast.error("Ad soyad yazın.");
      return null;
    }
    if (mode === "saatlik" && hours <= 0) {
      toast.error("Bitiş saati başlangıçtan sonra olmalı.");
      return null;
    }
    if (mode === "gunluk" && days <= 0) {
      toast.error("İzin gün sayısı 0 olamaz.");
      return null;
    }
    return {
      mode,
      type,
      start,
      end: mode === "saatlik" ? start : end,
      returnDate,
      startTime: mode === "saatlik" ? startTime : undefined,
      endTime: mode === "saatlik" ? endTime : undefined,
      hours: mode === "saatlik" ? hours : undefined,
      days,
      deduct: !!matched && deduct,
      note,
    };
  }

  function personForPrint(): Employee {
    if (matched) return matched;
    return {
      id: "harici",
      full_name: name.trim(),
      phone: phone.trim(),
      position: position.trim() || "-",
      start_date: "",
      salary: 0,
      total_advances: 0,
      used_leave_days: 0,
      remaining_leave_days: 0,
      notes: "",
      created_by_name: "",
      created_at: "",
    } as Employee;
  }

  function handleSave(andPrint: boolean) {
    const meta = buildMeta();
    if (!meta) return;
    const description = encodeLeaveDescription(meta);
    const win = andPrint ? openPrintPlaceholder() : null;
    const fail = (msg: string) => {
      toast.error(msg);
      try {
        win?.close();
      } catch {}
    };

    startTransition(async () => {
      if (matched) {
        const fd = new FormData();
        fd.set("employee_id", matched.id);
        fd.set("type", "izin");
        fd.set("transaction_date", meta.start);
        // Yıllık izinden düşülmeyecekse gün 0 kaydedilir; gerçek süre etiketin içinde saklanır
        fd.set("days", String(meta.deduct ? meta.days : 0));
        fd.set("description", description);
        const res = await actionSaveEmployeeTransaction(fd);
        if (!res.success || !res.transaction) {
          fail(res.error || "İzin kaydedilemedi.");
          return;
        }
        const d = meta.deduct ? meta.days : 0;
        const updated: Employee = {
          ...matched,
          used_leave_days: (Number(matched.used_leave_days) || 0) + d,
          remaining_leave_days: Math.round(((Number(matched.remaining_leave_days) || 0) - d) * 100) / 100,
        };
        onSavedEmployee?.(updated, res.transaction as EmployeeTransaction);
        toast.success(
          `${matched.full_name}: ${meta.mode === "saatlik" ? `${fmt(hours)} saat` : `${fmt(meta.days)} gün`} ${meta.type.toLocaleLowerCase("tr-TR")} kaydedildi${
            meta.deduct ? ` · Kalan: ${fmt(updated.remaining_leave_days)} gün` : ""
          }`
        );
        if (andPrint)
          printLeaveForm({
            employee: updated,
            tx: res.transaction as EmployeeTransaction,
            preparedBy,
            remainingAfter: updated.remaining_leave_days,
            win,
          });
      } else {
        const res = await saveExternalLeave({
          full_name: name,
          position,
          phone,
          transaction_date: meta.start,
          days: meta.days,
          description,
        });
        if (!res.success || !res.item) {
          fail(res.error || "Kaydedilemedi.");
          return;
        }
        onSavedExternal?.();
        toast.success(`${name.trim()} için izin formu hazırlandı (sistemde kayıtlı olmayan kişi).`);
        if (andPrint)
          printLeaveForm({
            employee: personForPrint(),
            tx: { id: res.item.id, transaction_date: meta.start, days: meta.days, description, type: "izin" } as EmployeeTransaction,
            preparedBy,
            win,
          });
      }
      onClose();
    });
  }

  function handlePrintOnly() {
    const meta = buildMeta();
    if (!meta) return;
    printLeaveForm({
      employee: personForPrint(),
      tx: { id: "taslak", transaction_date: meta.start, days: meta.days, description: encodeLeaveDescription(meta), type: "izin" } as EmployeeTransaction,
      preparedBy,
      remainingAfter: matched && meta.deduct ? remainingAfter : null,
    });
  }

  const inputCls = "w-full text-xs border border-border rounded-lg px-2.5 py-2 bg-white outline-none focus:border-emerald-500";

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150" onClick={onClose}>
      <div
        className="bg-white w-full max-w-xl max-h-[92vh] rounded-2xl shadow-2xl overflow-hidden flex flex-col animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-emerald-700 text-white px-5 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Palmtree size={18} />
            <div>
              <div className="text-sm font-black">İzin Gir & Form Yazdır</div>
              <div className="text-[11px] opacity-90">Günlük veya saatlik izin · Resmi izin formu otomatik hazırlanır</div>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer" aria-label="Kapat">
            <X size={18} />
          </button>
        </div>

        <div className="overflow-y-auto p-5 space-y-4">
          {/* Kişi */}
          <div className="space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-text-muted mb-1">Ad Soyad *</label>
                <input
                  list="izin-personel-listesi"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  readOnly={!!initialEmployee}
                  placeholder="İsim yazın veya listeden seçin"
                  autoFocus={!initialEmployee}
                  className={`${inputCls} font-bold ${initialEmployee ? "bg-surface" : ""}`}
                />
                <datalist id="izin-personel-listesi">
                  {employees.map((e) => (
                    <option key={e.id} value={e.full_name}>
                      {e.position}
                    </option>
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-text-muted mb-1">Görevi</label>
                <input value={position} onChange={(e) => setPosition(e.target.value)} placeholder="Örn: Depo görevlisi" className={inputCls} />
              </div>
            </div>
            {name.trim() &&
              (matched ? (
                <div className="flex items-center justify-between gap-2 text-[11px] font-semibold rounded-lg px-3 py-2 bg-emerald-50 border border-emerald-200 text-emerald-900">
                  <span className="flex items-center gap-1.5">
                    <UserCheck size={14} /> Sistemde kayıtlı personel — izin kaydına işlenecek
                  </span>
                  <span>
                    Kalan hak:{" "}
                    <b className={remainingNow < 0 ? "text-rose-700" : ""}>{fmt(remainingNow)} gün</b>
                  </span>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 text-[11px] font-semibold rounded-lg px-3 py-2 bg-slate-50 border border-slate-200 text-slate-700">
                  <UserX size={14} /> Sistemde kayıtlı değil — sadece izin formu hazırlanır ve arşivlenir (izin bakiyesi tutulmaz)
                </div>
              ))}
          </div>

          {/* Tür & şekil */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-bold text-text-muted mb-1">İzin Türü</label>
              <select value={type} onChange={(e) => setType(e.target.value as LeaveType)} className={`${inputCls} font-semibold`}>
                {LEAVE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-text-muted mb-1">İzin Şekli</label>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    ["gunluk", "📅 Günlük"],
                    ["saatlik", "⏱️ Saatlik"],
                  ] as const
                ).map(([k, l]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setMode(k)}
                    className={`py-2 rounded-lg text-xs font-bold border transition cursor-pointer ${
                      mode === k ? "bg-emerald-600 text-white border-emerald-600" : "bg-white text-text border-border hover:bg-surface"
                    }`}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Tarih / saat */}
          {mode === "gunluk" ? (
            <div className="bg-surface/60 border border-border rounded-xl p-3 space-y-2.5">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-text-muted mb-1">Başlangıç</label>
                  <input type="date" value={start} onChange={(e) => setStart(e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-text-muted mb-1">Bitiş</label>
                  <input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} className={inputCls} />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label className="block text-[11px] font-bold text-text-muted mb-1">Gün (otomatik: {fmt(autoDays)})</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    value={manualDays}
                    onChange={(e) => setManualDays(e.target.value)}
                    placeholder={String(autoDays)}
                    className={`${inputCls} font-black`}
                  />
                </div>
              </div>
              <label className="flex items-center gap-1.5 text-[11px] font-semibold text-text-muted cursor-pointer">
                <input type="checkbox" checked={skipSundays} onChange={(e) => setSkipSundays(e.target.checked)} className="accent-emerald-600" />
                Pazar günlerini sayma
              </label>
              <div className="text-[11px] text-text">
                🗓️ <b>{longDateTr(start)}</b>
                {start !== end && (
                  <>
                    {" "}– <b>{longDateTr(end)}</b>
                  </>
                )}{" "}
                · <b>{fmt(days)} gün</b> · İşe dönüş: <b>{longDateTr(returnDate)}</b>
              </div>
            </div>
          ) : (
            <div className="bg-surface/60 border border-border rounded-xl p-3 space-y-2.5">
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-text-muted mb-1">Tarih</label>
                  <input type="date" value={start} onChange={(e) => setStart(e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-text-muted mb-1">Başlangıç Saati</label>
                  <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-text-muted mb-1">Bitiş Saati</label>
                  <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className={inputCls} />
                </div>
              </div>
              <div className="text-[11px] text-text">
                ⏱️ <b>{longDateTr(start)}</b> · {startTime}–{endTime} · <b>{fmt(hours)} saat</b>
                <span className="text-text-muted">
                  {" "}
                  (= {fmt(days)} gün, 1 gün = {WORKDAY_HOURS} saat)
                </span>
              </div>
            </div>
          )}

          {/* Düşülsün mü */}
          {matched && (
            <div className="space-y-1.5">
              <label className="flex items-center gap-2 text-xs font-semibold text-text cursor-pointer">
                <input type="checkbox" checked={deduct} onChange={(e) => setDeduct(e.target.checked)} className="accent-emerald-600 w-4 h-4" />
                Yıllık izin hakkından düşülsün
                {deduct && (
                  <span className="text-[11px] text-text-muted">
                    ({fmt(remainingNow)} → <b className={remainingAfter < 0 ? "text-rose-700" : "text-emerald-700"}>{fmt(remainingAfter)} gün</b>)
                  </span>
                )}
              </label>
              {deduct && remainingAfter < 0 && (
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-1.5">
                  <AlertTriangle size={13} /> İzin hakkı yetersiz: kayıt yapılırsa kalan izin {fmt(remainingAfter)} gün (eksi) olacak.
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold text-text-muted mb-1">Açıklama / İzin Sebebi</label>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Örn: Memlekete gidecek, doktor randevusu..." className={inputCls} />
          </div>

          {!matched && (
            <div>
              <label className="block text-[11px] font-bold text-text-muted mb-1">Telefon (opsiyonel)</label>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="05xx xxx xx xx" className={inputCls} />
            </div>
          )}
        </div>

        <div className="border-t border-border p-4 flex flex-wrap gap-2 bg-surface/40">
          <button
            type="button"
            onClick={handlePrintOnly}
            disabled={isPending}
            className="flex items-center justify-center gap-1.5 bg-white border border-border hover:bg-surface text-text text-xs font-bold px-4 py-2.5 rounded-xl cursor-pointer"
            title="Kaydetmeden sadece formu yazdır"
          >
            <Printer size={14} /> Sadece Yazdır
          </button>
          <div className="flex-1" />
          <button
            type="button"
            onClick={() => handleSave(false)}
            disabled={isPending}
            className="flex items-center justify-center gap-1.5 bg-white border border-emerald-300 hover:bg-emerald-50 text-emerald-800 text-xs font-bold px-4 py-2.5 rounded-xl cursor-pointer disabled:opacity-60"
          >
            <Check size={14} /> Kaydet
          </button>
          <button
            type="button"
            onClick={() => handleSave(true)}
            disabled={isPending}
            className="flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black px-4 py-2.5 rounded-xl shadow-xs cursor-pointer disabled:opacity-60"
          >
            {isPending ? <Loader2 size={14} className="animate-spin" /> : <Printer size={14} />} Kaydet & Yazdır
          </button>
        </div>
      </div>
    </div>
  );
}
