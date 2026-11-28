import { createClient } from "@supabase/supabase-js";
export * from "./types";
import {
  Shipment,
  PaymentFollowup,
  Transporter,
  Employee,
  EmployeeTransaction,
  Rent,
  RentPayment,
} from "./types";

const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL ||
  "https://jlxuvdhwbzaotrdlmwyl.supabase.co";

const SUPABASE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  "";

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});

// Fallback in-memory cache to ensure zero crash guarantee
const memFallback: Record<string, any[]> = {
  shipments: [],
  payment_followups: [],
  transporters: [],
  employees: [],
  rents: [],
};

// ──────────────────── SEVKİYAT İRTİBAT YARDIMCILARI ────────────────────
export function parseShipmentContact(preparationNotes: string | null | undefined): {
  contact_phone: string | null;
  contact_name: string | null;
  clean_notes: string;
} {
  if (!preparationNotes) return { contact_phone: null, contact_name: null, clean_notes: "" };

  const contactRegex = /\[(?:(?:İrtibat|Tel|Telefon):\s*([^|\]]*?))?(?:\s*\|\s*(?:Kişi|Yetkili):\s*([^\]]*?))?\]/i;
  const match = preparationNotes.match(contactRegex);

  if (match && (match[1] || match[2])) {
    const contact_phone = match[1]?.trim() || null;
    const contact_name = match[2]?.trim() || null;
    const clean_notes = preparationNotes.replace(contactRegex, "").trim();
    return { contact_phone, contact_name, clean_notes };
  }

  const altRegex = /\[(?:Kişi|Yetkili):\s*([^|\]]*?)(?:\s*\|\s*(?:İrtibat|Tel|Telefon):\s*([^\]]*?))?\]/i;
  const altMatch = preparationNotes.match(altRegex);
  if (altMatch && (altMatch[1] || altMatch[2])) {
    const contact_name = altMatch[1]?.trim() || null;
    const contact_phone = altMatch[2]?.trim() || null;
    const clean_notes = preparationNotes.replace(altRegex, "").trim();
    return { contact_phone, contact_name, clean_notes };
  }

  const phoneRegex = /(?:\+?90\s*|0)?5\d{2}[\s\.-]?\d{3}[\s\.-]?\d{2}[\s\.-]?\d{2}/;
  const phoneMatch = preparationNotes.match(phoneRegex);
  if (phoneMatch) {
    return {
      contact_phone: phoneMatch[0].trim(),
      contact_name: null,
      clean_notes: preparationNotes,
    };
  }

  return { contact_phone: null, contact_name: null, clean_notes: preparationNotes };
}

export function formatShipmentNotes(
  notes: string | null | undefined,
  contact_phone: string | null | undefined,
  contact_name: string | null | undefined
): string {
  const { clean_notes } = parseShipmentContact(notes || "");
  const phone = contact_phone?.trim();
  const name = contact_name?.trim();

  if (!phone && !name) return clean_notes;

  const tag = `[İrtibat: ${phone || ""} | Kişi: ${name || ""}]`;
  return clean_notes ? `${tag} ${clean_notes}` : tag;
}

// ──────────────────── SEVKİYAT ────────────────────
export async function getShipments(): Promise<Shipment[]> {
  try {
    const { data, error } = await supabase
      .from("shipments")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      console.error("getShipments error:", error);
      return memFallback.shipments as Shipment[];
    }

    // Müşteriler tablosundan eşleştirme desteği
    let custMap: Record<string, { phone: string | null; contact_name: string | null }> = {};
    try {
      const { data: custs } = await supabase
        .from("customers")
        .select("company_name, contact_name, phone");
      if (custs) {
        for (const c of custs) {
          if (c.company_name) {
            custMap[c.company_name.toLowerCase().trim()] = { phone: c.phone, contact_name: c.contact_name };
          }
          if (c.contact_name) {
            custMap[c.contact_name.toLowerCase().trim()] = { phone: c.phone, contact_name: c.contact_name };
          }
        }
      }
    } catch {}

    const mapped = (data || []).map((row: any) => {
      const parsed = parseShipmentContact(row.preparation_notes);
      const custMatch = custMap[row.customer_name?.toLowerCase().trim()];
      return {
        ...row,
        preparation_notes: parsed.clean_notes,
        contact_phone: parsed.contact_phone || custMatch?.phone || null,
        contact_name: parsed.contact_name || (custMatch?.contact_name !== row.customer_name ? custMatch?.contact_name : null) || null,
      } as Shipment;
    });

    memFallback.shipments = mapped;
    return mapped;
  } catch (err) {
    console.error("getShipments catch:", err);
    return memFallback.shipments as Shipment[];
  }
}

export async function saveShipment(
  data: Omit<Shipment, "id" | "created_at" | "updated_at"> & { id?: string }
): Promise<Shipment> {
  const now = new Date().toISOString();
  const shipmentDate = data.shipment_date || now.split("T")[0];
  const combinedNotes = formatShipmentNotes(
    data.preparation_notes,
    data.contact_phone,
    data.contact_name
  );

  if (data.id) {
    const { data: updated, error } = await supabase
      .from("shipments")
      .update({
        customer_name: data.customer_name,
        seller: data.seller,
        destination: data.destination,
        receipt_no: data.receipt_no,
        is_official: data.is_official,
        m2: data.m2,
        pallet_count: data.pallet_count,
        preparation_notes: combinedNotes,
        status: data.status,
        shipment_date: shipmentDate,
        shipment_time: data.shipment_time || null,
        vehicle_plate: data.vehicle_plate || null,
        driver_name: data.driver_name || null,
        photos: data.photos || [],
        updated_at: now,
      })
      .eq("id", data.id)
      .select()
      .single();

    if (!error && updated) {
      const parsed = parseShipmentContact(updated.preparation_notes);
      return {
        ...updated,
        preparation_notes: parsed.clean_notes,
        contact_phone: parsed.contact_phone || data.contact_phone || null,
        contact_name: parsed.contact_name || data.contact_name || null,
      } as Shipment;
    }
  }

  const { data: inserted, error } = await supabase
    .from("shipments")
    .insert({
      customer_name: data.customer_name,
      seller: data.seller,
      destination: data.destination,
      receipt_no: data.receipt_no,
      is_official: data.is_official,
      m2: data.m2,
      pallet_count: data.pallet_count,
      preparation_notes: combinedNotes,
      status: data.status,
      shipment_date: shipmentDate,
      shipment_time: data.shipment_time || null,
      vehicle_plate: data.vehicle_plate || null,
      driver_name: data.driver_name || null,
      photos: data.photos || [],
      created_by_name: data.created_by_name || "Admin",
      created_at: now,
      updated_at: now,
    })
    .select()
    .single();

  if (error || !inserted) {
    throw new Error(error?.message || "Sevkiyat kaydedilemedi");
  }
  const parsed = parseShipmentContact(inserted.preparation_notes);
  return {
    ...inserted,
    preparation_notes: parsed.clean_notes,
    contact_phone: parsed.contact_phone || data.contact_phone || null,
    contact_name: parsed.contact_name || data.contact_name || null,
  } as Shipment;
}

export async function updateShipmentStatus(
  id: string,
  status: Shipment["status"]
): Promise<Shipment | null> {
  try {
    const { data, error } = await supabase
      .from("shipments")
      .update({
        status,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select()
      .single();

    if (error || !data) {
      console.error("updateShipmentStatus error:", error);
      return null;
    }
    const parsed = parseShipmentContact(data.preparation_notes);
    return {
      ...data,
      preparation_notes: parsed.clean_notes,
      contact_phone: parsed.contact_phone,
      contact_name: parsed.contact_name,
    } as Shipment;
  } catch (err) {
    console.error("updateShipmentStatus catch:", err);
    return null;
  }
}

export async function deleteShipment(id: string): Promise<void> {
  await supabase.from("shipments").delete().eq("id", id);
}

// ──────────────────── ÖDEME TAKİBİ & VADELER ────────────────────
export async function getPaymentFollowups(): Promise<PaymentFollowup[]> {
  try {
    const { data, error } = await supabase
      .from("payment_followups")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      console.error("getPaymentFollowups error:", error);
      return memFallback.payment_followups as PaymentFollowup[];
    }
    memFallback.payment_followups = data || [];
    return (data || []) as PaymentFollowup[];
  } catch (err) {
    console.error("getPaymentFollowups catch:", err);
    return memFallback.payment_followups as PaymentFollowup[];
  }
}

export async function savePaymentFollowup(
  data: Omit<PaymentFollowup, "id" | "created_at" | "updated_at"> & { id?: string }
): Promise<PaymentFollowup> {
  const now = new Date().toISOString();
  if (data.id) {
    const { data: updated, error } = await supabase
      .from("payment_followups")
      .update({
        type: data.type,
        contact_date: data.contact_date,
        contact_name: data.contact_name,
        description: data.description,
        personnel: data.personnel,
        payment_method: data.payment_method,
        due_date: data.due_date,
        total_amount: data.total_amount,
        paid_amount: data.paid_amount,
        status: data.status,
        notes: data.notes,
        updated_at: now,
      })
      .eq("id", data.id)
      .select()
      .single();

    if (!error && updated) {
      return updated as PaymentFollowup;
    }
  }

  const { data: inserted, error } = await supabase
    .from("payment_followups")
    .insert({
      type: data.type,
      contact_date: data.contact_date,
      contact_name: data.contact_name,
      description: data.description,
      personnel: data.personnel,
      payment_method: data.payment_method,
      due_date: data.due_date,
      total_amount: data.total_amount,
      paid_amount: data.paid_amount,
      status: data.status,
      notes: data.notes,
      created_by_name: data.created_by_name || "Admin",
      created_at: now,
      updated_at: now,
    })
    .select()
    .single();

  if (error || !inserted) {
    throw new Error(error?.message || "Ödeme takibi kaydedilemedi");
  }
  return inserted as PaymentFollowup;
}

export async function deletePaymentFollowup(id: string): Promise<void> {
  await supabase.from("payment_followups").delete().eq("id", id);
}

// ──────────────────── NAKLİYELER ────────────────────
export function parseTransporterPaidDate(notes?: string | null): string | null {
  if (!notes) return null;
  const match = notes.match(/Ödeme:\s*([0-9]{2}\.[0-9]{2}\.[0-9]{4})/i);
  if (match && match[1]) {
    const [d, m, y] = match[1].split(".");
    return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  }
  const isoMatch = notes.match(/Ödeme:\s*([0-9]{4}-[0-9]{2}-[0-9]{2})/i);
  if (isoMatch && isoMatch[1]) return isoMatch[1];
  return null;
}

export function formatTransporterPaidNote(
  existingNotes: string | null | undefined,
  paidDateStr: string | null | undefined,
  status: string
): string {
  let cleanNotes = (existingNotes || "").replace(/Ödeme:\s*[^\s\n\r]+(\s*ÖDENDİ)?\s*(-)?\s*/gi, "").trim();
  if (status === "Ödendi") {
    const targetDate = paidDateStr || new Date().toISOString().split("T")[0];
    const parts = targetDate.split("-");
    const ddmmyyyy = parts.length === 3 && parts[0].length === 4 ? `${parts[2]}.${parts[1]}.${parts[0]}` : targetDate;
    const prefix = `Ödeme: ${ddmmyyyy} ÖDENDİ`;
    return cleanNotes ? `${prefix} - ${cleanNotes}` : prefix;
  }
  return cleanNotes;
}

export async function getTransporters(): Promise<Transporter[]> {
  try {
    const { data, error } = await supabase
      .from("transporters")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      console.error("getTransporters error:", error);
      return memFallback.transporters as Transporter[];
    }
    const formatted = (data || []).map((t: any) => ({
      ...t,
      paid_date: t.paid_date || parseTransporterPaidDate(t.notes),
    }));
    memFallback.transporters = formatted;
    return formatted as Transporter[];
  } catch (err) {
    console.error("getTransporters catch:", err);
    return memFallback.transporters as Transporter[];
  }
}

export async function saveTransporter(
  data: Omit<Transporter, "id" | "created_at"> & { id?: string; paid_date?: string | null }
): Promise<Transporter> {
  const now = new Date().toISOString();
  const formattedNotes = formatTransporterPaidNote(data.notes, data.paid_date, data.status);
  const paidDateValue = data.status === "Ödendi" ? (data.paid_date || parseTransporterPaidDate(formattedNotes) || now.split("T")[0]) : null;

  if (data.id) {
    const { data: updated, error } = await supabase
      .from("transporters")
      .update({
        transporter_name: data.transporter_name,
        transport_date: data.transport_date,
        amount: data.amount,
        iban: data.iban,
        status: data.status,
        notes: formattedNotes,
        due_date: data.due_date,
        invoice_no: data.invoice_no || null,
        document_url: data.document_url || null,
        documents: data.documents || [],
        updated_at: now,
      })
      .eq("id", data.id)
      .select()
      .single();

    if (!error && updated) {
      return {
        ...updated,
        paid_date: paidDateValue,
      } as Transporter;
    }
  }

  const { data: inserted, error } = await supabase
    .from("transporters")
    .insert({
      transporter_name: data.transporter_name,
      transport_date: data.transport_date,
      amount: data.amount,
      iban: data.iban,
      status: data.status,
      notes: formattedNotes,
      due_date: data.due_date,
      invoice_no: data.invoice_no || null,
      document_url: data.document_url || null,
      documents: data.documents || [],
      created_by_name: data.created_by_name || "Admin",
      created_at: now,
      updated_at: now,
    })
    .select()
    .single();

  if (error || !inserted) {
    throw new Error(error?.message || "Nakliye kaydı kaydedilemedi");
  }
  return {
    ...inserted,
    paid_date: paidDateValue,
  } as Transporter;
}

export async function saveTransportersBatch(
  items: Array<Omit<Transporter, "id" | "created_at">>
): Promise<Transporter[]> {
  const now = new Date().toISOString();
  const rows = items.map((item) => ({
    transporter_name: item.transporter_name,
    transport_date: item.transport_date,
    amount: item.amount,
    iban: item.iban,
    status: item.status || "Ödenmedi",
    notes: item.notes || "",
    due_date: item.due_date,
    invoice_no: item.invoice_no || null,
    document_url: item.document_url || null,
    documents: item.documents || [],
    created_by_name: item.created_by_name || "Excel İçe Aktarımı",
    created_at: now,
    updated_at: now,
  }));

  const { data, error } = await supabase
    .from("transporters")
    .insert(rows)
    .select();

  if (error) {
    throw new Error(error.message || "Toplu nakliye kaydı eklenemedi");
  }
  return (data || []) as Transporter[];
}

export async function deleteTransporter(id: string): Promise<void> {
  await supabase.from("transporters").delete().eq("id", id);
}

export async function deleteAllTransporters(): Promise<void> {
  const { error } = await supabase.from("transporters").delete().neq("id", "00000000-0000-0000-0000-000000000000");
  if (error) throw new Error(error.message);
  memFallback.transporters = [];
}

// ──────────────────── PERSONEL YÖNETİMİ ────────────────────
export function parseInsuranceStatus(notes: string | null | undefined, officialSalary?: number): "sigortali" | "sigortasiz" {
  if (notes && notes.includes("[SIGORTASIZ]")) return "sigortasiz";
  if (notes && notes.includes("[SIGORTALI]")) return "sigortali";
  return (Number(officialSalary) > 0) ? "sigortali" : "sigortasiz";
}

export function formatInsuranceNotes(notes: string | null | undefined, insuranceStatus: "sigortali" | "sigortasiz"): string {
  const clean = (notes || "").replace(/\[(SIGORTALI|SIGORTASIZ)\]\s*/gi, "").trim();
  const tag = insuranceStatus === "sigortasiz" ? "[SIGORTASIZ]" : "[SIGORTALI]";
  return clean ? `${tag} ${clean}` : tag;
}

export async function getEmployees(): Promise<Employee[]> {
  try {
    const { data, error } = await supabase
      .from("employees")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      console.error("getEmployees error:", error);
      return memFallback.employees as Employee[];
    }
    const formatted = (data || []).map((emp: any) => {
      const status = parseInsuranceStatus(emp.notes, emp.official_salary);
      return {
        ...emp,
        insurance_status: status,
        is_insured: status === "sigortali",
      };
    });
    memFallback.employees = formatted;
    return formatted as Employee[];
  } catch (err) {
    console.error("getEmployees catch:", err);
    return memFallback.employees as Employee[];
  }
}

export async function saveEmployee(
  data: Omit<Employee, "id" | "created_at"> & { id?: string }
): Promise<Employee> {
  const now = new Date().toISOString();
  const insuranceStatus = data.insurance_status || (data.is_insured === false ? "sigortasiz" : (data.is_insured ? "sigortali" : parseInsuranceStatus(data.notes, data.official_salary)));
  const formattedNotes = formatInsuranceNotes(data.notes, insuranceStatus);

  if (data.id) {
    const { data: updated, error } = await supabase
      .from("employees")
      .update({
        full_name: data.full_name,
        phone: data.phone,
        position: data.position,
        start_date: data.start_date,
        iban: data.iban || null,
        official_salary: data.official_salary ?? 0,
        unofficial_salary: data.unofficial_salary ?? 0,
        salary: data.salary,
        total_advances: data.total_advances,
        used_leave_days: data.used_leave_days,
        remaining_leave_days: data.remaining_leave_days,
        notes: formattedNotes,
        updated_at: now,
      })
      .eq("id", data.id)
      .select()
      .single();

    if (!error && updated) {
      return {
        ...updated,
        insurance_status: insuranceStatus,
        is_insured: insuranceStatus === "sigortali",
      } as Employee;
    }
  }

  const { data: inserted, error } = await supabase
    .from("employees")
    .insert({
      full_name: data.full_name,
      phone: data.phone,
      position: data.position,
      start_date: data.start_date,
      iban: data.iban || null,
      official_salary: data.official_salary ?? 0,
      unofficial_salary: data.unofficial_salary ?? 0,
      salary: data.salary,
      total_advances: data.total_advances,
      used_leave_days: data.used_leave_days,
      remaining_leave_days: data.remaining_leave_days,
      notes: formattedNotes,
      created_by_name: data.created_by_name || "Admin",
      created_at: now,
      updated_at: now,
    })
    .select()
    .single();

  if (error || !inserted) {
    throw new Error(error?.message || "Personel kaydı kaydedilemedi");
  }
  return {
    ...inserted,
    insurance_status: insuranceStatus,
    is_insured: insuranceStatus === "sigortali",
  } as Employee;
}

export async function deleteEmployee(id: string): Promise<void> {
  await supabase.from("employees").delete().eq("id", id);
}

// ──────────────────── PERSONEL DETAY HAREKETLERİ (AVANS & İZİN) ────────────────────
export async function getEmployeeTransactions(employeeId: string): Promise<EmployeeTransaction[]> {
  try {
    const { data, error } = await supabase
      .from("employee_transactions")
      .select("*")
      .eq("employee_id", employeeId)
      .order("transaction_date", { ascending: false });

    if (error) {
      console.error("getEmployeeTransactions error:", error);
      return [];
    }
    const formatted = (data || []).map((tx: any) => {
      let payment_source: "resmi" | "gayriresmi" | undefined = undefined;
      if (tx.type === "avans") {
        const desc = tx.description || "";
        if (desc.includes("[RESMİ]") || desc.includes("[RESMI]")) {
          payment_source = "resmi";
        } else if (desc.includes("[GAYRİRESMİ]") || desc.includes("[GAYRIRESMI]") || desc.includes("[ELDEN]")) {
          payment_source = "gayriresmi";
        } else {
          payment_source = "resmi";
        }
      }
      return {
        ...tx,
        payment_source,
      };
    });
    return formatted as EmployeeTransaction[];
  } catch (err) {
    console.error("getEmployeeTransactions catch:", err);
    return [];
  }
}

// Personelin toplam avans / izin alanlarını FARK (delta) ile günceller.
// Böylece elle girilmiş eski (tarihsiz) avans ve özel izin hakları korunur.
async function applyEmployeeDelta(employeeId: string, type: string | undefined, amountDelta: number, daysDelta: number) {
  if (type === "avans" && amountDelta !== 0) {
    const { data: emp } = await supabase.from("employees").select("total_advances").eq("id", employeeId).single();
    const total = Math.max(0, (Number((emp as any)?.total_advances) || 0) + amountDelta);
    await supabase.from("employees").update({ total_advances: Math.round(total * 100) / 100 }).eq("id", employeeId);
  } else if (type === "izin" && daysDelta !== 0) {
    const { data: emp } = await supabase
      .from("employees")
      .select("used_leave_days, remaining_leave_days")
      .eq("id", employeeId)
      .single();
    const used = Math.max(0, (Number((emp as any)?.used_leave_days) || 0) + daysDelta);
    // Kalan izin eksiye düşebilir (izin hakkı aşıldığında görülsün)
    const remaining = Math.round(((Number((emp as any)?.remaining_leave_days) || 0) - daysDelta) * 100) / 100;
    await supabase.from("employees").update({ used_leave_days: used, remaining_leave_days: remaining }).eq("id", employeeId);
  }
}

export async function saveEmployeeTransaction(data: {
  employee_id: string;
  type: "avans" | "izin" | "maas_odeme";
  transaction_date: string;
  amount?: number;
  days?: number;
  description?: string;
  payment_source?: "resmi" | "gayriresmi";
  created_by_name?: string;
}): Promise<EmployeeTransaction> {
  let finalDescription = data.description || "";
  if (data.type === "avans" && data.payment_source) {
    const cleanDesc = (data.description || "").replace(/^\[(RESMİ|RESMI|GAYRİRESMİ|GAYRIRESMI|ELDEN)\]\s*/i, "").trim();
    const tag = data.payment_source === "gayriresmi" ? "[GAYRİRESMİ]" : "[RESMİ]";
    finalDescription = cleanDesc ? `${tag} ${cleanDesc}` : tag;
  }

  const { data: inserted, error } = await supabase
    .from("employee_transactions")
    .insert({
      employee_id: data.employee_id,
      type: data.type,
      transaction_date: data.transaction_date,
      amount: data.amount ?? 0,
      days: data.days ?? 0,
      description: finalDescription || null,
      created_by_name: data.created_by_name || "Yetkili",
    })
    .select()
    .single();

  if (error || !inserted) {
    throw new Error(error?.message || "Hareket kaydedilemedi.");
  }

  // Personelin toplam avansını / iznini fark kadar güncelle
  await applyEmployeeDelta(data.employee_id, data.type, Number(data.amount ?? 0), Number(data.days ?? 0));

  return inserted as EmployeeTransaction;
}

export async function updateEmployeeTransaction(data: {
  id: string;
  employee_id: string;
  transaction_date: string;
  amount?: number;
  days?: number;
  description?: string;
  payment_source?: "resmi" | "gayriresmi";
}): Promise<EmployeeTransaction> {
  const { data: current } = await supabase
    .from("employee_transactions")
    .select("type, amount, days")
    .eq("id", data.id)
    .single();
  const type = (current as any)?.type as "avans" | "izin" | "maas_odeme" | undefined;
  const oldAmount = Number((current as any)?.amount) || 0;
  const oldDays = Number((current as any)?.days) || 0;

  let finalDescription = data.description || "";
  if (type === "avans" && data.payment_source) {
    const cleanDesc = finalDescription.replace(/^\[(RESMİ|RESMI|GAYRİRESMİ|GAYRIRESMI|ELDEN)\]\s*/i, "").trim();
    const tag = data.payment_source === "gayriresmi" ? "[GAYRİRESMİ]" : "[RESMİ]";
    finalDescription = cleanDesc ? `${tag} ${cleanDesc}` : tag;
  }

  const patch: Record<string, any> = {
    transaction_date: data.transaction_date,
    description: finalDescription || null,
  };
  if (data.amount !== undefined) patch.amount = data.amount;
  if (data.days !== undefined) patch.days = data.days;

  const { data: updated, error } = await supabase
    .from("employee_transactions")
    .update(patch)
    .eq("id", data.id)
    .select()
    .single();
  if (error || !updated) throw new Error(error?.message || "Hareket güncellenemedi.");

  await applyEmployeeDelta(
    data.employee_id,
    type,
    data.amount !== undefined ? Number(data.amount) - oldAmount : 0,
    data.days !== undefined ? Number(data.days) - oldDays : 0
  );

  return {
    ...(updated as any),
    payment_source: type === "avans" ? data.payment_source : undefined,
  } as EmployeeTransaction;
}

export async function deleteEmployeeTransaction(id: string, employeeId: string): Promise<void> {
  const { data: item } = await supabase
    .from("employee_transactions")
    .select("type, amount, days")
    .eq("id", id)
    .single();
  const { error } = await supabase.from("employee_transactions").delete().eq("id", id);
  if (error) throw new Error(error.message);
  await applyEmployeeDelta(
    employeeId,
    (item as any)?.type,
    -(Number((item as any)?.amount) || 0),
    -(Number((item as any)?.days) || 0)
  );
}

// ──────────────────── KİRALAR ────────────────────
export function parseRentNotes(rawNotes: string | null | undefined): { text: string; payments: RentPayment[] } {
  if (!rawNotes) return { text: "", payments: [] };
  try {
    if (rawNotes.startsWith("{") && rawNotes.includes('"payments"')) {
      const parsed = JSON.parse(rawNotes);
      return {
        text: parsed.text || "",
        payments: Array.isArray(parsed.payments) ? parsed.payments : [],
      };
    }
  } catch {}
  return { text: rawNotes, payments: [] };
}

export function serializeRentNotes(text: string, payments: RentPayment[]): string {
  return JSON.stringify({
    text: text || "",
    payments: payments || [],
  });
}

export async function getRents(): Promise<Rent[]> {
  try {
    const { data, error } = await supabase
      .from("rents")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      console.error("getRents error:", error);
      return memFallback.rents as Rent[];
    }
    
    const formatted = (data || []).map((r: any) => {
      const { text, payments } = parseRentNotes(r.notes);
      return {
        ...r,
        notes: text,
        payments,
      } as Rent;
    });

    memFallback.rents = formatted;
    return formatted;
  } catch (err) {
    console.error("getRents catch:", err);
    return memFallback.rents as Rent[];
  }
}

export async function saveRent(
  data: Omit<Rent, "id" | "created_at"> & { id?: string }
): Promise<Rent> {
  const now = new Date().toISOString();
  // Mevcut payments varsa koru
  const currentPayments = data.payments || [];
  const serializedNotes = serializeRentNotes(data.notes || "", currentPayments);

  if (data.id) {
    const { data: updated, error } = await supabase
      .from("rents")
      .update({
        type: data.type,
        title: data.title,
        counterpart_name: data.counterpart_name,
        amount: data.amount,
        payment_day: data.payment_day,
        payment_method: data.payment_method,
        status: data.status,
        notes: serializedNotes,
        updated_at: now,
      })
      .eq("id", data.id)
      .select()
      .single();

    if (!error && updated) {
      const { text, payments } = parseRentNotes(updated.notes);
      return { ...updated, notes: text, payments } as Rent;
    }
  }

  const { data: inserted, error } = await supabase
    .from("rents")
    .insert({
      type: data.type,
      title: data.title,
      counterpart_name: data.counterpart_name,
      amount: data.amount,
      payment_day: data.payment_day,
      payment_method: data.payment_method,
      status: data.status,
      notes: serializedNotes,
      created_by_name: data.created_by_name || "Admin",
      created_at: now,
      updated_at: now,
    })
    .select()
    .single();

  if (error || !inserted) {
    throw new Error(error?.message || "Kira kaydı kaydedilemedi");
  }
  const { text, payments } = parseRentNotes(inserted.notes);
  return { ...inserted, notes: text, payments } as Rent;
}

export async function deleteRent(id: string): Promise<void> {
  await supabase.from("rents").delete().eq("id", id);
}

export async function addRentPayment(
  rentId: string,
  paymentData: Omit<RentPayment, "id" | "created_at">
): Promise<Rent> {
  const { data: rent, error } = await supabase
    .from("rents")
    .select("*")
    .eq("id", rentId)
    .single();

  if (error || !rent) {
    throw new Error("Kira kaydı bulunamadı.");
  }

  const { text, payments } = parseRentNotes(rent.notes);
  const newPayment: RentPayment = {
    ...paymentData,
    id: `pay-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
    created_at: new Date().toISOString(),
  };

  const updatedPayments = [newPayment, ...payments];
  const newNotes = serializeRentNotes(text, updatedPayments);

  const { data: updated, error: updateErr } = await supabase
    .from("rents")
    .update({
      notes: newNotes,
      updated_at: new Date().toISOString(),
    })
    .eq("id", rentId)
    .select()
    .single();

  if (updateErr || !updated) {
    throw new Error("Parça ödeme kaydedilemedi.");
  }

  return { ...updated, notes: text, payments: updatedPayments } as Rent;
}

export async function deleteRentPayment(
  rentId: string,
  paymentId: string
): Promise<Rent> {
  const { data: rent, error } = await supabase
    .from("rents")
    .select("*")
    .eq("id", rentId)
    .single();

  if (error || !rent) {
    throw new Error("Kira kaydı bulunamadı.");
  }

  const { text, payments } = parseRentNotes(rent.notes);
  const updatedPayments = payments.filter((p) => p.id !== paymentId);
  const newNotes = serializeRentNotes(text, updatedPayments);

  const { data: updated, error: updateErr } = await supabase
    .from("rents")
    .update({
      notes: newNotes,
      updated_at: new Date().toISOString(),
    })
    .eq("id", rentId)
    .select()
    .single();

  if (updateErr || !updated) {
    throw new Error("Parça ödeme silinemedi.");
  }

  return { ...updated, notes: text, payments: updatedPayments } as Rent;
}
