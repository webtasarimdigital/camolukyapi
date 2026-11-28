"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  CalendarDays,
  Plus,
  Search,
  Trash2,
  Edit3,
  Check,
  X,
  Loader2,
  Clock,
  ChevronDown,
  ChevronRight,
  ClipboardList,
} from "lucide-react";
import { NOTE_STATUSES, NOTE_STATUS_META, type CalendarNote, type NoteStatus } from "./notes-types";
import { saveCalendarNote, updateCalendarNoteStatus, deleteCalendarNote } from "./notes-actions";

const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const WEEKDAYS = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];

function longDate(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${d} ${MONTHS[m - 1]} ${y}, ${WEEKDAYS[wd]}`;
}
function timeOf(iso?: string | null) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString("tr-TR", {
      timeZone: "Europe/Istanbul",
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}
const isOpen = (s: NoteStatus) => s === "Bekliyor" || s === "İşleme Alındı";

interface Props {
  notes: CalendarNote[];
  setNotes: (updater: (prev: CalendarNote[]) => CalendarNote[]) => void;
  selected: string;
  today: string;
  viewMonth: string; // YYYY-MM
  onSelectDate: (key: string) => void;
  userName: string;
  canDeleteAll: boolean;
}

export function DailyNotes({ notes, setNotes, selected, today, viewMonth, onSelectDate, userName, canDeleteAll }: Props) {
  const [scope, setScope] = useState<"day" | "month" | "all">("day");
  const [statusFilter, setStatusFilter] = useState<NoteStatus | "open" | "all">("all");
  const [search, setSearch] = useState("");
  const [sortDesc, setSortDesc] = useState(true);
  const [isPending, startTransition] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);

  // Yeni not formu
  const [newDate, setNewDate] = useState(selected);
  const [newText, setNewText] = useState("");
  const [newStatus, setNewStatus] = useState<NoteStatus>("Bekliyor");
  useEffect(() => setNewDate(selected), [selected]);

  // Düzenleme
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDate, setEditDate] = useState("");
  const [editText, setEditText] = useState("");
  const [openHistory, setOpenHistory] = useState<Record<string, boolean>>({});

  const scoped = useMemo(() => {
    let list = notes;
    if (scope === "day") list = list.filter((n) => n.date === selected);
    else if (scope === "month") list = list.filter((n) => n.date.startsWith(viewMonth));
    const q = search.trim().toLocaleLowerCase("tr-TR");
    if (q) list = list.filter((n) => n.text.toLocaleLowerCase("tr-TR").includes(q) || n.created_by_name.toLocaleLowerCase("tr-TR").includes(q));
    return list;
  }, [notes, scope, selected, viewMonth, search]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: scoped.length, open: 0 };
    for (const s of NOTE_STATUSES) c[s] = 0;
    for (const n of scoped) {
      c[n.status]++;
      if (isOpen(n.status)) c.open++;
    }
    return c;
  }, [scoped]);

  const visible = useMemo(() => {
    let list = scoped;
    if (statusFilter === "open") list = list.filter((n) => isOpen(n.status));
    else if (statusFilter !== "all") list = list.filter((n) => n.status === statusFilter);
    return [...list].sort((a, b) => {
      if (a.date !== b.date) return sortDesc ? (a.date < b.date ? 1 : -1) : a.date < b.date ? -1 : 1;
      return a.created_at < b.created_at ? -1 : 1;
    });
  }, [scoped, statusFilter, sortDesc]);

  const groups = useMemo(() => {
    const g: [string, CalendarNote[]][] = [];
    for (const n of visible) {
      const last = g[g.length - 1];
      if (last && last[0] === n.date) last[1].push(n);
      else g.push([n.date, [n]]);
    }
    return g;
  }, [visible]);

  function handleAdd(e?: React.FormEvent) {
    e?.preventDefault();
    if (!newText.trim()) {
      toast.error("Not metni yazın.");
      return;
    }
    startTransition(async () => {
      const res = await saveCalendarNote({ date: newDate, text: newText, status: newStatus });
      if (res.success && res.note) {
        setNotes((prev) => [res.note!, ...prev]);
        setNewText("");
        setNewStatus("Bekliyor");
        if (newDate !== selected && scope === "day") onSelectDate(newDate);
        toast.success("Not eklendi.");
      } else toast.error(res.error || "Not eklenemedi.");
    });
  }

  function handleStatus(n: CalendarNote, status: NoteStatus) {
    if (n.status === status) return;
    setBusyId(n.id);
    // İyimser güncelleme
    setNotes((prev) => prev.map((x) => (x.id === n.id ? { ...x, status } : x)));
    startTransition(async () => {
      const res = await updateCalendarNoteStatus(n.id, status);
      setBusyId(null);
      if (res.success && res.note) {
        setNotes((prev) => prev.map((x) => (x.id === n.id ? res.note! : x)));
        toast.success(`Statü: ${status}`);
      } else {
        setNotes((prev) => prev.map((x) => (x.id === n.id ? n : x)));
        toast.error(res.error || "Statü güncellenemedi.");
      }
    });
  }

  function startEdit(n: CalendarNote) {
    setEditingId(n.id);
    setEditDate(n.date);
    setEditText(n.text);
  }

  function handleSaveEdit(n: CalendarNote) {
    if (!editText.trim()) {
      toast.error("Not boş olamaz.");
      return;
    }
    setBusyId(n.id);
    startTransition(async () => {
      const res = await saveCalendarNote({ id: n.id, date: editDate, text: editText, status: n.status });
      setBusyId(null);
      if (res.success && res.note) {
        setNotes((prev) => prev.map((x) => (x.id === n.id ? res.note! : x)));
        setEditingId(null);
        toast.success("Not güncellendi.");
      } else toast.error(res.error || "Not güncellenemedi.");
    });
  }

  function handleDelete(n: CalendarNote) {
    if (!confirm("Bu not silinsin mi? Bu işlem geri alınamaz.")) return;
    setBusyId(n.id);
    startTransition(async () => {
      const res = await deleteCalendarNote(n.id);
      setBusyId(null);
      if (res.success) {
        setNotes((prev) => prev.filter((x) => x.id !== n.id));
        toast.success("Not silindi.");
      } else toast.error(res.error || "Not silinemedi.");
    });
  }

  const [vy, vm] = viewMonth.split("-").map(Number);
  const scopeLabel =
    scope === "day" ? longDate(selected) : scope === "month" ? `${MONTHS[vm - 1]} ${vy}` : "Tüm notlar";

  return (
    <div className="bg-white border border-border rounded-2xl shadow-xs overflow-hidden">
      {/* Başlık */}
      <div className="bg-gradient-to-r from-brand-navy to-brand-navy-2 text-white px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-black flex items-center gap-2">
            <ClipboardList size={17} className="text-brand-gold" /> Günlük Notlar
          </h2>
          <p className="text-[11px] text-slate-300 mt-0.5">{scopeLabel} · {counts.all} not, {counts.open} açık</p>
        </div>
        <div className="flex bg-white/10 p-1 rounded-xl">
          {(
            [
              ["day", "Seçili Gün"],
              ["month", "Bu Ay"],
              ["all", "Tümü"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              onClick={() => setScope(k)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                scope === k ? "bg-brand-gold text-brand-navy" : "text-slate-200 hover:text-white"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Yeni Not */}
      <form onSubmit={handleAdd} className="p-4 border-b border-border bg-amber-50/30 space-y-2.5">
        <div className="grid grid-cols-1 md:grid-cols-[150px_minmax(0,1fr)] gap-2.5">
          <div>
            <label className="block text-[10px] font-bold text-text-muted mb-1 uppercase">Tarih</label>
            <input
              type="date"
              value={newDate}
              onChange={(e) => setNewDate(e.target.value)}
              required
              className="w-full text-xs border border-border rounded-lg px-2.5 py-2 bg-white outline-none focus:border-brand-navy"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-text-muted mb-1 uppercase">Not</label>
            <textarea
              value={newText}
              onChange={(e) => setNewText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) handleAdd();
              }}
              rows={2}
              placeholder="Örn: Baydemirler'e kalan 3 palet için dönüş yapılacak, İZOMERK çekini bankaya teslim et..."
              className="w-full text-xs border border-border rounded-lg px-2.5 py-2 bg-white outline-none focus:border-brand-navy resize-y"
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-bold text-text-muted uppercase mr-1">Statü:</span>
            {NOTE_STATUSES.map((s) => (
              <button
                type="button"
                key={s}
                onClick={() => setNewStatus(s)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition cursor-pointer ${
                  newStatus === s ? NOTE_STATUS_META[s].active : "bg-white text-text-muted border-border hover:bg-surface"
                }`}
              >
                {NOTE_STATUS_META[s].emoji} {s}
              </button>
            ))}
          </div>
          <button
            type="submit"
            disabled={isPending}
            className="flex items-center gap-1.5 bg-brand-gold hover:bg-brand-gold-light text-brand-navy px-4 py-2 rounded-xl text-xs font-black transition shadow-xs cursor-pointer disabled:opacity-60"
            title="Ctrl + Enter ile de ekleyebilirsiniz"
          >
            {isPending && !busyId ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Not Ekle
          </button>
        </div>
      </form>

      {/* Filtreler */}
      <div className="px-4 py-2.5 border-b border-border flex flex-wrap items-center justify-between gap-2 bg-surface/50">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ["all", "Tümü"],
              ["open", "Açık İşler"],
              ...NOTE_STATUSES.map((s) => [s, s] as const),
            ] as [NoteStatus | "open" | "all", string][]
          ).map(([k, label]) => {
            const on = statusFilter === k;
            const meta = k !== "all" && k !== "open" ? NOTE_STATUS_META[k] : null;
            return (
              <button
                key={k}
                onClick={() => setStatusFilter(k)}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition cursor-pointer ${
                  on ? (meta ? meta.active : "bg-brand-navy text-white border-brand-navy") : "bg-white text-text-muted border-border hover:bg-surface"
                }`}
              >
                {meta && <span className={`w-1.5 h-1.5 rounded-full ${on ? "bg-white" : meta.dot}`} />}
                {label} <span className="opacity-70 tabular-nums">{counts[k] ?? 0}</span>
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search size={13} className="absolute left-2 top-1/2 -translate-y-1/2 text-text-muted" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Notlarda ara..."
              className="text-xs border border-border rounded-lg pl-7 pr-2.5 py-1.5 bg-white outline-none focus:border-brand-navy w-40"
            />
          </div>
          <button
            onClick={() => setSortDesc((v) => !v)}
            className="text-[11px] font-bold text-brand-navy bg-white border border-border rounded-lg px-2.5 py-1.5 hover:bg-surface cursor-pointer whitespace-nowrap"
            title="Tarih sırasını değiştir"
          >
            {sortDesc ? "Yeni → Eski" : "Eski → Yeni"}
          </button>
        </div>
      </div>

      {/* Liste */}
      <div className="max-h-[640px] overflow-y-auto">
        {groups.length === 0 && (
          <div className="py-12 text-center">
            <ClipboardList size={32} className="mx-auto text-neutral-300" />
            <div className="text-sm font-semibold text-text-muted mt-2">
              {scope === "day" ? "Bu gün için not yok. Yukarıdan ekleyebilirsiniz." : "Filtreye uyan not bulunamadı."}
            </div>
          </div>
        )}

        {groups.map(([date, items]) => {
          const isToday = date === today;
          return (
            <div key={date}>
              <button
                onClick={() => onSelectDate(date)}
                className={`sticky top-0 z-10 w-full text-left px-4 py-2 flex items-center justify-between border-b border-border text-xs font-black cursor-pointer ${
                  isToday ? "bg-amber-50 text-brand-navy" : "bg-white/95 backdrop-blur text-text hover:bg-surface"
                }`}
                title="Takvimde bu güne git"
              >
                <span className="flex items-center gap-1.5">
                  <CalendarDays size={13} className={isToday ? "text-brand-gold" : "text-text-muted"} />
                  {longDate(date)}
                  {isToday && <span className="text-[9px] bg-brand-navy text-brand-gold px-1.5 py-0.5 rounded font-black">BUGÜN</span>}
                </span>
                <span className="text-[10px] font-semibold text-text-muted">{items.length} not</span>
              </button>

              <div className="divide-y divide-border">
                {items.map((n) => {
                  const meta = NOTE_STATUS_META[n.status];
                  const overdue = isOpen(n.status) && n.date < today;
                  const editing = editingId === n.id;
                  const busy = busyId === n.id;
                  const canDelete = canDeleteAll || n.created_by_name === userName;
                  return (
                    <div key={n.id} className={`px-4 py-3 flex gap-3 ${n.status === "İptal Edildi" ? "opacity-60" : ""}`}>
                      <span className={`mt-1.5 w-2.5 h-2.5 rounded-full flex-shrink-0 ${meta.dot}`} />
                      <div className="flex-1 min-w-0 space-y-2">
                        {editing ? (
                          <div className="space-y-2">
                            <div className="flex gap-2">
                              <input
                                type="date"
                                value={editDate}
                                onChange={(e) => setEditDate(e.target.value)}
                                className="text-xs border border-amber-300 rounded-lg px-2 py-1.5 bg-white outline-none"
                              />
                            </div>
                            <textarea
                              value={editText}
                              onChange={(e) => setEditText(e.target.value)}
                              rows={3}
                              className="w-full text-xs border border-amber-300 rounded-lg px-2.5 py-2 bg-white outline-none resize-y"
                            />
                            <div className="flex gap-2">
                              <button
                                onClick={() => handleSaveEdit(n)}
                                disabled={busy}
                                className="flex items-center gap-1 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold px-3 py-1.5 rounded-lg cursor-pointer"
                              >
                                {busy ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Kaydet
                              </button>
                              <button
                                onClick={() => setEditingId(null)}
                                className="flex items-center gap-1 bg-white border border-border text-text-muted text-[11px] font-bold px-3 py-1.5 rounded-lg cursor-pointer"
                              >
                                <X size={12} /> Vazgeç
                              </button>
                            </div>
                          </div>
                        ) : (
                          <p
                            className={`text-sm text-text whitespace-pre-wrap break-words ${
                              n.status === "Tamamlandı" || n.status === "İptal Edildi" ? "line-through decoration-1 text-text-muted" : ""
                            }`}
                          >
                            {n.text}
                          </p>
                        )}

                        {/* Statü butonları */}
                        <div className="flex flex-wrap items-center gap-1">
                          {NOTE_STATUSES.map((s) => (
                            <button
                              key={s}
                              onClick={() => handleStatus(n, s)}
                              disabled={busy}
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold border transition cursor-pointer ${
                                n.status === s ? NOTE_STATUS_META[s].active : "bg-white text-text-muted border-border hover:bg-surface"
                              }`}
                            >
                              {NOTE_STATUS_META[s].emoji} {s}
                            </button>
                          ))}
                          {overdue && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-700 border border-rose-200 animate-pulse">
                              Gecikti
                            </span>
                          )}
                          {busy && <Loader2 size={12} className="animate-spin text-text-muted ml-1" />}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-text-muted">
                          <span className="flex items-center gap-1">
                            <Clock size={10} /> {n.created_by_name} · {timeOf(n.created_at)}
                          </span>
                          {n.updated_by_name && n.updated_at !== n.created_at && (
                            <span>Son güncelleme: {n.updated_by_name} · {timeOf(n.updated_at)}</span>
                          )}
                          {n.history.length > 1 && (
                            <button
                              onClick={() => setOpenHistory((p) => ({ ...p, [n.id]: !p[n.id] }))}
                              className="flex items-center gap-0.5 font-bold text-brand-navy hover:underline cursor-pointer"
                            >
                              {openHistory[n.id] ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                              Statü geçmişi ({n.history.length})
                            </button>
                          )}
                        </div>

                        {openHistory[n.id] && (
                          <ol className="text-[10px] text-text-muted border-l-2 border-border pl-3 space-y-0.5">
                            {n.history.map((h, i) => (
                              <li key={i}>
                                <span className={`inline-block w-1.5 h-1.5 rounded-full mr-1 ${NOTE_STATUS_META[h.status]?.dot || "bg-slate-400"}`} />
                                <b>{h.status}</b> — {h.by} · {timeOf(h.at)}
                              </li>
                            ))}
                          </ol>
                        )}
                      </div>

                      {!editing && (
                        <div className="flex flex-col gap-1 flex-shrink-0">
                          <button
                            onClick={() => startEdit(n)}
                            className="p-1.5 rounded-lg text-text-muted hover:text-brand-navy hover:bg-surface transition cursor-pointer"
                            title="Düzenle (tarih / metin)"
                          >
                            <Edit3 size={14} />
                          </button>
                          {canDelete && (
                            <button
                              onClick={() => handleDelete(n)}
                              disabled={busy}
                              className="p-1.5 rounded-lg text-text-muted hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                              title="Sil"
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
