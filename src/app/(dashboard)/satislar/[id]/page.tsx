import { createClient } from "@/lib/supabase/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { formatCurrency } from "@/lib/formatters";
import Link from "next/link";
import { 
  ArrowLeft, 
  Calendar, 
  User, 
  CheckCircle2, 
  Clock, 
  AlertCircle,
  Building2,
  ReceiptText,
  CreditCard,
  Phone,
  MapPin
} from "lucide-react";
import { SaleDetailActions } from "./SaleDetailActions";
import { getSaleProcurementItems } from "@/app/(dashboard)/tedarik/actions";
import SaleItemsTable from "./SaleItemsTable";

export default async function SaleDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) redirect("/login");

  const { data: userProfile } = await supabase.from("profiles").select("role").eq("id", userData.user.id).single();
  const cookieStore = await cookies();
  const cookieRole = cookieStore.get("app_active_role")?.value;
  const isActualAdmin = (userProfile as any)?.role === "admin";
  const activeRole = isActualAdmin ? (cookieRole || "admin") : (userProfile as any)?.role;

  const { data: saleData } = await supabase
    .from("sales")
    .select("*, customer:customers(*), items:sale_items(*)")
    .eq("id", id)
    .single();

  if (!saleData) {
    return (
      <div className="p-8 text-center bg-white rounded-2xl border border-border">
        <h2 className="text-lg font-bold text-text">Satış Bulunamadı</h2>
        <Link href="/satislar" className="text-xs text-brand-navy hover:underline mt-2 inline-block">
          ← Satış Listesine Dön
        </Link>
      </div>
    );
  }

  const sale = saleData as any;
  const items = sale.items || [];

  let saleCreatorName = "Yetkili";
  const creatorFromNotes = sale.notes?.match(/\[İşlem Yapan:\s*([^\]]+)\]/)?.[1];
  if (sale.created_by) {
    const { data: scp } = await supabase
      .from("profiles")
      .select("full_name")
      .eq("id", sale.created_by)
      .single();
    const profileData = scp as { full_name: string | null } | null;
    if (profileData?.full_name) saleCreatorName = profileData.full_name;
  }
  if (saleCreatorName === "Yetkili" && creatorFromNotes) {
    saleCreatorName = creatorFromNotes;
  }

  // Fetch payments for this sale
  const { data: paymentsData } = await supabase
    .from("payments")
    .select("*")
    .eq("sale_id", id)
    .order("payment_date", { ascending: false });

  const payments = paymentsData || [];
  let procurementRecords: any[] = [];
  try {
    procurementRecords = await getSaleProcurementItems(id);
  } catch (err) {
    console.error("SaleDetailPage getSaleProcurementItems error:", err);
  }

  const customerName = sale.customer_snapshot?.company_name || sale.customer?.company_name || sale.customer_snapshot?.contact_name || sale.customer?.contact_name || "Perakende Müşteri";
  const customerPhone = sale.customer_snapshot?.phone || sale.customer?.phone || "-";
  const customerAddress = sale.customer_snapshot?.address || sale.customer?.address || "-";

  const statusBadges: Record<string, { label: string; cls: string }> = {
    draft: { label: "Taslak", cls: "bg-gray-100 text-gray-700 border-gray-200" },
    completed: { label: "Tamamlandı", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
    cancelled: { label: "İptal Edildi", cls: "bg-rose-50 text-rose-700 border-rose-200" },
  };

  const paymentBadges: Record<string, { label: string; cls: string }> = {
    paid: { label: "Tamamı Ödendi", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
    partial: { label: "Kısmi Tahsilat", cls: "bg-amber-50 text-amber-700 border-amber-200" },
    unpaid: { label: "Ödenmedi (Açık Hesap)", cls: "bg-rose-50 text-rose-700 border-rose-200" },
  };

  const currentStatus = statusBadges[sale.status] || { label: sale.status, cls: "bg-gray-100 text-gray-700" };
  const currentPayment = paymentBadges[sale.payment_status] || { label: sale.payment_status, cls: "bg-gray-100 text-gray-700" };

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-16">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link
            href="/satislar"
            className="inline-flex items-center gap-1.5 text-xs text-text-muted hover:text-text mb-1"
          >
            <ArrowLeft size={14} /> Satış Listesine Dön
          </Link>
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-black text-text font-mono">
              {sale.sale_code}
            </h1>
            <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${currentStatus.cls}`}>
              {currentStatus.label}
            </span>
            <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${currentPayment.cls}`}>
              {currentPayment.label}
            </span>
          </div>
          <p className="text-xs text-text-muted mt-1 flex items-center gap-1.5">
            <span>İşlemi Yapan / Temsilci:</span>
            <strong className="text-brand-navy font-bold inline-flex items-center gap-1 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
              <User size={12} />
              {saleCreatorName}
            </strong>
            <span>• Satış Tarihi: {new Date(sale.sale_date || sale.created_at).toLocaleDateString("tr-TR")}</span>
          </p>
        </div>

        {/* Detail Actions Component */}
        <SaleDetailActions
          saleId={sale.id}
          saleCode={sale.sale_code}
          status={sale.status}
          remainingAmount={sale.remaining_amount || 0}
          userRole={activeRole}
        />
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-border shadow-xs">
          <span className="text-xs font-semibold text-text-muted block mb-1">Genel Toplam (KDV Dahil)</span>
          <span className="text-2xl font-black text-text tabular-nums">{formatCurrency(sale.grand_total)}</span>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-border shadow-xs">
          <span className="text-xs font-semibold text-emerald-600 block mb-1">Tahsil Edilen Tutar</span>
          <span className="text-2xl font-black text-emerald-700 tabular-nums">{formatCurrency(sale.paid_amount || 0)}</span>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-border shadow-xs">
          <span className="text-xs font-semibold text-rose-600 block mb-1">Kalan Alacak / Bakiye</span>
          <span className="text-2xl font-black text-rose-700 tabular-nums">{formatCurrency(sale.remaining_amount || 0)}</span>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-border shadow-xs">
          <span className="text-xs font-semibold text-text-muted block mb-1">Ödeme Vadesi</span>
          {sale.due_date ? (
            (() => {
              const today = new Date().toISOString().split("T")[0];
              const isPaid = sale.payment_status === "paid" || (sale.remaining_amount || 0) <= 0;
              const isOverdue = !isPaid && sale.due_date < today;
              const isToday = !isPaid && sale.due_date === today;
              const diffTime = new Date(sale.due_date).getTime() - new Date(today).getTime();
              const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

              return (
                <div>
                  <span className="text-xl font-black text-text font-mono block">
                    {new Date(sale.due_date).toLocaleDateString("tr-TR")}
                  </span>
                  <span className={`inline-flex items-center gap-1 mt-1 text-[11px] font-bold px-2 py-0.5 rounded-md ${
                    isPaid 
                      ? "bg-emerald-50 text-emerald-700 border border-emerald-200" 
                      : isOverdue 
                      ? "bg-rose-50 text-rose-700 border border-rose-200" 
                      : isToday 
                      ? "bg-amber-50 text-amber-700 border border-amber-200 animate-pulse" 
                      : "bg-blue-50 text-blue-700 border border-blue-200"
                  }`}>
                    {isPaid 
                      ? "✓ Tahsil Edildi" 
                      : isOverdue 
                      ? `⚠️ ${Math.abs(diffDays)} Gün Gecikti` 
                      : isToday 
                      ? "🔔 Bugün Vade Günü" 
                      : `⏳ ${diffDays} Gün Kaldı`}
                  </span>
                </div>
              );
            })()
          ) : (
            <div>
              <span className="text-lg font-bold text-text-muted">Peşin / Vadesiz</span>
              <span className="text-xs text-text-muted block mt-1">Vade tarihi girilmemiş</span>
            </div>
          )}
        </div>
      </div>

      {/* Customer Info Card */}
      <div className="bg-white p-6 rounded-2xl border border-border shadow-xs">
        <h3 className="text-sm font-bold text-text flex items-center gap-2 border-b border-border pb-3 mb-3">
          <Building2 size={16} className="text-brand-navy" />
          Müşteri Bilgileri
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div>
            <span className="text-text-muted block">Müşteri / Ünvan:</span>
            <span className="font-bold text-text text-sm">{customerName}</span>
          </div>
          <div>
            <span className="text-text-muted block">Telefon:</span>
            <span className="font-medium text-text flex items-center gap-1 mt-0.5"><Phone size={12} /> {customerPhone}</span>
          </div>
          <div>
            <span className="text-text-muted block">Adres:</span>
            <span className="font-medium text-text flex items-center gap-1 mt-0.5"><MapPin size={12} /> {customerAddress}</span>
          </div>
        </div>
      </div>

      {/* Items Table & Procurement */}
      <SaleItemsTable
        items={items}
        saleId={sale.id}
        saleCode={sale.sale_code}
        customerId={sale.customer_id}
        customerName={customerName}
        customerPhone={customerPhone !== "-" ? customerPhone : undefined}
        initialProcurementRecords={procurementRecords || []}
        saleTotals={{
          subtotal: sale.subtotal,
          discount_total: sale.discount_total || 0,
          net_total: sale.net_total,
          vat_rate: sale.vat_rate,
          vat_total: sale.vat_total,
          grand_total: sale.grand_total,
        }}
      />

      {/* Payments History */}
      <div className="bg-white rounded-2xl border border-border shadow-xs p-6 space-y-3">
        <h3 className="text-sm font-bold text-text flex items-center gap-2 border-b border-border pb-3">
          <CreditCard size={16} className="text-emerald-600" />
          Tahsilat Geçmişi ({payments.length} İşlem)
        </h3>

        {payments.length === 0 ? (
          <p className="text-xs text-text-muted py-2">Bu satış için henüz bir tahsilat kaydı girilmedi.</p>
        ) : (
          <div className="divide-y divide-border text-xs">
            {payments.map((pay: any) => (
              <div key={pay.id} className="py-2.5 flex items-center justify-between">
                <div>
                  <span className="font-bold text-text">{formatCurrency(pay.amount)}</span>
                  <span className="text-text-muted ml-2">({pay.payment_method?.toUpperCase()})</span>
                  {pay.notes && <span className="text-text-muted ml-2 italic">— {pay.notes}</span>}
                </div>
                <div className="text-text-muted">
                  {new Date(pay.payment_date || pay.created_at).toLocaleDateString("tr-TR")}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {sale.notes && (
        <div className="bg-surface/50 border border-border rounded-2xl p-4 text-xs text-text-muted">
          <strong className="text-text block mb-1">Satış Notu:</strong>
          {sale.notes}
        </div>
      )}
    </div>
  );
}
