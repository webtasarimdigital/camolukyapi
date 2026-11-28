"use server";

import { createClient, createServiceClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";

// Kira mülklerine ait masraflar (aidat, tamir, vergi ...).
// Ortak "camlica_firca_rows" tablosunda row_data._module = "kira_masraf" ile saklanır.
const MODULE = "kira_masraf";

export interface RentExpense {
  id: string;
  rent_id: string; // "" = genel / belirli mülk yok
  rent_title: string;
  rent_period: string; // Hangi aldığı kiraya ait (YYYY-MM), "" = dönem seçilmedi
  date: string; // YYYY-MM-DD
  category: string;
  amount: number;
  paid_by: string; // Şirket / ortak adı
  description: string;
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

function toItem(row: any): RentExpense {
  const rd = row.row_data || {};
  return {
    id: row.id,
    rent_id: rd.rent_id || "",
    rent_title: rd.rent_title || "",
    rent_period: rd.rent_period || "",
    date: rd.date || String(row.created_at || "").slice(0, 10),
    category: rd.category || "Diğer",
    amount: Number(rd.amount) || 0,
    paid_by: rd.paid_by || "Şirket",
    description: rd.description || "",
    created_by_name: rd.created_by_name || "",
    created_at: rd.created_at || row.created_at,
  };
}

export async function getRentExpenses(): Promise<RentExpense[]> {
  try {
    const { service, companyId, user, role } = await ctx();
    if (!user || role !== "admin") return [];
    const { data } = await service
      .from("camlica_firca_rows")
      .select("id, row_data, created_at")
      .eq("company_id", companyId)
      .eq("row_data->>_module", MODULE)
      .order("created_at", { ascending: false })
      .limit(5000);
    return (data || []).map(toItem);
  } catch {
    return [];
  }
}

export async function saveRentExpense(input: {
  id?: string;
  rent_id: string;
  rent_title: string;
  rent_period?: string;
  date: string;
  category: string;
  amount: number;
  paid_by: string;
  description: string;
}): Promise<{ success: boolean; item?: RentExpense; error?: string }> {
  try {
    const { service, companyId, user, role, userName } = await ctx();
    if (!user || role !== "admin") return { success: false, error: "Yetkiniz yok." };
    const amount = Number(input.amount);
    if (!amount || amount <= 0) return { success: false, error: "Geçerli bir tutar girin." };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date || "")) return { success: false, error: "Tarih seçin." };
    const now = new Date().toISOString();
    const fields = {
      rent_id: input.rent_id || "",
      rent_title: (input.rent_title || "").trim(),
      rent_period: /^\d{4}-\d{2}$/.test(input.rent_period || "") ? input.rent_period : "",
      date: input.date,
      category: (input.category || "Diğer").trim(),
      amount: Math.round(amount * 100) / 100,
      paid_by: (input.paid_by || "Şirket").trim(),
      description: (input.description || "").trim(),
    };

    if (input.id) {
      const { data: existing } = await service
        .from("camlica_firca_rows")
        .select("id, row_data")
        .eq("id", input.id)
        .eq("company_id", companyId)
        .single();
      if (!existing || existing.row_data?._module !== MODULE) return { success: false, error: "Kayıt bulunamadı." };
      const { data, error } = await service
        .from("camlica_firca_rows")
        .update({ row_data: { ...existing.row_data, ...fields, updated_at: now, updated_by_name: userName } })
        .eq("id", input.id)
        .select("id, row_data, created_at")
        .single();
      if (error) return { success: false, error: error.message };
      try {
        revalidatePath("/ortak-cari");
      } catch {}
      return { success: true, item: toItem(data) };
    }

    const { data, error } = await service
      .from("camlica_firca_rows")
      .insert({ company_id: companyId, row_data: { _module: MODULE, ...fields, created_by_name: userName, created_at: now } })
      .select("id, row_data, created_at")
      .single();
    if (error) return { success: false, error: error.message };
    try {
      revalidatePath("/ortak-cari");
    } catch {}
    return { success: true, item: toItem(data) };
  } catch (err: any) {
    return { success: false, error: err?.message || "Kaydedilemedi." };
  }
}

export async function deleteRentExpense(id: string): Promise<{ success: boolean; error?: string }> {
  try {
    const { service, companyId, user, role } = await ctx();
    if (!user || role !== "admin") return { success: false, error: "Yetkiniz yok." };
    const { data: existing } = await service.from("camlica_firca_rows").select("row_data").eq("id", id).eq("company_id", companyId).single();
    if (!existing || existing.row_data?._module !== MODULE) return { success: false, error: "Kayıt bulunamadı." };
    const { error } = await service.from("camlica_firca_rows").delete().eq("id", id).eq("company_id", companyId);
    if (error) return { success: false, error: error.message };
    try {
      revalidatePath("/ortak-cari");
    } catch {}
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Silinemedi." };
  }
}
