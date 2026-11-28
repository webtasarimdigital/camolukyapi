"use server";

import { createClient, createServiceClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { PROJECT_STATUSES, SEED_PROJECTS, type Project, type ProjectQuoteLink, type ProjectStatus, type QuoteLive } from "./types";

// Proje Takip kayıtları ortak "camlica_firca_rows" tablosunda row_data._module = "proje_takip" ile saklanır.
const MODULE = "proje_takip";
const ALLOWED = ["admin", "muhasebe1", "satis"];
const CAN_DELETE = ["admin", "muhasebe1"];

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

function toProject(row: any): Project {
  const rd = row.row_data || {};
  return {
    id: row.id,
    firm_name: rd.firm_name || "",
    contact_name: rd.contact_name || "",
    phone: rd.phone || "",
    date: rd.date || String(row.created_at || "").slice(0, 10),
    description: rd.description || "",
    location: rd.location || "",
    images: Array.isArray(rd.images) ? rd.images.filter((x: any) => typeof x === "string") : [],
    status: (PROJECT_STATUSES.includes(rd.status) ? rd.status : "Takipte") as ProjectStatus,
    notes: rd.notes || "",
    quotes: Array.isArray(rd.quotes) ? rd.quotes : [],
    created_by_name: rd.created_by_name || "",
    created_at: rd.created_at || row.created_at,
    updated_at: rd.updated_at || row.created_at,
  };
}

function revalidate(quoteId?: string) {
  try {
    revalidatePath("/proje-takip");
    revalidatePath("/teklifler");
    if (quoteId) revalidatePath(`/teklifler/${quoteId}`);
  } catch {}
}

async function loadRows(service: any, companyId: string) {
  const { data, error } = await service
    .from("camlica_firca_rows")
    .select("id, row_data, created_at")
    .eq("company_id", companyId)
    .eq("row_data->>_module", MODULE)
    .order("created_at", { ascending: false })
    .limit(5000);
  if (error) throw new Error(error.message);
  return (data || []) as any[];
}

export async function getProjects(): Promise<Project[]> {
  try {
    const { service, companyId, user, role } = await ctx();
    if (!user || !ALLOWED.includes(role)) return [];
    const rows = await loadRows(service, companyId);
    return rows.map(toProject);
  } catch (err) {
    console.error("getProjects error:", err);
    return [];
  }
}

/** Projelere bağlı tekliflerin güncel durumu */
export async function getQuotesLive(ids: string[]): Promise<QuoteLive[]> {
  try {
    if (!ids.length) return [];
    const { service, companyId, user } = await ctx();
    if (!user) return [];
    const { data } = await service
      .from("quotes")
      .select("id, quote_code, status, grand_total, customer_snapshot, created_at, deleted_at")
      .eq("company_id", companyId)
      .in("id", ids.slice(0, 1000));
    return ((data || []) as any[]).map((q) => ({
      id: q.id,
      quote_code: String(q.quote_code || "").trim(),
      status: q.status,
      grand_total: Number(q.grand_total) || 0,
      customer_name: q.customer_snapshot?.company_name || q.customer_snapshot?.contact_name || "",
      created_at: q.created_at,
      deleted: !!q.deleted_at,
    }));
  } catch {
    return [];
  }
}

export async function saveProject(input: {
  id?: string;
  firm_name: string;
  contact_name: string;
  phone: string;
  date: string;
  description: string;
  status?: ProjectStatus;
  notes?: string;
  location?: string;
  images?: string[];
}): Promise<{ success: boolean; project?: Project; error?: string }> {
  try {
    const { service, companyId, user, role, userName } = await ctx();
    if (!user || !ALLOWED.includes(role)) return { success: false, error: "Yetkiniz yok." };
    const firm = (input.firm_name || "").trim();
    if (!firm) return { success: false, error: "Firma adı zorunludur." };
    const now = new Date().toISOString();
    const status = input.status && PROJECT_STATUSES.includes(input.status) ? input.status : "Takipte";
    const fields = {
      firm_name: firm,
      contact_name: (input.contact_name || "").trim(),
      phone: (input.phone || "").trim(),
      date: input.date || now.slice(0, 10),
      description: (input.description || "").trim(),
      status,
      notes: (input.notes || "").trim(),
      location: (input.location || "").trim().slice(0, 500),
      images: Array.isArray(input.images) ? input.images.filter((u) => typeof u === "string" && /^https?:\/\//.test(u)).slice(0, 40) : [],
    };

    if (input.id) {
      const { data: existing } = await service
        .from("camlica_firca_rows")
        .select("id, row_data, created_at")
        .eq("id", input.id)
        .eq("company_id", companyId)
        .single();
      if (!existing || existing.row_data?._module !== MODULE) return { success: false, error: "Kayıt bulunamadı." };
      const row_data = { ...existing.row_data, ...fields, updated_at: now, updated_by_name: userName };
      const { data, error } = await service
        .from("camlica_firca_rows")
        .update({ row_data })
        .eq("id", input.id)
        .select("id, row_data, created_at")
        .single();
      if (error) return { success: false, error: error.message };
      revalidate();
      return { success: true, project: toProject(data) };
    }

    const row_data = { _module: MODULE, ...fields, quotes: [], created_by_name: userName, created_at: now, updated_at: now };
    const { data, error } = await service
      .from("camlica_firca_rows")
      .insert({ company_id: companyId, row_data })
      .select("id, row_data, created_at")
      .single();
    if (error) return { success: false, error: error.message };
    revalidate();
    return { success: true, project: toProject(data) };
  } catch (err: any) {
    return { success: false, error: err?.message || "Kaydedilemedi." };
  }
}

export async function deleteProject(id: string): Promise<{ success: boolean; error?: string }> {
  try {
    const { service, companyId, user, role } = await ctx();
    if (!user || !CAN_DELETE.includes(role)) return { success: false, error: "Silme yetkiniz yok." };
    const { data: existing } = await service.from("camlica_firca_rows").select("row_data").eq("id", id).eq("company_id", companyId).single();
    if (!existing || existing.row_data?._module !== MODULE) return { success: false, error: "Kayıt bulunamadı." };
    const { error } = await service.from("camlica_firca_rows").delete().eq("id", id).eq("company_id", companyId);
    if (error) return { success: false, error: error.message };
    revalidate();
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Silinemedi." };
  }
}

/** Kâğıt listedeki ilk kayıtları ekler (aynı firma adı zaten varsa atlanır). */
export async function importSeedProjects(): Promise<{ success: boolean; added?: number; error?: string }> {
  try {
    const { service, companyId, user, role, userName } = await ctx();
    if (!user || !ALLOWED.includes(role)) return { success: false, error: "Yetkiniz yok." };
    const rows = await loadRows(service, companyId);
    const existing = new Set(rows.map((r) => String(r.row_data?.firm_name || "").toLocaleLowerCase("tr-TR").trim()));
    const now = new Date().toISOString();
    const toInsert = SEED_PROJECTS.filter((s) => !existing.has(s.firm_name.toLocaleLowerCase("tr-TR").trim())).map((s) => ({
      company_id: companyId,
      row_data: { _module: MODULE, ...s, status: "Takipte", notes: "", location: "", images: [], quotes: [], created_by_name: userName, created_at: now, updated_at: now },
    }));
    if (toInsert.length) {
      const { error } = await service.from("camlica_firca_rows").insert(toInsert);
      if (error) return { success: false, error: error.message };
    }
    revalidate();
    return { success: true, added: toInsert.length };
  } catch (err: any) {
    return { success: false, error: err?.message || "İçe aktarılamadı." };
  }
}

/** Teklifin bağlı olduğu proje (varsa) */
export async function getProjectForQuote(quoteId: string): Promise<Project | null> {
  try {
    const { service, companyId, user } = await ctx();
    if (!user) return null;
    const rows = await loadRows(service, companyId);
    const row = rows.find((r) => Array.isArray(r.row_data?.quotes) && r.row_data.quotes.some((q: any) => q.quote_id === quoteId));
    return row ? toProject(row) : null;
  } catch {
    return null;
  }
}

/** Teklifi bir projeye atar. Teklif daha önce başka projedeyse oradan çıkarılır (bir teklif = bir proje). */
export async function assignQuoteToProject(
  projectId: string,
  quoteId: string
): Promise<{ success: boolean; project?: Project; error?: string }> {
  try {
    const { service, companyId, user, role, userName } = await ctx();
    if (!user || !ALLOWED.includes(role)) return { success: false, error: "Yetkiniz yok." };

    const { data: q } = await service
      .from("quotes")
      .select("id, quote_code, grand_total, customer_snapshot, company_id")
      .eq("id", quoteId)
      .single();
    if (!q || q.company_id !== companyId) return { success: false, error: "Teklif bulunamadı." };

    const rows = await loadRows(service, companyId);
    const target = rows.find((r) => r.id === projectId);
    if (!target) return { success: false, error: "Proje bulunamadı." };
    const now = new Date().toISOString();

    // Başka projelerden çıkar
    for (const r of rows) {
      if (r.id === projectId) continue;
      const list: ProjectQuoteLink[] = Array.isArray(r.row_data?.quotes) ? r.row_data.quotes : [];
      if (list.some((x) => x.quote_id === quoteId)) {
        await service
          .from("camlica_firca_rows")
          .update({ row_data: { ...r.row_data, quotes: list.filter((x) => x.quote_id !== quoteId), updated_at: now } })
          .eq("id", r.id);
      }
    }

    const link: ProjectQuoteLink = {
      quote_id: q.id,
      quote_code: String(q.quote_code || "").trim(),
      customer_name: q.customer_snapshot?.company_name || q.customer_snapshot?.contact_name || "",
      grand_total: Number(q.grand_total) || 0,
      assigned_by: userName,
      assigned_at: now,
    };
    const list: ProjectQuoteLink[] = (Array.isArray(target.row_data?.quotes) ? target.row_data.quotes : []).filter(
      (x: ProjectQuoteLink) => x.quote_id !== quoteId
    );
    const status = target.row_data?.status === "Takipte" || !target.row_data?.status ? "Teklif Verildi" : target.row_data.status;
    const row_data = { ...target.row_data, quotes: [link, ...list], status, updated_at: now };
    const { data, error } = await service
      .from("camlica_firca_rows")
      .update({ row_data })
      .eq("id", projectId)
      .select("id, row_data, created_at")
      .single();
    if (error) return { success: false, error: error.message };
    revalidate(quoteId);
    return { success: true, project: toProject(data) };
  } catch (err: any) {
    return { success: false, error: err?.message || "Atanamadı." };
  }
}

export async function unassignQuote(quoteId: string, projectId?: string): Promise<{ success: boolean; error?: string }> {
  try {
    const { service, companyId, user, role } = await ctx();
    if (!user || !ALLOWED.includes(role)) return { success: false, error: "Yetkiniz yok." };
    const rows = await loadRows(service, companyId);
    const now = new Date().toISOString();
    for (const r of rows) {
      if (projectId && r.id !== projectId) continue;
      const list: ProjectQuoteLink[] = Array.isArray(r.row_data?.quotes) ? r.row_data.quotes : [];
      if (list.some((x) => x.quote_id === quoteId)) {
        await service
          .from("camlica_firca_rows")
          .update({ row_data: { ...r.row_data, quotes: list.filter((x) => x.quote_id !== quoteId), updated_at: now } })
          .eq("id", r.id);
      }
    }
    revalidate(quoteId);
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Kaldırılamadı." };
  }
}
