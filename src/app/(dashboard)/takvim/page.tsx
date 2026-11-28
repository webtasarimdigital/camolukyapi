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

export const dynamic = "force-dynamic";

// Hangi rol hangi kaynakları takvimde görür
const ROLE_SOURCES: Record<string, CalendarCategory[]> = {
  admin: ["sevkiyat", "tahsilat", "odeme", "nakliye", "cek", "vergi", "kredi", "kira", "arac"],
  muhasebe1: ["sevkiyat", "tahsilat", "odeme", "nakliye", "arac"],
  satis: ["sevkiyat", "tahsilat", "odeme"],
  depo: ["sevkiyat"],
  sofor: ["sevkiyat", "arac"],
};

async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    console.error("TakvimPage veri hatası:", err);
    return fallback;
  }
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

  const allowed = ROLE_SOURCES[role];
  if (!allowed) redirect("/dashboard");
  const has = (c: CalendarCategory) => allowed.includes(c);

  const today = todayKey();

  const canManageTasks = role === "admin" || role === "muhasebe1";
  const [shipments, followups, transporters, vehicles, checks, taxes, loans, rents, notes, tasks, users] = await Promise.all([
    has("sevkiyat") ? safe(getShipments, []) : Promise.resolve([]),
    has("tahsilat") || has("odeme") ? safe(getPaymentFollowups, []) : Promise.resolve([]),
    has("nakliye") ? safe(getTransporters, []) : Promise.resolve([]),
    has("arac") ? safe(getVehicles, []) : Promise.resolve([]),
    has("cek") ? safe(getChecks, []) : Promise.resolve([]),
    has("vergi") ? safe(getTaxRecords, []) : Promise.resolve([]),
    has("kredi") ? safe(getBankLoans, []) : Promise.resolve([]),
    has("kira") ? safe(getRents, []) : Promise.resolve([]),
    safe(getCalendarNotes, []),
    safe(getTasks, []),
    canManageTasks ? safe(getAssignableUsers, []) : Promise.resolve([]),
  ]);

  const events: CalendarEvent[] = [
    ...shipmentEvents(shipments as any[], today),
    ...paymentFollowupEvents(followups as any[], today),
    ...transporterEvents(transporters as any[], today),
    ...vehicleEvents(vehicles as any[], today),
    ...checkEvents(checks as any[], today),
    ...taxEvents(taxes as any[], today),
    ...loanInstallmentEvents(loans as any[], today),
    ...rentEvents(rents as any[], today),
  ].filter((e) => allowed.includes(e.category));

  return (
    <CalendarClient
      events={events}
      today={today}
      categories={allowed}
      initialNotes={notes}
      userName={userName}
      canDeleteAllNotes={canManageTasks}
      initialTasks={tasks}
      users={users}
      canManageTasks={canManageTasks}
      currentUserId={user.id}
      initialDate={sp.gun}
    />
  );
}
