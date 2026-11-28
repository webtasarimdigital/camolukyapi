"use server";

import { createClient, createServiceClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";

// Sistemde kayıtlı olmayan kişilerin izin formları (yeniden yazdırmak için arşiv).
// Ortak "camlica_firca_rows" tablosunda row_data._module = "harici_izin" ile saklanır.
const MODULE = "harici_izin";

export interface ExternalLeave {
  id: string;
  full_name: string;
  position: string;
  phone: string;
  transaction_date: string;
  days: number;
  description: string; // encodeLeaveDescription çıktısı
  created_by_name: string;
  created_at: string;
}

async function ctx() {
  const supabase = await createClient();
  const service: any = await createServiceClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  let companyId = "a0000000-0000-0000-0000-000000000001";
  let userName = "Yönetici";
  let role = "staff";
  if (user) {
    const { data: p } = (await service.from("profiles").select("company_id, full_name, role").eq("id", user.id).single()) as any;
    if (p?.company_id) companyId = p.company_id;
    if (p?.full_name) userName = p.full_name;
    if (p?.role) role = p.role;
  }
  const cookieStore = await cookies();
  if (role === "admin") {
    role = cookieStore.get("app_active_role")?.value || role;
    userName = cookieStore.get("app_user_name")?.value || userName;
  }
  return { service, user, companyId, userName, role };
}

function toItem(row: any): ExternalLeave {
  const rd = row.row_data || {};
  return {
    id: row.id,
    full_name: rd.full_name || "",
    position: rd.position || "",
    phone: rd.phone || "",
    transaction_date: rd.transaction_date || "",
    days: Number(rd.days) || 0,
    description: rd.description || "",
    created_by_name: rd.created_by_name || "",
    created_at: rd.created_at || row.created_at,
  };
}

export async function getExternalLeaves(): Promise<ExternalLeave[]> {
  try {
    const { service, companyId, user, role } = await ctx();
    if (!user || role !== "admin") return [];
    const { data } = await service
      .from("camlica_firca_rows")
      .select("id, row_data, created_at")
      .eq("company_id", companyId)
      .eq("row_data->>_module", MODULE)
      .order("created_at", { ascending: false })
      .limit(2000);
    return (data || []).map(toItem);
  } catch {
    return [];
  }
}

export async function saveExternalLeave(input: {
  full_name: string;
  position: string;
  phone: string;
  transaction_date: string;
  days: number;
  description: string;
}): Promise<{ success: boolean; item?: ExternalLeave; error?: string }> {
  try {
    const { service, companyId, user, role, userName } = await ctx();
    if (!user || role !== "admin") return { success: false, error: "Yetkiniz yok." };
    if (!input.full_name.trim()) return { success: false, error: "Ad soyad zorunludur." };
    const now = new Date().toISOString();
    const row_data = { _module: MODULE, ...input, full_name: input.full_name.trim(), created_by_name: userName, created_at: now };
    const { data, error } = await service
      .from("camlica_firca_rows")
      .insert({ company_id: companyId, row_data })
      .select("id, row_data, created_at")
      .single();
    if (error) return { success: false, error: error.message };
    try {
      revalidatePath("/personel");
    } catch {}
    return { success: true, item: toItem(data) };
  } catch (err: any) {
    return { success: false, error: err?.message || "Kaydedilemedi." };
  }
}

export async function deleteExternalLeave(id: string): Promise<{ success: boolean; error?: string }> {
  try {
    const { service, companyId, user, role } = await ctx();
    if (!user || role !== "admin") return { success: false, error: "Yetkiniz yok." };
    const { data: row } = await service.from("camlica_firca_rows").select("row_data").eq("id", id).eq("company_id", companyId).single();
    if (!row || row.row_data?._module !== MODULE) return { success: false, error: "Kayıt bulunamadı." };
    const { error } = await service.from("camlica_firca_rows").delete().eq("id", id).eq("company_id", companyId);
    if (error) return { success: false, error: error.message };
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Silinemedi." };
  }
}
