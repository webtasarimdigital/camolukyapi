"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { X, ArrowRight, UserPlus, Loader2, CheckCircle2, CalendarDays, Trash2 } from "lucide-react";
import { CATEGORY_META, type CalendarEvent } from "./events";
import {
  ROLE_LABELS,
  TASK_STATUS_META,
  completeLabel,
  defaultInstruction,
  isTaskOpen,
  type AssignableUser,
  type Task,
  type TaskStatus,
} from "@/lib/tasks/types";
import { createTask, updateTaskStatus, deleteTask, completeSourceFromCalendar } from "@/lib/tasks/actions";
import { usePlaceName } from "@/components/ui/DestinationLink";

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

function PlaceLine({ raw }: { raw: string }) {
  const { coords, place } = usePlaceName(raw);
  return <>{coords ? place?.long || "Konum" : raw}</>;
}

interface Props {
  event: CalendarEvent;
  tasks: Task[];
  users: AssignableUser[];
  canManage: boolean;
  currentUserId: string;
  onClose: () => void;
  onTasksChanged: (updater: (prev: Task[]) => Task[]) => void;
  onSourceCompleted: () => void;
}

export function EventModal({ event, tasks, users, canManage, currentUserId, onClose, onTasksChanged, onSourceCompleted }: Props) {
  const meta = CATEGORY_META[event.category];
  const isDone = event.status === "done";
  const amountText = event.amount ? money(event.amount) : undefined;

  const [assigneeId, setAssigneeId] = useState("");
  const [instruction, setInstruction] = useState(defaultInstruction(event.ref, event.title, amountText));
  const [dueDate, setDueDate] = useState(event.date);
  const [newDate, setNewDate] = useState(""); // araç yenileme
  const [note, setNote] = useState("");
  const [isPending, startTransition] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const usersByRole = useMemo(() => {
    const g = new Map<string, AssignableUser[]>();
    for (const u of users) {
      const arr = g.get(u.role) || [];
      arr.push(u);
      g.set(u.role, arr);
    }
    return [...g.entries()];
  }, [users]);

  const sortedTasks = [...tasks].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  const isArac = event.ref.kind === "arac";

  function handleAssign() {
    if (!assigneeId) return toast.error("Görev atanacak kişiyi seçin.");
    startTransition(async () => {
      const res = await createTask({
        ref: event.ref,
        title: event.title,
        subtitle: event.subtitle || event.place || "",
        amount: event.amount ?? null,
        direction: event.direction ?? null,
        event_date: event.date,
        due_date: dueDate,
        href: event.href,
        instruction,
        assignee_id: assigneeId,
      });
      if (res.success && res.task) {
        onTasksChanged((prev) => [res.task!, ...prev]);
        toast.success(`Görev ${res.task.assignee_name} kişisine atandı.`);
        setAssigneeId("");
      } else toast.error(res.error || "Görev atanamadı.");
    });
  }

  function handleTaskStatus(t: Task, status: TaskStatus) {
    if (status === "Tamamlandı" && t.ref.kind === "arac" && !newDate) {
      toast.error("Önce yeni bitiş tarihini girin.");
      return;
    }
    setBusyId(t.id);
    startTransition(async () => {
      const res = await updateTaskStatus(t.id, status, { note: note.trim() || undefined, newDate: newDate || undefined });
      setBusyId(null);
      if (res.success && res.task) {
        onTasksChanged((prev) => prev.map((x) => (x.id === t.id ? res.task! : x)));
        toast.success(status === "Tamamlandı" ? `${completeLabel(t.ref)} — kayıt güncellendi.` : `Görev: ${status}`);
        if (status === "Tamamlandı") onSourceCompleted();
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
        onTasksChanged((prev) => prev.filter((x) => x.id !== t.id));
        toast.success("Görev silindi.");
      } else toast.error(res.error || "Silinemedi.");
    });
  }

  function handleQuickComplete() {
    if (isArac && !newDate) return toast.error("Yeni bitiş tarihini girin.");
    if (!confirm(`"${event.title}" için "${completeLabel(event.ref)}" olarak işaretlensin mi? İlgili kayıt da güncellenecek.`)) return;
    startTransition(async () => {
      const res = await completeSourceFromCalendar(event.ref, { newDate: newDate || undefined, note: note.trim() || undefined });
      if (res.success) {
        const now = new Date().toISOString();
        onTasksChanged((prev) =>
          prev.map((x) =>
            x.ref.eventId === event.id && isTaskOpen(x.status)
              ? { ...x, status: "Tamamlandı" as TaskStatus, source_done: true, updated_at: now }
              : x
          )
        );
        toast.success(`${completeLabel(event.ref)}${res.closedTasks ? ` · ${res.closedTasks} görev kapandı` : ""}`);
        onSourceCompleted();
        onClose();
      } else toast.error(res.error || "İşlem yapılamadı.");
    });
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150" onClick={onClose}>
      <div
        className="bg-white w-full max-w-lg max-h-[90vh] rounded-2xl shadow-2xl overflow-hidden flex flex-col animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Başlık */}
        <div className="bg-gradient-to-br from-brand-navy to-brand-navy-2 text-white px-5 py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider bg-white/10 px-2 py-0.5 rounded-full">
                <span className={`w-2 h-2 rounded-full ${meta.dot}`} /> {meta.label}
              </span>
              <h3 className="text-base font-black mt-1.5 break-words">{event.title}</h3>
              {(event.place || event.subtitle) && (
                <p className="text-[11px] text-slate-300 mt-0.5 break-words">
                  {event.place && (
                    <>
                      📍 <PlaceLine raw={event.place} />
                      {event.subtitle ? " · " : ""}
                    </>
                  )}
                  {event.subtitle}
                </p>
              )}
            </div>
            <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer flex-shrink-0" aria-label="Kapat">
              <X size={18} />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2 mt-3 text-[11px]">
            <div className="bg-white/10 rounded-lg px-2.5 py-1.5">
              <div className="text-slate-300 font-semibold">Tarih</div>
              <div className="font-black flex items-center gap-1">
                <CalendarDays size={11} /> {trDate(event.date)} {event.time ? event.time : ""}
              </div>
            </div>
            <div className="bg-white/10 rounded-lg px-2.5 py-1.5">
              <div className="text-slate-300 font-semibold">Tutar</div>
              <div className={`font-black ${event.direction === "in" ? "text-emerald-300" : event.direction === "out" ? "text-rose-300" : ""}`}>
                {event.amount ? money(event.amount) : "-"}
              </div>
            </div>
            <div className="bg-white/10 rounded-lg px-2.5 py-1.5">
              <div className="text-slate-300 font-semibold">Durum</div>
              <div className={`font-black ${isDone ? "text-emerald-300" : event.status === "overdue" ? "text-rose-300" : "text-amber-200"}`}>
                {event.statusLabel}
              </div>
            </div>
          </div>
          {event.detail && <p className="text-[11px] text-slate-300 mt-2 break-words">{event.detail}</p>}
        </div>

        <div className="overflow-y-auto p-5 space-y-5">
          {/* Görevler */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-xs font-black uppercase text-text">Görevler ({tasks.length})</h4>
              <Link href={event.href} className="text-[11px] font-bold text-brand-navy hover:underline flex items-center gap-0.5">
                {meta.label} sayfasına git <ArrowRight size={12} />
              </Link>
            </div>
            {sortedTasks.length === 0 ? (
              <div className="text-[11px] text-text-muted italic bg-surface/60 rounded-lg px-3 py-2">Bu iş için henüz görev atanmadı.</div>
            ) : (
              <div className="space-y-2">
                {sortedTasks.map((t) => {
                  const sm = TASK_STATUS_META[t.status];
                  const mine = t.assignee_id === currentUserId;
                  const canAct = (mine || canManage) && isTaskOpen(t.status);
                  const busy = busyId === t.id;
                  return (
                    <div key={t.id} className="border border-border rounded-xl p-3 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-black text-text flex items-center gap-1.5">
                            👤 {t.assignee_name}
                            {mine && <span className="text-[9px] bg-brand-gold/20 text-amber-800 px-1.5 py-0.5 rounded font-black">SEN</span>}
                          </div>
                          <div className="text-[11px] text-text mt-0.5 whitespace-pre-wrap break-words">{t.instruction}</div>
                          <div className="text-[10px] text-text-muted mt-1">
                            Atayan: {t.assigned_by_name} · {timeOf(t.created_at)} · Son tarih: {trDate(t.due_date)}
                          </div>
                          {t.completion_note && <div className="text-[10px] text-emerald-700 mt-0.5">Not: {t.completion_note}</div>}
                        </div>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border whitespace-nowrap ${sm.badge}`}>
                          {sm.emoji} {t.status}
                        </span>
                      </div>
                      {(canAct || canManage) && (
                        <div className="flex flex-wrap gap-1.5">
                          {canAct && t.status === "Atandı" && (
                            <button
                              onClick={() => handleTaskStatus(t, "İşleme Alındı")}
                              disabled={busy}
                              className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100 cursor-pointer"
                            >
                              🔄 İşleme Al
                            </button>
                          )}
                          {canAct && (
                            <button
                              onClick={() => handleTaskStatus(t, "Tamamlandı")}
                              disabled={busy}
                              className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                            >
                              ✅ {completeLabel(t.ref)}
                            </button>
                          )}
                          {canManage && isTaskOpen(t.status) && (
                            <button
                              onClick={() => handleTaskStatus(t, "İptal Edildi")}
                              disabled={busy}
                              className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-white text-rose-700 border border-rose-200 hover:bg-rose-50 cursor-pointer"
                            >
                              ✖️ İptal
                            </button>
                          )}
                          {canManage && (
                            <button
                              onClick={() => handleDelete(t)}
                              disabled={busy}
                              className="p-1 rounded-lg text-text-muted hover:text-rose-600 hover:bg-rose-50 cursor-pointer ml-auto"
                              title="Görevi sil"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                          {busy && <Loader2 size={13} className="animate-spin text-text-muted" />}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Araç yenileme tarihi / tamamlama notu */}
          {!isDone && (canManage || tasks.some((t) => t.assignee_id === currentUserId && isTaskOpen(t.status))) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {isArac && (
                <div>
                  <label className="block text-[10px] font-bold text-text-muted mb-1 uppercase">Yeni Bitiş Tarihi *</label>
                  <input
                    type="date"
                    value={newDate}
                    onChange={(e) => setNewDate(e.target.value)}
                    className="w-full text-xs border border-border rounded-lg px-2.5 py-2 bg-white outline-none focus:border-brand-navy"
                  />
                </div>
              )}
              <div className={isArac ? "" : "sm:col-span-2"}>
                <label className="block text-[10px] font-bold text-text-muted mb-1 uppercase">Tamamlama Notu (opsiyonel)</label>
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Örn: Havale ile alındı, dekont muhasebede"
                  className="w-full text-xs border border-border rounded-lg px-2.5 py-2 bg-white outline-none focus:border-brand-navy"
                />
              </div>
            </div>
          )}

          {/* Görev Ata */}
          {canManage && !isDone && (
            <div className="bg-amber-50/50 border border-amber-200 rounded-xl p-3.5 space-y-2.5">
              <h4 className="text-xs font-black uppercase text-amber-900 flex items-center gap-1.5">
                <UserPlus size={14} /> Kullanıcıya Görev Ata
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_140px] gap-2">
                <select
                  value={assigneeId}
                  onChange={(e) => setAssigneeId(e.target.value)}
                  className="w-full text-xs border border-border rounded-lg px-2.5 py-2 bg-white outline-none focus:border-amber-500 font-semibold"
                >
                  <option value="">— Çalışan seçin —</option>
                  {usersByRole.map(([role, list]) => (
                    <optgroup key={role} label={ROLE_LABELS[role] || role}>
                      {list.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.full_name}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  title="Son tarih"
                  className="w-full text-xs border border-border rounded-lg px-2.5 py-2 bg-white outline-none focus:border-amber-500"
                />
              </div>
              <textarea
                value={instruction}
                onChange={(e) => setInstruction(e.target.value)}
                rows={2}
                placeholder="Talimat"
                className="w-full text-xs border border-border rounded-lg px-2.5 py-2 bg-white outline-none focus:border-amber-500 resize-y"
              />
              <button
                onClick={handleAssign}
                disabled={isPending}
                className="w-full flex items-center justify-center gap-1.5 bg-brand-gold hover:bg-brand-gold-light text-brand-navy text-xs font-black py-2.5 rounded-xl transition shadow-xs cursor-pointer disabled:opacity-60"
              >
                {isPending ? <Loader2 size={14} className="animate-spin" /> : <UserPlus size={14} />} Görevi Ata
              </button>
            </div>
          )}

          {/* Yönetici: doğrudan tamamla */}
          {canManage && !isDone && (
            <button
              onClick={handleQuickComplete}
              disabled={isPending}
              className="w-full flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black py-2.5 rounded-xl transition shadow-xs cursor-pointer disabled:opacity-60"
            >
              <CheckCircle2 size={15} /> {completeLabel(event.ref)} olarak işaretle
            </button>
          )}
          {isDone && (
            <div className="text-center text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl py-2.5">
              ✅ Bu iş tamamlanmış ({event.statusLabel})
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
