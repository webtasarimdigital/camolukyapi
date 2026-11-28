import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { EditQuoteForm } from "./EditQuoteForm";

export default async function EditQuotePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: quoteData } = await supabase
    .from("quotes")
    .select("*, customer:customers(*), items:quote_items(*, product:products(stock_qty, brand, series_name, size, price_quality_1, price_quality_2, price_commercial))")
    .eq("id", id)
    .single();

  if (!quoteData) redirect("/teklifler");

  const quote = quoteData as any;
  if (quote.status === "converted_to_sale" || quote.deleted_at) {
    // Satışa dönmüş veya silinmiş teklif düzenlenemez
    redirect(`/teklifler/${id}`);
  }

  // Şirkete ait müşterileri çek
  const { data: profile } = await supabase
    .from("profiles")
    .select("company_id")
    .eq("id", user.id)
    .single();

  const companyId = (profile as any)?.company_id || quote.company_id;

  // Tüm aktif müşteriler (Supabase tek sorguda en fazla 1000 satır döndürür → sayfa sayfa çek).
  // NOT: customers tablosunda "deleted_at" sütunu yok; eski sorgu bu yüzden boş dönüyordu ("Listeden Seç (0)").
  const customers: any[] = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data: page, error } = await supabase
      .from("customers")
      .select("id, company_name, contact_name, phone, address, tax_office, tax_number, email, notes")
      .eq("company_id", companyId)
      .eq("is_active", true)
      .order("company_name", { ascending: true })
      .range(from, from + 999);
    if (error) {
      console.error("EditQuotePage customers error:", error);
      break;
    }
    customers.push(...((page || []) as any[]));
    if (!page || page.length < 1000) break;
  }

  // Teklifin mevcut müşterisi pasif olsa bile listede bulunsun
  if (quote.customer && quote.customer_id && !customers.some((c) => c.id === quote.customer_id)) {
    customers.unshift(quote.customer);
  }

  // İlk açılışta hızlı ürün seçimi için ilk 200 ürün (canlı arama ile tüm 4,371+ ürün aranabilir)
  const { data: productsData } = await supabase
    .from("products")
    .select("id, product_code, product_name, unit, stock_qty, min_stock_qty, default_sale_price, cost_price, price_quality_1, price_quality_2, price_commercial, series_name, size, product_group, brand")
    .eq("company_id", companyId)
    .eq("is_active", true)
    .is("deleted_at", null)
    .order("product_name", { ascending: true })
    .limit(200);

  const products = (productsData || []) as any[];

  return (
    <EditQuoteForm
      quote={quote}
      initialItems={quote.items || []}
      customers={customers}
      products={products}
    />
  );
}
