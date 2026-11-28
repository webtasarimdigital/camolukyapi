import { createClient } from "@/lib/supabase/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getShipments, getPaymentFollowups, getTransporters, getRents } from "@/lib/data/store";
import { getVehicles } from "../otobil-gps/actions";
import { getChecks } from "../finans/cekler/actions";
import { getTaxRecords } from "../finans/vergi-ssk/actions";
import { getBankLoans } from "../finans/bankalar/actions";
import {
  type CalendarCategory,
  type CalendarEvent,
  CATEGORY_ORDER,
  todayKey,
  shipmentEvents,
  paymentFollowupEvents,
  transporterEvents,
  checkEvents,
  taxEvents,
  loanInstallmentEvents,
  rentEvents,
  vehicleEvents,
} from "./events";
import { CalendarClient } from "./CalendarClient";
import { getCalendarNotes } from "./notes-actions";
import { getTasks, getAssignableUsers } from "@/lib/tasks/actions";
import type { Task } from "@/lib/tasks/types";

export const dynamic = "force-dynamic";

// Takvimin TAMAMINI yalnızca Yönetici (admin) rolündekiler görür (camoluk, ahmet, mehmet).
// Diğer kullanıcılar yalnızca kendilerine atanmış görevlerin işlerini görür.
const ALL_CATEGORIES: CalendarCategory[] = ["sevkiyat", "tahsilat", "odeme", "nakliye", "cek", "vergi", "kredi", "kira", "arac"];
const ALLOWED_ROLES = ["admin", "muhasebe1", "satis", "depo", "sofor"];

async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    console.error("TakvimPage veri hatası:", err);
    return fallback;
  }
}

/** Kaynak kaydı bulunamayan (silinmiş / tarihi değişmiş) görevler için takvimde gösterilecek olay */
function eventFromTask(t: Task, today: string): CalendarEvent {
  const cat = (t.ref.kind === "serbest" ? "sevkiyat" : t.ref.kind) as CalendarCategory;
  const done = t.status === "Tamamlandı";
  return {
    id: t.ref.eventId || `gorev-${t.id}`,
    date: t.event_date || t.due_date,
    category: cat,
    title: t.title,
    subtitle: t.subtitle || undefined,
    amount: t.amount ?? null,
    direction: t.direction ?? null,
    status: done ? "done" : (t.event_date || t.due_date) < today ? "overdue" : "pending",
    statusLabel: done ? "Tamamlandı" : t.status,
    href: t.href,
    ref: t.ref,
  };
}

export default async function TakvimPage({
  searchParams,
}: {
  searchParams?: Promise<{ gun?: string }>;
}) {
  const sp = (await searchParams) || {};
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profileData } = await supabase
    .from("profiles")
    .select("role, full_name")
    .eq("id", user.id)
    .single();
  const profile = profileData as { role?: string; full_name?: string } | null;

  const cookieStore = await cookies();
  const cookieRole = cookieStore.get("app_active_role")?.value;
  const isActualAdmin = profile?.role === "admin";
  const role = isActualAdmin ? cookieRole || "admin" : profile?.role || "depo";
  const userName = isActualAdmin
    ? cookieStore.get("app_user_name")?.value || profile?.full_name || "Yönetici"
    : profile?.full_name || "Kullanıcı";

  if (!ALLOWED_ROLES.includes(role)) redirect("/dashboard");

  const isFullView = role === "admin";
  const today = todayKey();

  // Yönetici değilse: önce kendisine atanan görevler → yalnızca onların kaynakları okunur
  const tasks = await safe(getTasks, []);
  const myTasks = isFullView ? tasks : tasks.filter((t) => t.status !== "İptal Edildi");
  const neededKinds = new Set<string>(isFullView ? ALL_CATEGORIES : myTasks.map((t) => t.ref.kind));
  const has = (...kinds: string[]) => kinds.some((k) => neededKinds.has(k));

  const [shipments, followups, transporters, vehicles, checks, taxes, loans, rents, notes, users] = await Promise.all([
    has("sevkiyat") ? safe(getShipments, []) : Promise.resolve([]),
    has("tahsilat", "odeme") ? safe(getPaymentFollowups, []) : Promise.resolve([]),
    has("nakliye") ? safe(getTransporters, []) : Promise.resolve([]),
    has("arac") ? safe(getVehicles, []) : Promise.resolve([]),
    has("cek") ? safe(getChecks, []) : Promise.resolve([]),
    has("vergi") ? safe(getTaxRecords, []) : Promise.resolve([]),
    has("kredi") ? safe(getBankLoans, []) : Promise.resolve([]),
    has("kira") ? safe(getRents, []) : Promise.resolve([]),
    safe(getCalendarNotes, []),
    isFullView ? safe(getAssignableUsers, []) : Promise.resolve([]),
  ]);

  const allEvents: CalendarEvent[] = [
    ...shipmentEvents(shipments as any[], today),
    ...paymentFollowupEvents(followups as any[], today),
    ...transporterEvents(transporters as any[], today),
    ...vehicleEvents(vehicles as any[], today),
    ...checkEvents(checks as any[], today),
    ...taxEvents(taxes as any[], today),
    ...loanInstallmentEvents(loans as any[], today),
    ...rentEvents(rents as any[], today),
  ];

  let events: CalendarEvent[];
  if (isFullView) {
    events = allEvents;
  } else {
    const byId = new Map(allEvents.map((e) => [e.id, e]));
    const seen = new Set<string>();
    events = [];
    for (const t of myTasks) {
      const key = t.ref.eventId || `gorev-${t.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      events.push(byId.get(key) || eventFromTask(t, today));
    }
  }

  const categories = isFullView
    ? ALL_CATEGORIES
    : CATEGORY_ORDER.filter((c) => events.some((e) => e.category === c));

  return (
    <CalendarClient
      events={events}
      today={today}
      categories={categories}
      initialNotes={notes}
      userName={userName}
      canDeleteAllNotes={isFullView}
      initialTasks={myTasks}
      users={users}
      canManageTasks={isFullView}
      currentUserId={user.id}
      initialDate={sp.gun}
      limitedView={!isFullView}
    />
  );
}
