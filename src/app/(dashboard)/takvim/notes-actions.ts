"use server";

import { createClient, createServiceClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { NOTE_STATUSES, type CalendarNote, type NoteStatus } from "./notes-types";

// Takvim günlük notları, projedeki ortak "camlica_firca_rows" tablosunda
// row_data._module = "takvim_notu" ile saklanır (tedarik & banka geçmişi ile aynı yöntem).
const MODULE = "takvim_notu";
const ALLOWED_ROLES = ["admin", "muhasebe1", "satis", "depo", "sofor"];

async function ctx() {
  const supabase = await createClient();
  const service: any = await createServiceClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let companyId = "a0000000-0000-0000-0000-000000000001";
  let userName = "Kullanıcı";
  let role = "staff";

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
  const cookieName = cookieStore.get("app_user_name")?.value;
  const cookieRole = cookieStore.get("app_active_role")?.value;
  if (role === "admin") {
    if (cookieRole) role = cookieRole;
    if (cookieName) userName = cookieName;
  }

  return { service, user, userId: user?.id || "", companyId, userName, role };
}

function toNote(row: any): CalendarNote {
  const rd = row.row_data || {};
  return {
    id: row.id,
    date: rd.date || String(row.created_at || "").slice(0, 10),
    text: rd.text || "",
    status: (NOTE_STATUSES.includes(rd.status) ? rd.status : "Bekliyor") as NoteStatus,
    created_by_name: rd.created_by_name || "Kullanıcı",
    created_by_id: rd.created_by_id || "",
    updated_by_name: rd.updated_by_name || null,
    created_at: rd.created_at || row.created_at,
    updated_at: rd.updated_at || rd.created_at || row.created_at,
    history: Array.isArray(rd.history) ? rd.history : [],
  };
}

export async function getCalendarNotes(): Promise<CalendarNote[]> {
  try {
    const { service, companyId, user, userId, userName, role } = await ctx();
    if (!user) return [];
    const { data, error } = await service
      .from("camlica_firca_rows")
      .select("id, row_data, created_at")
      .eq("company_id", companyId)
      .eq("row_data->>_module", MODULE)
      .order("created_at", { ascending: false })
      .limit(5000);
    if (error) {
      console.error("getCalendarNotes error:", error);
      return [];
    }
    const all: CalendarNote[] = (data || []).map(toNote);
    // Yönetici tüm notları görür; diğer kullanıcılar yalnızca kendi yazdıklarını
    if (role === "admin") return all;
    return all.filter((n) => (n.created_by_id ? n.created_by_id === userId : n.created_by_name === userName));
  } catch (err) {
    console.error("getCalendarNotes catch:", err);
    return [];
  }
}

export async function saveCalendarNote(input: {
  id?: string;
  date: string;
  text: string;
  status?: NoteStatus;
}): Promise<{ success: boolean; note?: CalendarNote; error?: string }> {
  try {
    const { service, companyId, userName, role, user } = await ctx();
    if (!user || !ALLOWED_ROLES.includes(role)) return { success: false, error: "Yetkiniz yok." };

    const text = (input.text || "").trim();
    if (!text) return { success: false, error: "Not boş olamaz." };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date || "")) return { success: false, error: "Geçerli bir tarih seçin." };
    const status: NoteStatus = input.status && NOTE_STATUSES.includes(input.status) ? input.status : "Bekliyor";
    const now = new Date().toISOString();

    if (input.id) {
      const { data: existing, error: getErr } = await service
        .from("camlica_firca_rows")
        .select("id, row_data, created_at")
        .eq("id", input.id)
        .eq("company_id", companyId)
        .single();
      if (getErr || !existing) return { success: false, error: "Not bulunamadı." };
      const rd = existing.row_data || {};
      if (role !== "admin" && (rd.created_by_id ? rd.created_by_id !== user.id : rd.created_by_name !== userName)) {
        return { success: false, error: "Bu notu yalnızca yazan kişi veya yönetici düzenleyebilir." };
      }
      const history = Array.isArray(rd.history) ? rd.history : [];
      if (rd.status !== status) history.push({ status, by: userName, at: now });
      const row_data = { ...rd, date: input.date, text, status, updated_by_name: userName, updated_at: now, history };
      const { data, error } = await service
        .from("camlica_firca_rows")
        .update({ row_data })
        .eq("id", input.id)
        .eq("company_id", companyId)
        .select("id, row_data, created_at")
        .single();
      if (error) return { success: false, error: error.message };
      revalidatePath("/takvim");
      return { success: true, note: toNote(data) };
    }

    const row_data = {
      _module: MODULE,
      date: input.date,
      text,
      status,
      created_by_name: userName,
      created_by_id: user.id,
      updated_by_name: null,
      created_at: now,
      updated_at: now,
      history: [{ status, by: userName, at: now }],
    };
    const { data, error } = await service
      .from("camlica_firca_rows")
      .insert({ company_id: companyId, row_data })
      .select("id, row_data, created_at")
      .single();
    if (error) return { success: false, error: error.message };
    revalidatePath("/takvim");
    return { success: true, note: toNote(data) };
  } catch (err: any) {
    return { success: false, error: err?.message || "Not kaydedilemedi." };
  }
}

export async function updateCalendarNoteStatus(
  id: string,
  status: NoteStatus
): Promise<{ success: boolean; note?: CalendarNote; error?: string }> {
  try {
    const { service, companyId, userName, role, user } = await ctx();
    if (!user || !ALLOWED_ROLES.includes(role)) return { success: false, error: "Yetkiniz yok." };
    if (!NOTE_STATUSES.includes(status)) return { success: false, error: "Geçersiz statü." };

    const { data: existing, error: getErr } = await service
      .from("camlica_firca_rows")
      .select("id, row_data")
      .eq("id", id)
      .eq("company_id", companyId)
      .single();
    if (getErr || !existing) return { success: false, error: "Not bulunamadı." };

    const now = new Date().toISOString();
    const rd = existing.row_data || {};
    if (role !== "admin" && (rd.created_by_id ? rd.created_by_id !== user.id : rd.created_by_name !== userName)) {
      return { success: false, error: "Bu notu yalnızca yazan kişi veya yönetici güncelleyebilir." };
    }
    const history = Array.isArray(rd.history) ? rd.history : [];
    history.push({ status, by: userName, at: now });
    const row_data = { ...rd, status, updated_by_name: userName, updated_at: now, history };

    const { data, error } = await service
      .from("camlica_firca_rows")
      .update({ row_data })
      .eq("id", id)
      .eq("company_id", companyId)
      .select("id, row_data, created_at")
      .single();
    if (error) return { success: false, error: error.message };
    revalidatePath("/takvim");
    return { success: true, note: toNote(data) };
  } catch (err: any) {
    return { success: false, error: err?.message || "Statü güncellenemedi." };
  }
}

export async function deleteCalendarNote(id: string): Promise<{ success: boolean; error?: string }> {
  try {
    const { service, companyId, userName, userId, role, user } = await ctx();
    if (!user) return { success: false, error: "Yetkiniz yok." };

    const { data: existing } = await service
      .from("camlica_firca_rows")
      .select("row_data")
      .eq("id", id)
      .eq("company_id", companyId)
      .single();
    if (!existing || existing.row_data?._module !== MODULE) return { success: false, error: "Not bulunamadı." };

    // Silme: yönetici, muhasebe veya notu yazan kişi
    const isOwner = existing.row_data?.created_by_id
      ? existing.row_data.created_by_id === userId
      : existing.row_data?.created_by_name === userName;
    if (role !== "admin" && !isOwner) {
      return { success: false, error: "Bu notu yalnızca yazan kişi veya yönetici silebilir." };
    }

    const { error } = await service
      .from("camlica_firca_rows")
      .delete()
      .eq("id", id)
      .eq("company_id", companyId);
    if (error) return { success: false, error: error.message };
    revalidatePath("/takvim");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Not silinemedi." };
  }
}
