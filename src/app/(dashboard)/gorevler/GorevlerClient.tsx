"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ClipboardList,
  CalendarDays,
  ArrowRight,
  Loader2,
  Search,
  Trash2,
  ChevronDown,
  ChevronRight,
  AlertTriangle,
  Clock,
  CheckCircle2,
} from "lucide-react";
import {
  ROLE_LABELS,
  TASK_STATUS_META,
  completeLabel,
  isTaskOpen,
  type AssignableUser,
  type Task,
  type TaskStatus,
} from "@/lib/tasks/types";
import { updateTaskStatus, deleteTask } from "@/lib/tasks/actions";

const KIND_LABEL: Record<string, { label: string; dot: string }> = {
  sevkiyat: { label: "Sevkiyat", dot: "bg-sky-500" },
  tahsilat: { label: "Tahsilat", dot: "bg-emerald-500" },
  odeme: { label: "Ödeme", dot: "bg-rose-500" },
  nakliye: { label: "Nakliyeci Ödemesi", dot: "bg-orange-500" },
  cek: { label: "Çek", dot: "bg-violet-500" },
  vergi: { label: "Vergi / SSK", dot: "bg-red-700" },
  kredi: { label: "Kredi Taksiti", dot: "bg-indigo-500" },
  kira: { label: "Kira", dot: "bg-teal-500" },
  arac: { label: "Araç", dot: "bg-amber-500" },
  serbest: { label: "Görev", dot: "bg-slate-500" },
};

function money(n: number) {
  return new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 2 }).format(n || 0);
}
function trDate(iso: string) {
  if (!iso) return "-";
  const [y, m, d] = iso.split("-");
  return `${d}.${m}.${y}`;
}
function timeOf(iso: string) {
  try {
    return new Date(iso).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

type Tab = "acik" | "bugun" | "geciken" | "tamamlanan" | "tumu";

interface Props {
  initialTasks: Task[];
  users: AssignableUser[];
  canManage: boolean;
  currentUserId: string;
  today: string;
}

export function GorevlerClient({ initialTasks, users, canManage, currentUserId, today }: Props) {
  const router = useRouter();
  const [tasks, setTasks] = useState<Task[]>(initialTasks);
  useEffect(() => setTasks(initialTasks), [initialTasks]);
  const [tab, setTab] = useState<Tab>("acik");
  const [who, setWho] = useState<string>(canManage ? "all" : currentUserId);
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [completing, setCompleting] = useState<Task | null>(null);
  const [note, setNote] = useState("");
  const [newDate, setNewDate] = useState("");
  const [openHist, setOpenHist] = useState<Record<string, boolean>>({});
  const [, startTransition] = useTransition();

  const base = useMemo(() => {
    let l = tasks;
    if (who === "mine") l = l.filter((t) => t.assignee_id === currentUserId);
    else if (who !== "all") l = l.filter((t) => t.assignee_id === who);
    const q = search.trim().toLocaleLowerCase("tr-TR");
    if (q)
      l = l.filter((t) =>
        [t.title, t.instruction, t.assignee_name, t.subtitle || ""].some((x) => x.toLocaleLowerCase("tr-TR").includes(q))
      );
    return l;
  }, [tasks, who, currentUserId, search]);

  const counts = useMemo(() => {
    const open = base.filter((t) => isTaskOpen(t.status));
    return {
      acik: open.length,
      bugun: open.filter((t) => t.due_date === today).length,
      geciken: open.filter((t) => t.due_date < today).length,
      tamamlanan: base.filter((t) => t.status === "Tamamlandı").length,
      tumu: base.length,
    };
  }, [base, today]);

  const visible = useMemo(() => {
    let l = base;
    if (tab === "acik") l = l.filter((t) => isTaskOpen(t.status));
    else if (tab === "bugun") l = l.filter((t) => isTaskOpen(t.status) && t.due_date === today);
    else if (tab === "geciken") l = l.filter((t) => isTaskOpen(t.status) && t.due_date < today);
    else if (tab === "tamamlanan") l = l.filter((t) => t.status === "Tamamlandı");
    return [...l].sort((a, b) => {
      if (tab === "tamamlanan" || tab === "tumu") return a.updated_at < b.updated_at ? 1 : -1;
      return a.due_date === b.due_date ? (a.created_at < b.created_at ? -1 : 1) : a.due_date < b.due_date ? -1 : 1;
    });
  }, [base, tab, today]);

  function setStatus(t: Task, status: TaskStatus, opts: { note?: string; newDate?: string } = {}) {
    setBusyId(t.id);
    startTransition(async () => {
      const res = await updateTaskStatus(t.id, status, opts);
      setBusyId(null);
      if (res.success && res.task) {
        setTasks((prev) => prev.map((x) => (x.id === t.id ? res.task! : x)));
        toast.success(status === "Tamamlandı" ? `${completeLabel(t.ref)} — kayıt her yerde güncellendi.` : `Görev: ${status}`);
        setCompleting(null);
        setNote("");
        setNewDate("");
        router.refresh();
      } else toast.error(res.error || "Güncellenemedi.");
    });
  }

  function handleDelete(t: Task) {
    if (!confirm("Bu görev silinsin mi?")) return;
    setBusyId(t.id);
    startTransition(async () => {
      const res = await deleteTask(t.id);
      setBusyId(null);
      if (res.success) {
        setTasks((prev) => prev.filter((x) => x.id !== t.id));
        toast.success("Görev silindi.");
      } else toast.error(res.error || "Silinemedi.");
    });
  }

  const tabs: [Tab, string, any][] = [
    ["acik", "Açık", Clock],
    ["bugun", "Bugün", CalendarDays],
    ["geciken", "Geciken", AlertTriangle],
    ["tamamlanan", "Tamamlanan", CheckCircle2],
    ["tumu", "Tümü", ClipboardList],
  ];

  return (
    <div className="space-y-5">
      {/* Başlık */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-text flex items-center gap-2">
            <ClipboardList className="text-brand-navy" size={24} />
            {canManage ? "Görevler" : "Görevlerim"}
          </h1>
          <p className="text-xs text-text-muted mt-0.5">
            Takvimden atanan işler. Tamamlandığında ilgili kayıt (çek, vade, sevkiyat, kira…) her yerde otomatik güncellenir.
          </p>
        </div>
        <Link
          href="/takvim"
          className="flex items-center gap-1.5 bg-brand-gold hover:bg-brand-gold-light text-brand-navy px-4 py-2 rounded-xl text-xs font-bold transition shadow-xs"
        >
          <CalendarDays size={15} /> Takvime Git
        </Link>
      </div>

      {/* Özet kartları */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-brand-navy text-white rounded-2xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-brand-gold font-bold">Açık Görev</div>
          <div className="text-2xl font-black mt-1">{counts.acik}</div>
        </div>
        <div className="bg-white border border-border rounded-2xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-amber-700 font-bold">Bugün</div>
          <div className="text-2xl font-black mt-1 text-amber-700">{counts.bugun}</div>
        </div>
        <div className={`rounded-2xl p-4 border ${counts.geciken ? "bg-rose-50 border-rose-200" : "bg-white border-border"}`}>
          <div className="text-[11px] uppercase tracking-wider text-rose-700 font-bold">Geciken</div>
          <div className={`text-2xl font-black mt-1 ${counts.geciken ? "text-rose-700" : "text-text"}`}>{counts.geciken}</div>
        </div>
        <div className="bg-white border border-border rounded-2xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-emerald-700 font-bold">Tamamlanan</div>
          <div className="text-2xl font-black mt-1 text-emerald-700">{counts.tamamlanan}</div>
        </div>
      </div>

      {/* Filtreler */}
      <div className="bg-white border border-border rounded-2xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {tabs.map(([k, label, Icon]) => (
            <button
              key={k}
              onClick={() => setTab(k)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                tab === k ? "bg-brand-navy text-white" : "bg-surface text-text-muted hover:text-text border border-border"
              }`}
            >
              <Icon size={13} /> {label} <span className="opacity-70 tabular-nums">{counts[k]}</span>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          {canManage && (
            <select
              value={who}
              onChange={(e) => setWho(e.target.value)}
              className="text-xs border border-border rounded-lg px-2.5 py-1.5 bg-white outline-none font-semibold"
            >
              <option value="all">Tüm çalışanlar</option>
              <option value="mine">Bana atananlar</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name} ({ROLE_LABELS[u.role] || u.role})
                </option>
              ))}
            </select>
          )}
          <div className="relative">
            <Search size={13} className="absolute left-2 top-1/2 -translate-y-1/2 text-text-muted" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Görevlerde ara..."
              className="text-xs border border-border rounded-lg pl-7 pr-2.5 py-1.5 bg-white outline-none w-44"
            />
          </div>
        </div>
      </div>

      {/* Liste */}
      <div className="space-y-2.5">
        {visible.length === 0 && (
          <div className="bg-white border border-border rounded-2xl py-14 text-center">
            <ClipboardList size={34} className="mx-auto text-neutral-300" />
            <div className="text-sm font-semibold text-text-muted mt-2">
              {tab === "acik" ? "Açık görev yok 🎉" : "Bu filtrede görev yok."}
            </div>
          </div>
        )}

        {visible.map((t) => {
          const sm = TASK_STATUS_META[t.status];
          const kind = KIND_LABEL[t.ref.kind] || KIND_LABEL.serbest;
          const mine = t.assignee_id === currentUserId;
          const open = isTaskOpen(t.status);
          const canAct = open && (mine || canManage);
          const overdue = open && t.due_date < today;
          const busy = busyId === t.id;
          return (
            <div
              key={t.id}
              className={`bg-white border rounded-2xl p-4 shadow-xs ${overdue ? "border-rose-300" : "border-border"} ${
                t.status === "İptal Edildi" ? "opacity-60" : ""
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-black uppercase tracking-wide">
                    <span className="flex items-center gap-1 bg-surface border border-border px-2 py-0.5 rounded-full text-text">
                      <span className={`w-1.5 h-1.5 rounded-full ${kind.dot}`} /> {kind.label}
                    </span>
                    <span className={`px-2 py-0.5 rounded-full border ${sm.badge}`}>
                      {sm.emoji} {t.status}
                    </span>
                    {overdue && <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 border border-rose-200 animate-pulse">Gecikti</span>}
                    {t.due_date === today && open && (
                      <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">Bugün</span>
                    )}
                  </div>
                  <h3 className={`text-sm font-black text-text mt-1.5 ${t.status === "Tamamlandı" ? "line-through text-text-muted" : ""}`}>{t.title}</h3>
                  {t.subtitle && <div className="text-[11px] text-text-muted truncate">{t.subtitle}</div>}
                  <div className="mt-2 text-xs text-text bg-amber-50/60 border border-amber-100 rounded-lg px-3 py-2 whitespace-pre-wrap break-words">
                    📋 {t.instruction}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-[11px] text-text-muted">
                    <span>
                      👤 <b className="text-text">{t.assignee_name}</b> {mine && <span className="text-amber-700 font-bold">(sen)</span>}
                    </span>
                    <span>Atayan: {t.assigned_by_name}</span>
                    <span>Son tarih: <b className={overdue ? "text-rose-700" : "text-text"}>{trDate(t.due_date)}</b></span>
                    <span>{timeOf(t.created_at)}</span>
                  </div>
                  {t.completion_note && <div className="text-[11px] text-emerald-700 mt-1">✔ Not: {t.completion_note}</div>}
                  {t.history.length > 1 && (
                    <button
                      onClick={() => setOpenHist((p) => ({ ...p, [t.id]: !p[t.id] }))}
                      className="mt-1 flex items-center gap-0.5 text-[10px] font-bold text-brand-navy hover:underline cursor-pointer"
                    >
                      {openHist[t.id] ? <ChevronDown size={11} /> : <ChevronRight size={11} />} Geçmiş ({t.history.length})
                    </button>
                  )}
                  {openHist[t.id] && (
                    <ol className="mt-1 text-[10px] text-text-muted border-l-2 border-border pl-3 space-y-0.5">
                      {t.history.map((h, i) => (
                        <li key={i}>
                          <b>{h.status}</b> — {h.by} · {timeOf(h.at)}
                          {h.note ? ` · ${h.note}` : ""}
                        </li>
                      ))}
                    </ol>
                  )}
                </div>

                <div className="flex flex-col items-end gap-2">
                  {t.amount != null && Number(t.amount) > 0 && (
                    <span className={`text-base font-black tabular-nums ${t.direction === "in" ? "text-emerald-700" : t.direction === "out" ? "text-rose-700" : "text-text"}`}>
                      {t.direction === "in" ? "+" : t.direction === "out" ? "−" : ""}
                      {money(Number(t.amount))}
                    </span>
                  )}
                  <div className="flex flex-wrap justify-end gap-1.5">
                    {canAct && t.status === "Atandı" && (
                      <button
                        onClick={() => setStatus(t, "İşleme Alındı")}
                        disabled={busy}
                        className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100 cursor-pointer"
                      >
                        🔄 İşleme Al
                      </button>
                    )}
                    {canAct && (
                      <button
                        onClick={() => {
                          setCompleting(t);
                          setNote("");
                          setNewDate("");
                        }}
                        disabled={busy}
                        className="px-3 py-1.5 rounded-lg text-[11px] font-black bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                      >
                        ✅ {completeLabel(t.ref)}
                      </button>
                    )}
                    {canManage && open && (
                      <button
                        onClick={() => setStatus(t, "İptal Edildi")}
                        disabled={busy}
                        className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-white text-rose-700 border border-rose-200 hover:bg-rose-50 cursor-pointer"
                      >
                        ✖️ İptal
                      </button>
                    )}
                    {canManage && (
                      <button
                        onClick={() => handleDelete(t)}
                        disabled={busy}
                        className="p-1.5 rounded-lg text-text-muted hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                        title="Sil"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                    {busy && <Loader2 size={14} className="animate-spin text-text-muted" />}
                  </div>
                  <div className="flex gap-3 text-[11px] font-bold">
                    <Link href={`/takvim?gun=${t.event_date}`} className="text-brand-navy hover:underline flex items-center gap-0.5">
                      Takvimde gör <ArrowRight size={11} />
                    </Link>
                    {(canManage || ["sevkiyat", "arac"].includes(t.ref.kind)) && (
                      <Link href={t.href} className="text-text-muted hover:text-brand-navy hover:underline flex items-center gap-0.5">
                        Kayda git <ArrowRight size={11} />
                      </Link>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Tamamlama onayı */}
      {completing && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4" onClick={() => setCompleting(null)}>
          <div className="bg-white w-full max-w-sm rounded-2xl shadow-2xl p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-sm font-black text-text flex items-center gap-2">
              <CheckCircle2 className="text-emerald-600" size={18} /> {completeLabel(completing.ref)}
            </h3>
            <p className="text-xs text-text-muted">
              <b className="text-text">{completing.title}</b>
              {completing.amount ? ` · ${money(Number(completing.amount))}` : ""} tamamlandı olarak işaretlenecek. İlgili kayıt da otomatik
              güncellenir.
            </p>
            {completing.ref.kind === "arac" && (
              <div>
                <label className="block text-[10px] font-bold text-text-muted mb-1 uppercase">Yeni Bitiş Tarihi *</label>
                <input
                  type="date"
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                  className="w-full text-xs border border-border rounded-lg px-2.5 py-2 bg-white outline-none focus:border-emerald-500"
                />
              </div>
            )}
            <div>
              <label className="block text-[10px] font-bold text-text-muted mb-1 uppercase">Not (opsiyonel)</label>
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Örn: Nakit alındı, makbuz kasada"
                className="w-full text-xs border border-border rounded-lg px-2.5 py-2 bg-white outline-none focus:border-emerald-500"
              />
            </div>
            <div className="flex gap-2 pt-1">
              <button
                onClick={() => setCompleting(null)}
                className="flex-1 bg-white border border-border text-text text-xs font-bold py-2.5 rounded-xl cursor-pointer"
              >
                Vazgeç
              </button>
              <button
                onClick={() => {
                  if (completing.ref.kind === "arac" && !newDate) return toast.error("Yeni bitiş tarihini girin.");
                  setStatus(completing, "Tamamlandı", { note: note.trim() || undefined, newDate: newDate || undefined });
                }}
                disabled={busyId === completing.id}
                className="flex-1 flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black py-2.5 rounded-xl cursor-pointer disabled:opacity-60"
              >
                {busyId === completing.id ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />} Onayla
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
