"use server";

import { createClient, createServiceClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { formatTransporterPaidNote, parseRentNotes, addRentPayment } from "@/lib/data/store";
import {
  TASK_STATUSES,
  type AssignableUser,
  type Task,
  type TaskSourceRef,
  type TaskStatus,
} from "./types";

// Görevler ortak "camlica_firca_rows" tablosunda row_data._module = "gorev" ile saklanır.
const MODULE = "gorev";
const INTERNAL_ROLES = ["admin", "muhasebe1", "satis", "depo", "sofor"];
const MANAGER_ROLES = ["admin"]; // Görev atama / tüm görevleri görme: yalnızca Yönetici (camoluk, ahmet, mehmet)

function todayIso() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
}

async function ctx() {
  const supabase = await createClient();
  const service: any = await createServiceClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let companyId = "a0000000-0000-0000-0000-000000000001";
  let userName = "Kullanıcı";
  let role = "staff";
  const userId = user?.id || "";

  if (user) {
    const { data: profile } = (await service
      .from("profiles")
      .select("company_id, full_name, role")
      .eq("id", user.id)
      .single()) as any;
    if (profile?.company_id) companyId = profile.company_id;
    if (profile?.full_name) userName = profile.full_name;
    if (profile?.role) role = profile.role;
  }

  const cookieStore = await cookies();
  if (role === "admin") {
    const cr = cookieStore.get("app_active_role")?.value;
    const cn = cookieStore.get("app_user_name")?.value;
    if (cr) role = cr;
    if (cn) userName = cn;
  }
  return { service, user, userId, companyId, userName, role, isManager: MANAGER_ROLES.includes(role) };
}

function toTask(row: any): Task {
  const rd = row.row_data || {};
  return {
    id: row.id,
    ref: rd.ref || { kind: "serbest", id: "", eventId: "" },
    title: rd.title || "Görev",
    subtitle: rd.subtitle || "",
    amount: rd.amount ?? null,
    direction: rd.direction ?? null,
    event_date: rd.event_date || "",
    due_date: rd.due_date || rd.event_date || "",
    href: rd.href || "/takvim",
    instruction: rd.instruction || "",
    assignee_id: rd.assignee_id || "",
    assignee_name: rd.assignee_name || "-",
    assigned_by_id: rd.assigned_by_id || "",
    assigned_by_name: rd.assigned_by_name || "-",
    status: (TASK_STATUSES.includes(rd.status) ? rd.status : "Atandı") as TaskStatus,
    completion_note: rd.completion_note || null,
    source_done: !!rd.source_done,
    created_at: rd.created_at || row.created_at,
    updated_at: rd.updated_at || row.created_at,
    history: Array.isArray(rd.history) ? rd.history : [],
  };
}

function revalidateAll(ref?: TaskSourceRef) {
  try {
    revalidatePath("/takvim");
    revalidatePath("/gorevler");
    const map: Record<string, string> = {
      sevkiyat: "/sevkiyat",
      tahsilat: "/odemeler",
      odeme: "/odemeler",
      nakliye: "/nakliyeler",
      cek: "/finans/cekler",
      vergi: "/finans/vergi-ssk",
      kredi: "/finans/bankalar",
      kira: "/kiralar",
      arac: "/otobil-gps",
    };
    if (ref && map[ref.kind]) revalidatePath(map[ref.kind]);
    if (ref?.kind === "kira") revalidatePath("/ortak-cari");
  } catch {}
}

// ───────────────────────── Kaynak kayıt (asıl iş) işlemleri ─────────────────────────

/** Kaynak kaydı "ödendi / tahsil edildi / teslim edildi / yenilendi" yapar. */
async function markSourceDone(
  service: any,
  ref: TaskSourceRef,
  actor: string,
  opts: { newDate?: string; amount?: number | null } = {}
): Promise<{ ok: boolean; error?: string }> {
  const today = todayIso();
  const now = new Date().toISOString();
  try {
    switch (ref.kind) {
      case "sevkiyat": {
        const { error } = await service.from("shipments").update({ status: "Teslim Edildi", updated_at: now }).eq("id", ref.id);
        return error ? { ok: false, error: error.message } : { ok: true };
      }
      case "tahsilat":
      case "odeme": {
        const { data: row } = await service.from("payment_followups").select("total_amount").eq("id", ref.id).single();
        const { error } = await service
          .from("payment_followups")
          .update({ status: "Ödendi", paid_amount: Number(row?.total_amount) || 0, updated_at: now })
          .eq("id", ref.id);
        return error ? { ok: false, error: error.message } : { ok: true };
      }
      case "nakliye": {
        const { data: row } = await service.from("transporters").select("notes").eq("id", ref.id).single();
        const notes = formatTransporterPaidNote(row?.notes, today, "Ödendi");
        const { error } = await service.from("transporters").update({ status: "Ödendi", notes, updated_at: now }).eq("id", ref.id);
        return error ? { ok: false, error: error.message } : { ok: true };
      }
      case "cek": {
        const { error } = await service
          .from("checks")
          .update({ status: ref.isIn ? "Tahsil Edildi" : "Ödendi", payment_date: today, updated_at: now })
          .eq("id", ref.id);
        return error ? { ok: false, error: error.message } : { ok: true };
      }
      case "vergi": {
        const { error } = await service
          .from("tax_records")
          .update({ status: "Ödendi", payment_date: today, updated_at: now })
          .eq("id", ref.id);
        return error ? { ok: false, error: error.message } : { ok: true };
      }
      case "kredi": {
        const { error } = await service
          .from("bank_loan_installments")
          .update({ status: "Ödendi", payment_date: today })
          .eq("id", ref.id);
        if (error) return { ok: false, error: error.message };
        if (ref.loanId) {
          const { data: paid } = await service
            .from("bank_loan_installments")
            .select("id")
            .eq("loan_id", ref.loanId)
            .eq("status", "Ödendi");
          await service.from("bank_loans").update({ paid_installments: paid?.length || 0 }).eq("id", ref.loanId);
        }
        return { ok: true };
      }
      case "kira": {
        if (!ref.rentId || !ref.period) return { ok: false, error: "Kira dönemi bilgisi eksik." };
        const { data: rent } = await service.from("rents").select("amount, notes, payment_method").eq("id", ref.rentId).single();
        if (!rent) return { ok: false, error: "Kira kaydı bulunamadı." };
        const { payments } = parseRentNotes(rent.notes);
        const paid = payments.filter((p) => p.period === ref.period).reduce((s, p) => s + (Number(p.amount) || 0), 0);
        const remaining = Math.max(0, (Number(rent.amount) || 0) - paid);
        if (remaining <= 0) return { ok: true };
        await addRentPayment(ref.rentId, {
          period: ref.period,
          payment_date: today,
          amount: remaining,
          payment_method: rent.payment_method || "Havale/EFT",
          notes: `Görev ile işaretlendi (${actor})`,
          created_by_name: actor,
        });
        return { ok: true };
      }
      case "arac": {
        if (!ref.vehicleField) return { ok: true };
        if (!opts.newDate) return { ok: false, error: "Yeni bitiş tarihini girin." };
        const { error } = await service
          .from("vehicles")
          .update({ [ref.vehicleField]: opts.newDate, last_updated_by: actor, last_updated_at: now })
          .eq("id", ref.id);
        return error ? { ok: false, error: error.message } : { ok: true };
      }
      default:
        return { ok: true };
    }
  } catch (err: any) {
    return { ok: false, error: err?.message || "Kaynak kayıt güncellenemedi." };
  }
}

/** Açık görevlerin kaynak kayıtları başka bir yerden kapatılmış mı? (ters senkron) */
async function findDoneSources(service: any, tasks: Task[]): Promise<Set<string>> {
  const done = new Set<string>();
  const byKind = new Map<string, Task[]>();
  for (const t of tasks) {
    const arr = byKind.get(t.ref.kind) || [];
    arr.push(t);
    byKind.set(t.ref.kind, arr);
  }
  const ids = (k: string) => [...new Set((byKind.get(k) || []).map((t) => t.ref.id).filter(Boolean))];

  async function simple(table: string, kinds: string[], isDone: (r: any) => boolean, cols = "id, status") {
    const all = kinds.flatMap((k) => ids(k));
    if (all.length === 0) return;
    const { data } = await service.from(table).select(cols).in("id", all);
    const doneIds = new Set((data || []).filter(isDone).map((r: any) => r.id));
    for (const k of kinds) for (const t of byKind.get(k) || []) if (doneIds.has(t.ref.id)) done.add(t.id);
  }

  try {
    await simple("shipments", ["sevkiyat"], (r) => r.status === "Teslim Edildi");
    await simple("payment_followups", ["tahsilat", "odeme"], (r) => r.status === "Ödendi" || (Number(r.total_amount) > 0 && Number(r.paid_amount) >= Number(r.total_amount)), "id, status, total_amount, paid_amount");
    await simple("transporters", ["nakliye"], (r) => r.status === "Ödendi");
    await simple("checks", ["cek"], (r) => r.status === "Ödendi" || r.status === "Tahsil Edildi");
    await simple("tax_records", ["vergi"], (r) => r.status === "Ödendi");
    await simple("bank_loan_installments", ["kredi"], (r) => r.status === "Ödendi");

    const rentTasks = byKind.get("kira") || [];
    const rentIds = [...new Set(rentTasks.map((t) => t.ref.rentId).filter(Boolean))] as string[];
    if (rentIds.length) {
      const { data } = await service.from("rents").select("id, amount, notes").in("id", rentIds);
      const rents = new Map((data || []).map((r: any) => [r.id, r]));
      for (const t of rentTasks) {
        const r: any = rents.get(t.ref.rentId!);
        if (!r) continue;
        const paid = parseRentNotes(r.notes)
          .payments.filter((p) => p.period === t.ref.period)
          .reduce((s, p) => s + (Number(p.amount) || 0), 0);
        if (Number(r.amount) > 0 && paid >= Number(r.amount)) done.add(t.id);
      }
    }

    const vTasks = byKind.get("arac") || [];
    const vIds = ids("arac");
    if (vIds.length) {
      const { data } = await service.from("vehicles").select("id, insurance_date, license_date, inspection_date").in("id", vIds);
      const vs = new Map((data || []).map((v: any) => [v.id, v]));
      for (const t of vTasks) {
        const v: any = vs.get(t.ref.id);
        const cur = v && t.ref.vehicleField ? String(v[t.ref.vehicleField] || "").slice(0, 10) : "";
        if (cur && t.event_date && cur > t.event_date) done.add(t.id); // tarih ileri alınmış → yenilenmiş
      }
    }
  } catch (err) {
    console.error("findDoneSources error:", err);
  }
  return done;
}

// ───────────────────────── Okuma ─────────────────────────

export async function getAssignableUsers(): Promise<AssignableUser[]> {
  try {
    const { service, companyId, user } = await ctx();
    if (!user) return [];
    const { data } = await service
      .from("profiles")
      .select("id, full_name, role")
      .eq("company_id", companyId)
      .order("full_name", { ascending: true });
    return ((data || []) as any[])
      .filter((p) => INTERNAL_ROLES.includes(p.role))
      .map((p) => ({ id: p.id, full_name: p.full_name || "İsimsiz", role: p.role }));
  } catch {
    return [];
  }
}

/** Yönetici/muhasebe: tüm görevler. Diğerleri: yalnızca kendilerine atananlar. Ters senkronu da uygular. */
export async function getTasks(): Promise<Task[]> {
  try {
    const { service, companyId, user, userId, isManager } = await ctx();
    if (!user) return [];
    let q = service
      .from("camlica_firca_rows")
      .select("id, row_data, created_at")
      .eq("company_id", companyId)
      .eq("row_data->>_module", MODULE)
      .order("created_at", { ascending: false })
      .limit(5000);
    if (!isManager) q = q.eq("row_data->>assignee_id", userId);
    const { data, error } = await q;
    if (error) {
      console.error("getTasks error:", error);
      return [];
    }
    const tasks: Task[] = (data || []).map(toTask);

    // Kaynak kayıt başka bir sayfadan kapatıldıysa açık görevi otomatik tamamla
    const open = tasks.filter((t) => t.status === "Atandı" || t.status === "İşleme Alındı");
    if (open.length) {
      const doneSet = await findDoneSources(service, open);
      if (doneSet.size) {
        const now = new Date().toISOString();
        for (const t of tasks) {
          if (!doneSet.has(t.id)) continue;
          const row = (data || []).find((r: any) => r.id === t.id);
          const rd = row?.row_data || {};
          const history = [...(Array.isArray(rd.history) ? rd.history : []), { status: "Tamamlandı", by: "Sistem", at: now, note: "Kayıt ilgili sayfada kapatıldı (otomatik)" }];
          await service
            .from("camlica_firca_rows")
            .update({ row_data: { ...rd, status: "Tamamlandı", source_done: true, updated_at: now, history } })
            .eq("id", t.id);
          t.status = "Tamamlandı";
          t.source_done = true;
          t.updated_at = now;
          t.history = history;
        }
      }
    }
    return tasks;
  } catch (err) {
    console.error("getTasks catch:", err);
    return [];
  }
}

export async function getMyOpenTaskCount(): Promise<number> {
  try {
    const { service, companyId, user, userId } = await ctx();
    if (!user) return 0;
    const { data } = await service
      .from("camlica_firca_rows")
      .select("row_data")
      .eq("company_id", companyId)
      .eq("row_data->>_module", MODULE)
      .eq("row_data->>assignee_id", userId);
    return (data || []).filter((r: any) => r.row_data?.status === "Atandı" || r.row_data?.status === "İşleme Alındı").length;
  } catch {
    return 0;
  }
}

// ───────────────────────── Yazma ─────────────────────────

export async function createTask(input: {
  ref: TaskSourceRef;
  title: string;
  subtitle?: string;
  amount?: number | null;
  direction?: "in" | "out" | null;
  event_date: string;
  due_date?: string;
  href: string;
  instruction: string;
  assignee_id: string;
}): Promise<{ success: boolean; task?: Task; error?: string }> {
  try {
    const { service, companyId, userId, userName, isManager, user } = await ctx();
    if (!user || !isManager) return { success: false, error: "Görev atama yetkiniz yok." };
    if (!input.assignee_id) return { success: false, error: "Görev atanacak kişiyi seçin." };

    const { data: assignee } = await service
      .from("profiles")
      .select("id, full_name, role, company_id")
      .eq("id", input.assignee_id)
      .single();
    if (!assignee || assignee.company_id !== companyId) return { success: false, error: "Kullanıcı bulunamadı." };

    const now = new Date().toISOString();
    const row_data = {
      _module: MODULE,
      ref: input.ref,
      title: input.title,
      subtitle: input.subtitle || "",
      amount: input.amount ?? null,
      direction: input.direction ?? null,
      event_date: input.event_date,
      due_date: input.due_date || input.event_date,
      href: input.href,
      instruction: (input.instruction || "").trim() || input.title,
      assignee_id: assignee.id,
      assignee_name: assignee.full_name || "Kullanıcı",
      assigned_by_id: userId,
      assigned_by_name: userName,
      status: "Atandı",
      completion_note: null,
      source_done: false,
      created_at: now,
      updated_at: now,
      history: [{ status: "Atandı", by: userName, at: now, note: `${assignee.full_name || "Kullanıcı"} kişisine atandı` }],
    };
    const { data, error } = await service
      .from("camlica_firca_rows")
      .insert({ company_id: companyId, row_data })
      .select("id, row_data, created_at")
      .single();
    if (error) return { success: false, error: error.message };
    revalidateAll();
    return { success: true, task: toTask(data) };
  } catch (err: any) {
    return { success: false, error: err?.message || "Görev oluşturulamadı." };
  }
}

/**
 * Görev statüsünü günceller. "Tamamlandı" seçilirse bağlı kaynak kayıt da güncellenir
 * (çek tahsil edildi, vade ödendi, sevkiyat teslim edildi ...).
 */
export async function updateTaskStatus(
  id: string,
  status: TaskStatus,
  opts: { note?: string; newDate?: string } = {}
): Promise<{ success: boolean; task?: Task; error?: string }> {
  try {
    const { service, companyId, userId, userName, isManager, user } = await ctx();
    if (!user) return { success: false, error: "Oturum bulunamadı." };
    if (!TASK_STATUSES.includes(status)) return { success: false, error: "Geçersiz statü." };

    const { data: row } = await service
      .from("camlica_firca_rows")
      .select("id, row_data, created_at")
      .eq("id", id)
      .eq("company_id", companyId)
      .single();
    if (!row || row.row_data?._module !== MODULE) return { success: false, error: "Görev bulunamadı." };
    const rd = row.row_data;

    const isAssignee = rd.assignee_id === userId;
    if (!isManager && !isAssignee) return { success: false, error: "Bu görev size ait değil." };
    if (status === "İptal Edildi" && !isManager) return { success: false, error: "Görevi yalnızca yönetici iptal edebilir." };

    let sourceDone = !!rd.source_done;
    if (status === "Tamamlandı" && !sourceDone) {
      const res = await markSourceDone(service, rd.ref, userName, { newDate: opts.newDate, amount: rd.amount });
      if (!res.ok) return { success: false, error: res.error };
      sourceDone = true;
    }

    const now = new Date().toISOString();
    const history = [...(Array.isArray(rd.history) ? rd.history : []), { status, by: userName, at: now, note: opts.note || undefined }];
    const row_data = {
      ...rd,
      status,
      source_done: sourceDone,
      completion_note: status === "Tamamlandı" ? opts.note || rd.completion_note || null : rd.completion_note,
      updated_at: now,
      history,
    };
    const { data, error } = await service
      .from("camlica_firca_rows")
      .update({ row_data })
      .eq("id", id)
      .select("id, row_data, created_at")
      .single();
    if (error) return { success: false, error: error.message };
    revalidateAll(rd.ref);
    return { success: true, task: toTask(data) };
  } catch (err: any) {
    return { success: false, error: err?.message || "Görev güncellenemedi." };
  }
}

export async function deleteTask(id: string): Promise<{ success: boolean; error?: string }> {
  try {
    const { service, companyId, isManager, user } = await ctx();
    if (!user || !isManager) return { success: false, error: "Görev silme yetkiniz yok." };
    const { data: row } = await service.from("camlica_firca_rows").select("row_data").eq("id", id).eq("company_id", companyId).single();
    if (!row || row.row_data?._module !== MODULE) return { success: false, error: "Görev bulunamadı." };
    const { error } = await service.from("camlica_firca_rows").delete().eq("id", id).eq("company_id", companyId);
    if (error) return { success: false, error: error.message };
    revalidateAll();
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Görev silinemedi." };
  }
}

/**
 * Takvimden yöneticinin doğrudan "Ödendi / Tahsil Edildi" işaretlemesi.
 * Kaynak kaydı günceller ve bu kayda bağlı açık görevleri de tamamlar.
 */
export async function completeSourceFromCalendar(
  ref: TaskSourceRef,
  opts: { newDate?: string; note?: string } = {}
): Promise<{ success: boolean; closedTasks?: number; error?: string }> {
  try {
    const { service, companyId, userName, isManager, user } = await ctx();
    if (!user || !isManager) return { success: false, error: "Bu işlem için yetkiniz yok." };

    const res = await markSourceDone(service, ref, userName, { newDate: opts.newDate });
    if (!res.ok) return { success: false, error: res.error };

    // Bu olaya bağlı açık görevleri kapat
    const { data: rows } = await service
      .from("camlica_firca_rows")
      .select("id, row_data")
      .eq("company_id", companyId)
      .eq("row_data->>_module", MODULE)
      .eq("row_data->ref->>eventId", ref.eventId);
    const now = new Date().toISOString();
    let closed = 0;
    for (const r of rows || []) {
      const rd = r.row_data || {};
      if (rd.status !== "Atandı" && rd.status !== "İşleme Alındı") continue;
      const history = [...(Array.isArray(rd.history) ? rd.history : []), { status: "Tamamlandı", by: userName, at: now, note: opts.note || "Takvimden doğrudan tamamlandı" }];
      await service
        .from("camlica_firca_rows")
        .update({ row_data: { ...rd, status: "Tamamlandı", source_done: true, updated_at: now, history } })
        .eq("id", r.id);
      closed++;
    }
    revalidateAll(ref);
    return { success: true, closedTasks: closed };
  } catch (err: any) {
    return { success: false, error: err?.message || "İşlem tamamlanamadı." };
  }
}
