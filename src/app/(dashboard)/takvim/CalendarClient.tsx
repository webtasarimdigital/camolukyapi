"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ArrowDownLeft,
  ArrowUpRight,
  AlertTriangle,
  CheckCircle2,
  Clock,
  ArrowRight,
  Truck,
  Navigation,
  Receipt,
  Landmark,
  FileSpreadsheet,
  Building2,
  ShieldAlert,
  Wallet,
  Filter,
} from "lucide-react";
import {
  type CalendarCategory,
  type CalendarEvent,
  CATEGORY_META,
  CATEGORY_ORDER,
} from "./events";
import { usePlaceName } from "@/components/ui/DestinationLink";
import { DailyNotes } from "./DailyNotes";
import { EventModal } from "./EventModal";
import { useRouter } from "next/navigation";
import { TASK_STATUS_META, isTaskOpen, type AssignableUser, type Task } from "@/lib/tasks/types";
import type { CalendarNote } from "./notes-types";

/** Sevk yerini gösterir: koordinatsa "Beşiktaş / İstanbul", değilse yazıldığı gibi. */
function PlaceText({ raw }: { raw: string }) {
  const { coords, place, loading } = usePlaceName(raw);
  if (!coords) return <>{raw}</>;
  if (place) return <>{place.short}</>;
  return <>{loading ? "Konum…" : "Konum"}</>;
}

function subtitleWithPlace(e: CalendarEvent) {
  if (!e.place) return e.subtitle || null;
  return (
    <>
      📍 <PlaceText raw={e.place} />
      {e.subtitle ? ` · ${e.subtitle}` : ""}
    </>
  );
}

const CATEGORY_ICON: Record<CalendarCategory, any> = {
  sevkiyat: Truck,
  tahsilat: ArrowDownLeft,
  odeme: ArrowUpRight,
  nakliye: Navigation,
  cek: Receipt,
  vergi: FileSpreadsheet,
  kredi: Landmark,
  kira: Building2,
  arac: ShieldAlert,
};

const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const WEEKDAYS_SHORT = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];
const WEEKDAYS_LONG = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];

function pad(n: number) {
  return String(n).padStart(2, "0");
}
function keyOf(y: number, m: number, d: number) {
  return `${y}-${pad(m)}-${pad(d)}`;
}
function addDays(key: string, n: number) {
  const [y, m, d] = key.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return keyOf(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}
function weekdayOf(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Pazar
}
function longDate(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}, ${WEEKDAYS_LONG[weekdayOf(key)]}`;
}
function shortDate(key: string) {
  const [, m, d] = key.split("-").map(Number);
  return `${d} ${MONTHS[m - 1].slice(0, 3)}`;
}
function money(n: number) {
  return new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 }).format(n || 0);
}
function relativeLabel(key: string, today: string) {
  if (key === today) return "Bugün";
  if (key === addDays(today, 1)) return "Yarın";
  if (key === addDays(today, -1)) return "Dün";
  return null;
}

interface Props {
  events: CalendarEvent[];
  today: string;
  categories: CalendarCategory[];
  initialNotes?: CalendarNote[];
  userName?: string;
  canDeleteAllNotes?: boolean;
  initialTasks?: Task[];
  users?: AssignableUser[];
  canManageTasks?: boolean;
  currentUserId?: string;
  initialDate?: string;
  limitedView?: boolean; // yönetici değil: yalnızca atanan işler
}

export function CalendarClient({
  events,
  today,
  categories,
  initialNotes = [],
  userName = "",
  canDeleteAllNotes = false,
  initialTasks = [],
  users = [],
  canManageTasks = false,
  currentUserId = "",
  initialDate,
  limitedView = false,
}: Props) {
  const router = useRouter();
  const [notes, setNotes] = useState<CalendarNote[]>(initialNotes);
  const [tasks, setTasks] = useState<Task[]>(initialTasks);
  useEffect(() => setTasks(initialTasks), [initialTasks]);
  const [openEventId, setOpenEventId] = useState<string | null>(null);
  const tasksByEvent = useMemo(() => {
    const m = new Map<string, Task[]>();
    for (const t of tasks) {
      const k = t.ref?.eventId;
      if (!k) continue;
      const arr = m.get(k) || [];
      arr.push(t);
      m.set(k, arr);
    }
    return m;
  }, [tasks]);
  const openEvent = openEventId ? events.find((e) => e.id === openEventId) || null : null;
  const notesByDay = useMemo(() => {
    const m = new Map<string, { open: number; total: number }>();
    for (const n of notes) {
      const v = m.get(n.date) || { open: 0, total: 0 };
      v.total++;
      if (n.status === "Bekliyor" || n.status === "İşleme Alındı") v.open++;
      m.set(n.date, v);
    }
    return m;
  }, [notes]);
  const [ty, tm] = today.split("-").map(Number);
  const startDay = initialDate && /^\d{4}-\d{2}-\d{2}$/.test(initialDate) ? initialDate : today;
  const [view, setView] = useState<{ y: number; m: number }>(() => {
    const [sy, sm] = startDay.split("-").map(Number);
    return { y: sy || ty, m: sm || tm };
  });
  const [selected, setSelected] = useState<string>(startDay);
  const [active, setActive] = useState<Set<CalendarCategory>>(new Set(categories));
  const [showDone, setShowDone] = useState(true);

  const orderedCats = CATEGORY_ORDER.filter((c) => categories.includes(c));

  // Filtrelenmiş olaylar ve gün → olay haritası
  const filtered = useMemo(() => events.filter((e) => active.has(e.category)), [events, active]);
  const byDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const e of filtered) {
      const arr = map.get(e.date);
      if (arr) arr.push(e);
      else map.set(e.date, [e]);
    }
    return map;
  }, [filtered]);

  // Ay ızgarası (Pazartesi başlangıçlı, 6 hafta)
  const grid = useMemo(() => {
    const first = keyOf(view.y, view.m, 1);
    const offset = (weekdayOf(first) + 6) % 7;
    const start = addDays(first, -offset);
    return Array.from({ length: 42 }, (_, i) => addDays(start, i));
  }, [view]);
  const monthPrefix = `${view.y}-${pad(view.m)}`;

  // Ay özeti
  const monthEvents = useMemo(() => filtered.filter((e) => e.date.startsWith(monthPrefix)), [filtered, monthPrefix]);
  const monthCounts = useMemo(() => {
    const c: Partial<Record<CalendarCategory, number>> = {};
    for (const e of events) if (e.date.startsWith(monthPrefix)) c[e.category] = (c[e.category] || 0) + 1;
    return c;
  }, [events, monthPrefix]);
  const monthIn = monthEvents.filter((e) => e.direction === "in" && e.status !== "done").reduce((s, e) => s + (e.amount || 0), 0);
  const monthOut = monthEvents.filter((e) => e.direction === "out" && e.status !== "done").reduce((s, e) => s + (e.amount || 0), 0);
  const overdue = useMemo(
    () => filtered.filter((e) => e.status === "overdue").sort((a, b) => (a.date < b.date ? 1 : -1)),
    [filtered]
  );
  const todayOpen = (byDay.get(today) || []).filter((e) => e.status !== "done").length;

  const upcoming = useMemo(() => {
    const end = addDays(today, 7);
    return filtered
      .filter((e) => e.date > today && e.date <= end && e.status !== "done")
      .sort((a, b) => (a.date === b.date ? (a.time || "").localeCompare(b.time || "") : a.date < b.date ? -1 : 1));
  }, [filtered, today]);

  // Seçili gün
  const dayEvents = useMemo(() => {
    const list = (byDay.get(selected) || []).filter((e) => showDone || e.status !== "done");
    return list.sort((a, b) => {
      const ca = CATEGORY_ORDER.indexOf(a.category);
      const cb = CATEGORY_ORDER.indexOf(b.category);
      if (ca !== cb) return ca - cb;
      return (a.time || "99").localeCompare(b.time || "99");
    });
  }, [byDay, selected, showDone]);
  const allDay = byDay.get(selected) || [];
  const dayGroups = useMemo(() => {
    const g = new Map<CalendarCategory, CalendarEvent[]>();
    for (const e of dayEvents) {
      const arr = g.get(e.category);
      if (arr) arr.push(e);
      else g.set(e.category, [e]);
    }
    return g;
  }, [dayEvents]);
  const dayIn = allDay.filter((e) => e.direction === "in" && e.status !== "done").reduce((s, e) => s + (e.amount || 0), 0);
  const dayOut = allDay.filter((e) => e.direction === "out" && e.status !== "done").reduce((s, e) => s + (e.amount || 0), 0);

  function shiftMonth(delta: number) {
    const d = new Date(Date.UTC(view.y, view.m - 1 + delta, 1));
    setView({ y: d.getUTCFullYear(), m: d.getUTCMonth() + 1 });
  }
  function goToDay(key: string) {
    const [y, m] = key.split("-").map(Number);
    setView({ y, m });
    setSelected(key);
  }
  function toggleCat(c: CalendarCategory) {
    setActive((prev) => {
      const next = new Set(prev);
      if (next.has(c)) next.delete(c);
      else next.add(c);
      return next;
    });
  }
  function soloCat(c: CalendarCategory) {
    setActive((prev) => (prev.size === 1 && prev.has(c) ? new Set(categories) : new Set([c])));
  }

  function summarize(list: CalendarEvent[]) {
    const counts = new Map<CalendarCategory, number>();
    for (const e of list) counts.set(e.category, (counts.get(e.category) || 0) + 1);
    return CATEGORY_ORDER.filter((c) => counts.has(c)).map((c) => ({ cat: c, n: counts.get(c)! }));
  }

  return (
    <div className="space-y-5">
      {/* ── Üst Bar ── */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-text flex items-center gap-2">
            <CalendarDays className="text-brand-navy" size={24} />
            {limitedView ? "Görev Takvimim" : "İş Takvimi"}
          </h1>
          <p className="text-xs text-text-muted mt-0.5">
            {limitedView
              ? "Size atanan görevler — gün gün. Tamamladığınız işler her yerde otomatik güncellenir."
              : "Sevkiyat, ödeme, vade, nakliyeci, çek, kredi, vergi, kira ve araç son günleri — gün gün tek ekranda"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => goToDay(today)}
            className="px-3.5 py-2 rounded-xl text-xs font-bold bg-brand-gold hover:bg-brand-gold-light text-brand-navy shadow-xs transition cursor-pointer"
          >
            Bugün
          </button>
          <div className="flex items-center bg-white border border-border rounded-xl shadow-xs">
            <button onClick={() => shiftMonth(-1)} className="p-2 hover:bg-surface rounded-l-xl cursor-pointer" aria-label="Önceki ay">
              <ChevronLeft size={16} />
            </button>
            <span className="px-3 text-sm font-bold text-brand-navy min-w-[130px] text-center">
              {MONTHS[view.m - 1]} {view.y}
            </span>
            <button onClick={() => shiftMonth(1)} className="p-2 hover:bg-surface rounded-r-xl cursor-pointer" aria-label="Sonraki ay">
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </div>

      {limitedView && events.length === 0 && (
        <div className="bg-white border border-border rounded-2xl p-6 text-center">
          <CalendarDays size={32} className="mx-auto text-neutral-300" />
          <div className="text-sm font-bold text-text mt-2">Size henüz atanmış bir görev yok</div>
          <div className="text-xs text-text-muted mt-1">Yönetici size bir iş atadığında burada ve “Görevlerim” sayfasında görünecek.</div>
        </div>
      )}

      {/* ── Özet Kartları ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          onClick={() => goToDay(today)}
          className="text-left bg-brand-navy text-white rounded-2xl p-4 shadow-sm hover:shadow-md transition cursor-pointer"
        >
          <div className="text-[11px] uppercase tracking-wider text-brand-gold font-bold flex items-center gap-1.5">
            <Clock size={13} /> Bugün
          </div>
          <div className="text-2xl font-black mt-1">{todayOpen} iş</div>
          <div className="text-[11px] text-slate-300 mt-0.5 truncate">
            {summarize((byDay.get(today) || []).filter((e) => e.status !== "done"))
              .map((s) => `${s.n} ${CATEGORY_META[s.cat].plural}`)
              .join(" · ") || "Bekleyen iş yok"}
          </div>
        </button>
        <div className="bg-white border border-border rounded-2xl p-4 shadow-xs">
          <div className="text-[11px] uppercase tracking-wider text-emerald-700 font-bold flex items-center gap-1.5">
            <ArrowDownLeft size={13} /> {MONTHS[view.m - 1]} Girecek
          </div>
          <div className="text-xl font-black text-emerald-700 mt-1 tabular-nums">{money(monthIn)}</div>
          <div className="text-[11px] text-text-muted mt-0.5">Bekleyen tahsilat / çek / kira</div>
        </div>
        <div className="bg-white border border-border rounded-2xl p-4 shadow-xs">
          <div className="text-[11px] uppercase tracking-wider text-rose-700 font-bold flex items-center gap-1.5">
            <ArrowUpRight size={13} /> {MONTHS[view.m - 1]} Çıkacak
          </div>
          <div className="text-xl font-black text-rose-700 mt-1 tabular-nums">{money(monthOut)}</div>
          <div className="text-[11px] text-text-muted mt-0.5">Ödeme / nakliye / kredi / vergi</div>
        </div>
        <div className={`rounded-2xl p-4 border shadow-xs ${overdue.length ? "bg-rose-50 border-rose-200" : "bg-white border-border"}`}>
          <div className="text-[11px] uppercase tracking-wider text-rose-700 font-bold flex items-center gap-1.5">
            <AlertTriangle size={13} /> Geciken
          </div>
          <div className={`text-2xl font-black mt-1 ${overdue.length ? "text-rose-700" : "text-text"}`}>{overdue.length} iş</div>
          <div className="text-[11px] text-text-muted mt-0.5">Tarihi geçmiş, tamamlanmamış</div>
        </div>
      </div>

      {/* ── Kategori Filtreleri ── */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-bold text-text-muted flex items-center gap-1 mr-1">
          <Filter size={12} /> Göster:
        </span>
        {orderedCats.map((c) => {
          const meta = CATEGORY_META[c];
          const on = active.has(c);
          return (
            <button
              key={c}
              onClick={() => toggleCat(c)}
              onDoubleClick={() => soloCat(c)}
              title="Tıkla: aç/kapat · Çift tıkla: sadece bunu göster"
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-semibold transition cursor-pointer ${
                on ? meta.chip : "bg-white text-neutral-400 border-border line-through"
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${on ? meta.dot : "bg-neutral-300"}`} />
              {meta.label}
              <span className={`${on ? "opacity-70" : ""} tabular-nums`}>{monthCounts[c] || 0}</span>
            </button>
          );
        })}
        {active.size !== categories.length && (
          <button onClick={() => setActive(new Set(categories))} className="text-[11px] font-bold text-brand-navy underline ml-1 cursor-pointer">
            Tümünü göster
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_400px] gap-5 items-start">
        {/* ── Ay Takvimi ── */}
        <div className="bg-white border border-border rounded-2xl shadow-xs overflow-hidden">
          <div className="grid grid-cols-7 bg-brand-navy text-white">
            {WEEKDAYS_SHORT.map((w, i) => (
              <div key={w} className={`py-2 text-center text-[11px] font-bold tracking-wide ${i >= 5 ? "text-brand-gold" : "text-slate-200"}`}>
                {w}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {grid.map((key, idx) => {
              const inMonth = key.startsWith(monthPrefix);
              const list = byDay.get(key) || [];
              const open = list.filter((e) => e.status !== "done");
              const hasOverdue = list.some((e) => e.status === "overdue");
              const isToday = key === today;
              const isSel = key === selected;
              const isWeekend = idx % 7 >= 5;
              const sum = summarize(list);
              const allDone = list.length > 0 && open.length === 0;
              return (
                <button
                  key={key}
                  onClick={() => setSelected(key)}
                  className={`relative text-left min-h-[74px] sm:min-h-[112px] p-1.5 sm:p-2 border-b border-r border-border transition cursor-pointer flex flex-col gap-1 ${
                    idx % 7 === 6 ? "border-r-0" : ""
                  } ${!inMonth ? "bg-neutral-50/70" : isWeekend ? "bg-surface/50" : "bg-white"} ${
                    isSel ? "ring-2 ring-inset ring-brand-gold z-10 bg-amber-50/40" : "hover:bg-amber-50/30"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`text-xs font-bold w-6 h-6 flex items-center justify-center rounded-full ${
                        isToday ? "bg-brand-navy text-brand-gold" : inMonth ? "text-text" : "text-neutral-400"
                      }`}
                    >
                      {Number(key.slice(8))}
                    </span>
                    {hasOverdue ? (
                      <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" title="Geciken iş var" />
                    ) : allDone ? (
                      <CheckCircle2 size={13} className="text-emerald-500" />
                    ) : open.length > 0 ? (
                      <span className="hidden sm:inline text-[10px] font-bold text-text-muted">{open.length}</span>
                    ) : null}
                  </div>

                  {/* Masaüstü: kategori özet satırları */}
                  <div className={`hidden sm:flex flex-col gap-0.5 ${!inMonth ? "opacity-50" : ""}`}>
                    {sum.slice(0, 4).map(({ cat, n }) => {
                      const meta = CATEGORY_META[cat];
                      const catDone = list.filter((e) => e.category === cat).every((e) => e.status === "done");
                      return (
                        <span
                          key={cat}
                          className={`flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold truncate ${meta.soft} ${
                            catDone ? "opacity-50 line-through" : ""
                          }`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${meta.dot}`} />
                          <span className="truncate">
                            {n} {meta.plural}
                          </span>
                        </span>
                      );
                    })}
                    {sum.length > 4 && <span className="text-[10px] text-text-muted font-semibold pl-1">+{sum.length - 4} tür daha</span>}
                    {(() => {
                      const n = list.reduce((s, ev) => s + (tasksByEvent.get(ev.id) || []).filter((t) => isTaskOpen(t.status)).length, 0);
                      return n > 0 ? (
                        <span className="flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold truncate bg-blue-50 text-blue-700 border border-blue-200">
                          👤 {n} Görev
                        </span>
                      ) : null;
                    })()}
                    {notesByDay.get(key) && (
                      <span
                        className={`flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold truncate border border-dashed ${
                          notesByDay.get(key)!.open > 0 ? "border-brand-gold text-amber-800 bg-amber-50" : "border-border text-text-muted opacity-60"
                        }`}
                      >
                        📝 {notesByDay.get(key)!.total} Not
                      </span>
                    )}
                  </div>

                  {/* Mobil: renkli noktalar */}
                  <div className="flex sm:hidden flex-wrap gap-0.5 mt-auto">
                    {sum.map(({ cat }) => (
                      <span key={cat} className={`w-1.5 h-1.5 rounded-full ${CATEGORY_META[cat].dot}`} />
                    ))}
                    {notesByDay.get(key) && <span className="w-1.5 h-1.5 rounded-sm bg-brand-gold" />}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* ── Sağ Panel: Seçili Gün ── */}
        <div className="space-y-4 xl:sticky xl:top-4">
          <div className="bg-white border border-border rounded-2xl shadow-xs overflow-hidden">
            <div className="bg-gradient-to-br from-brand-navy to-brand-navy-2 text-white p-4">
              <div className="flex items-center justify-between gap-2">
                <button onClick={() => goToDay(addDays(selected, -1))} className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer" aria-label="Önceki gün">
                  <ChevronLeft size={16} />
                </button>
                <div className="text-center flex-1">
                  {relativeLabel(selected, today) && (
                    <div className="text-[10px] uppercase tracking-widest text-brand-gold font-black">{relativeLabel(selected, today)}</div>
                  )}
                  <div className="text-base font-bold">{longDate(selected)}</div>
                </div>
                <button onClick={() => goToDay(addDays(selected, 1))} className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer" aria-label="Sonraki gün">
                  <ChevronRight size={16} />
                </button>
              </div>
              <div className="flex flex-wrap justify-center gap-1.5 mt-3">
                {summarize(allDay).map(({ cat, n }) => (
                  <span key={cat} className="flex items-center gap-1 bg-white/10 px-2 py-0.5 rounded-full text-[11px] font-semibold">
                    <span className={`w-1.5 h-1.5 rounded-full ${CATEGORY_META[cat].dot}`} />
                    {n} {CATEGORY_META[cat].plural}
                  </span>
                ))}
                {notesByDay.get(selected) && (
                  <button
                    onClick={() => document.getElementById("gunluk-notlar")?.scrollIntoView({ behavior: "smooth", block: "start" })}
                    className="flex items-center gap-1 bg-brand-gold/20 text-brand-gold px-2 py-0.5 rounded-full text-[11px] font-bold cursor-pointer hover:bg-brand-gold/30"
                  >
                    📝 {notesByDay.get(selected)!.total} Not
                  </button>
                )}
                {allDay.length === 0 && !notesByDay.get(selected) && <span className="text-[11px] text-slate-300">Bu gün için kayıt yok</span>}
              </div>
              {(dayIn > 0 || dayOut > 0) && (
                <div className="grid grid-cols-2 gap-2 mt-3">
                  <div className="bg-emerald-500/15 rounded-lg px-2.5 py-1.5">
                    <div className="text-[10px] text-emerald-300 font-bold">Girecek</div>
                    <div className="text-sm font-black text-emerald-200 tabular-nums">{money(dayIn)}</div>
                  </div>
                  <div className="bg-rose-500/15 rounded-lg px-2.5 py-1.5">
                    <div className="text-[10px] text-rose-300 font-bold">Çıkacak</div>
                    <div className="text-sm font-black text-rose-200 tabular-nums">{money(dayOut)}</div>
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between px-4 py-2 border-b border-border bg-surface/60">
              <span className="text-[11px] font-bold text-text-muted">
                {allDay.filter((e) => e.status === "done").length}/{allDay.length} tamamlandı
              </span>
              <label className="flex items-center gap-1.5 text-[11px] font-semibold text-text-muted cursor-pointer">
                <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} className="accent-brand-navy" />
                Tamamlananları göster
              </label>
            </div>

            <div className="max-h-[560px] overflow-y-auto p-3 space-y-4">
              {dayEvents.length === 0 && (
                <div className="py-10 text-center">
                  <CalendarDays size={32} className="mx-auto text-neutral-300" />
                  <div className="text-sm font-semibold text-text-muted mt-2">
                    {allDay.length > 0 ? "Bu günün tüm işleri tamamlandı 🎉" : "Bu gün boş"}
                  </div>
                </div>
              )}
              {CATEGORY_ORDER.filter((c) => dayGroups.has(c)).map((cat) => {
                const meta = CATEGORY_META[cat];
                const Icon = CATEGORY_ICON[cat];
                const items = dayGroups.get(cat)!;
                return (
                  <div key={cat}>
                    <div className="flex items-center justify-between mb-1.5">
                      <div className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wide text-text">
                        <span className={`w-5 h-5 rounded-md flex items-center justify-center ${meta.soft}`}>
                          <Icon size={12} />
                        </span>
                        {meta.label} <span className="text-text-muted">({items.length})</span>
                      </div>
                      <Link href={meta.href} className="text-[10px] font-bold text-brand-navy hover:underline flex items-center gap-0.5">
                        Modüle git <ArrowRight size={11} />
                      </Link>
                    </div>
                    <div className="space-y-1.5">
                      {items.map((e) => (
                        <EventCard key={e.id} e={e} tasks={tasksByEvent.get(e.id) || []} onOpen={() => setOpenEventId(e.id)} />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Geciken İşler */}
          {overdue.length > 0 && (
            <div className="bg-white border border-rose-200 rounded-2xl shadow-xs overflow-hidden">
              <div className="px-4 py-2.5 bg-rose-50 border-b border-rose-200 flex items-center gap-1.5 text-xs font-black text-rose-800">
                <AlertTriangle size={14} /> Geciken İşler ({overdue.length})
              </div>
              <div className="max-h-[260px] overflow-y-auto divide-y divide-border">
                {overdue.slice(0, 50).map((e) => (
                  <MiniRow key={e.id} e={e} onClick={() => { goToDay(e.date); setOpenEventId(e.id); }} dateLabel={shortDate(e.date)} danger />
                ))}
              </div>
            </div>
          )}

          {/* Yaklaşan 7 Gün */}
          <div className="bg-white border border-border rounded-2xl shadow-xs overflow-hidden">
            <div className="px-4 py-2.5 bg-surface border-b border-border flex items-center gap-1.5 text-xs font-black text-brand-navy">
              <Wallet size={14} /> Yaklaşan 7 Gün ({upcoming.length})
            </div>
            <div className="max-h-[260px] overflow-y-auto divide-y divide-border">
              {upcoming.length === 0 && <div className="p-4 text-xs text-text-muted text-center">Önümüzdeki 7 günde bekleyen iş yok</div>}
              {upcoming.map((e) => (
                <MiniRow key={e.id} e={e} onClick={() => { goToDay(e.date); setOpenEventId(e.id); }} dateLabel={relativeLabel(e.date, today) || shortDate(e.date)} />
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* ── Olay Detayı / Görev Ata Popup ── */}
      {openEvent && (
        <EventModal
          event={openEvent}
          tasks={tasksByEvent.get(openEvent.id) || []}
          users={users}
          canManage={canManageTasks}
          currentUserId={currentUserId}
          onClose={() => setOpenEventId(null)}
          onTasksChanged={(updater) => setTasks((prev) => updater(prev))}
          onSourceCompleted={() => router.refresh()}
        />
      )}

      {/* ── Günlük Notlar ── */}
      <div id="gunluk-notlar" className="scroll-mt-4">
        <DailyNotes
          notes={notes}
          setNotes={setNotes}
          selected={selected}
          today={today}
          viewMonth={monthPrefix}
          onSelectDate={goToDay}
          userName={userName}
          canDeleteAll={canDeleteAllNotes}
        />
      </div>
    </div>
  );
}

function StatusBadge({ e }: { e: CalendarEvent }) {
  const cls =
    e.status === "done"
      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
      : e.status === "overdue"
      ? "bg-rose-50 text-rose-700 border-rose-200"
      : "bg-amber-50 text-amber-800 border-amber-200";
  return <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border whitespace-nowrap ${cls}`}>{e.statusLabel}</span>;
}

function EventCard({ e, tasks, onOpen }: { e: CalendarEvent; tasks: Task[]; onOpen: () => void }) {
  const meta = CATEGORY_META[e.category];
  const shown = [...tasks].sort((a, b) => (a.created_at < b.created_at ? 1 : -1)).slice(0, 2);
  return (
    <button
      type="button"
      onClick={onOpen}
      title="Detay, görev ata, tamamla"
      className={`group block w-full text-left rounded-xl border border-border bg-white hover:shadow-sm hover:border-brand-gold/60 transition p-2.5 border-l-4 cursor-pointer ${meta.bar} ${
        e.status === "done" ? "opacity-60" : ""
      }`}
    >
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0 text-text">
          <div className="flex items-center gap-1.5">
            {e.time && <span className="text-[10px] font-black text-brand-navy bg-surface px-1.5 py-0.5 rounded">{e.time}</span>}
            <span className={`text-xs font-bold truncate ${e.status === "done" ? "line-through" : ""}`}>{e.title}</span>
          </div>
          {(e.subtitle || e.place) && <div className="text-[11px] text-text-muted truncate mt-0.5">{subtitleWithPlace(e)}</div>}
          {e.detail && <div className="text-[10px] text-text-muted/80 truncate mt-0.5">{e.detail}</div>}
        </div>
        <div className="flex flex-col items-end gap-1 flex-shrink-0">
          {e.amount != null && e.amount > 0 && (
            <span className={`text-xs font-black tabular-nums ${e.direction === "in" ? "text-emerald-700" : e.direction === "out" ? "text-rose-700" : "text-text"}`}>
              {e.direction === "in" ? "+" : e.direction === "out" ? "−" : ""}
              {money(e.amount)}
            </span>
          )}
          <StatusBadge e={e} />
        </div>
      </div>
      {shown.length > 0 && (
        <div className="flex flex-wrap gap-1 mt-1.5">
          {shown.map((t) => (
            <span key={t.id} className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${TASK_STATUS_META[t.status].badge}`}>
              👤 {t.assignee_name} · {t.status}
            </span>
          ))}
          {tasks.length > 2 && <span className="text-[10px] text-text-muted font-semibold">+{tasks.length - 2}</span>}
        </div>
      )}
    </button>
  );
}

function MiniRow({ e, onClick, dateLabel, danger }: { e: CalendarEvent; onClick: () => void; dateLabel: string; danger?: boolean }) {
  const meta = CATEGORY_META[e.category];
  return (
    <button onClick={onClick} className="w-full text-left px-4 py-2 hover:bg-surface/70 transition flex items-center gap-2.5 cursor-pointer">
      <span className={`text-[10px] font-black w-12 flex-shrink-0 ${danger ? "text-rose-700" : "text-brand-navy"}`}>{dateLabel}</span>
      <span className={`w-2 h-2 rounded-full flex-shrink-0 ${meta.dot}`} />
      <span className="flex-1 min-w-0">
        <span className="block text-xs font-semibold text-text truncate">{e.title}</span>
        <span className="block text-[10px] text-text-muted truncate">
          {meta.label}
          {e.subtitle || e.place ? " · " : ""}
          {subtitleWithPlace(e)}
        </span>
      </span>
      {e.amount != null && e.amount > 0 && (
        <span className={`text-[11px] font-bold tabular-nums ${e.direction === "in" ? "text-emerald-700" : "text-rose-700"}`}>{money(e.amount)}</span>
      )}
    </button>
  );
}
