"use client";

import { useState } from "react";
import Link from "next/link";
import { formatCurrency } from "@/lib/formatters";
import type { Rent } from "@/lib/data/types";
import { Building2, ArrowUpRight, CheckCircle2, Clock, ExternalLink } from "lucide-react";

interface Props {
  rents: Rent[];
  partners: Array<{ id: string; name: string }>;
}

export function PartnerRentShareCard({ rents, partners }: Props) {
  const [statusFilter, setStatusFilter] = useState<"all" | "paid" | "unpaid">("all");
  const rentalIncomes = rents.filter((r) => r.type === "toplanan");
  const totalMonthlyIncome = rentalIncomes.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
  const perPartnerShare = partners.length > 0 ? totalMonthlyIncome / partners.length : 0;

  // Bu ayın tahsilat durumu: ödenmeyenlerin toplam (kalan) tutarı
  const thisPeriod = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" }).slice(0, 7);
  const paidThisMonth = (r: Rent) =>
    (r.payments || []).filter((p) => p.period === thisPeriod).reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const paidRents = rentalIncomes.filter((r) => r.status === "Ödendi");
  const unpaidRents = rentalIncomes.filter((r) => r.status !== "Ödendi");
  const unpaidTotal = unpaidRents.reduce((s, r) => s + Math.max(0, (Number(r.amount) || 0) - paidThisMonth(r)), 0);
  const paidTotal = paidRents.reduce((s, r) => s + (Number(r.amount) || 0), 0);

  return (
    <div className="bg-white rounded-2xl border border-border p-6 shadow-xs space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-purple-50 text-purple-700 flex items-center justify-center">
            <Building2 size={20} />
          </div>
          <div>
            <h3 className="font-bold text-base text-text">Sabit Kira Gelirleri & Ortak Dağılımı</h3>
            <p className="text-xs text-text-muted">Şirkete ait mülklerden toplanan aylık sabit kira gelirleri ve ortak payı</p>
          </div>
        </div>
        <Link
          href="/kiralar"
          className="text-xs font-semibold text-brand-navy hover:text-brand-gold flex items-center gap-1 transition"
        >
          Kira Modülüne Git <ExternalLink size={12} />
        </Link>
      </div>

      {/* Özet Kartları */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-purple-50/50 border border-purple-200/80 rounded-xl p-3.5">
          <span className="text-[11px] font-bold text-purple-800 uppercase tracking-wider block mb-1">
            Toplam Aylık Kira Geliri
          </span>
          <span className="text-xl font-black text-purple-900 font-mono">
            {formatCurrency(totalMonthlyIncome)}
          </span>
          <span className="text-[10px] text-purple-700 block mt-1">
            {rentalIncomes.length} adet kayıtlı kiracı mülkü
          </span>
        </div>

        <div className="bg-emerald-50/50 border border-emerald-200/80 rounded-xl p-3.5">
          <span className="text-[11px] font-bold text-emerald-800 uppercase tracking-wider block mb-1">
            Ortak Başına Düşen Pay (%50)
          </span>
          <span className="text-xl font-black text-emerald-900 font-mono">
            {formatCurrency(perPartnerShare)}
          </span>
          <span className="text-[10px] text-emerald-700 block mt-1">
            {partners.map((p) => p.name).join(" ve ")} için eşit paylaşım
          </span>
        </div>

        <div className="bg-surface border border-border rounded-xl p-3.5 flex flex-col justify-between">
          <span className="text-[11px] font-bold text-text-muted uppercase tracking-wider block mb-1">
            Tahsilat Durumu
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setStatusFilter(statusFilter === "paid" ? "all" : "paid")}
              title="Sadece ödenenleri listele"
              className={`text-xs font-bold px-2 py-0.5 rounded transition cursor-pointer ${
                statusFilter === "paid" ? "bg-emerald-600 text-white ring-2 ring-emerald-300" : "text-emerald-700 bg-emerald-100 hover:bg-emerald-200"
              }`}
            >
              {paidRents.length} Ödendi
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter(statusFilter === "unpaid" ? "all" : "unpaid")}
              title="Sadece bekleyenleri listele"
              className={`text-xs font-bold px-2 py-0.5 rounded transition cursor-pointer ${
                statusFilter === "unpaid" ? "bg-amber-500 text-white ring-2 ring-amber-300" : "text-amber-700 bg-amber-100 hover:bg-amber-200"
              }`}
            >
              {unpaidRents.length} Bekliyor
            </button>
            {statusFilter !== "all" && (
              <button type="button" onClick={() => setStatusFilter("all")} className="text-[10px] font-bold text-brand-navy underline cursor-pointer">
                Tümü
              </button>
            )}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <div>
              <span className="text-[10px] font-bold text-emerald-700 block">Ödenen</span>
              <span className="text-sm font-black text-emerald-800 font-mono">{formatCurrency(paidTotal)}</span>
            </div>
            <div>
              <span className="text-[10px] font-bold text-rose-700 block">Bekleyen (ödenmeyen)</span>
              <span className="text-sm font-black text-rose-700 font-mono">{formatCurrency(unpaidTotal)}</span>
            </div>
          </div>
          <span className="text-[10px] text-text-muted block mt-1">Bu ay tahsilatları · parça ödemeler düşülmüştür</span>
        </div>
      </div>

      {/* Mülk & Kiracı Listesi */}
      {statusFilter !== "all" && (
        <div className="flex items-center justify-between text-xs font-semibold rounded-lg px-3 py-1.5 bg-surface border border-border">
          <span>
            Filtre: <b>{statusFilter === "paid" ? "Ödenenler" : "Bekleyenler"}</b> ·{" "}
            {statusFilter === "paid" ? `${paidRents.length} mülk · ${formatCurrency(paidTotal)}` : `${unpaidRents.length} mülk · ${formatCurrency(unpaidTotal)} bekliyor`}
          </span>
          <button type="button" onClick={() => setStatusFilter("all")} className="text-brand-navy underline cursor-pointer">
            Filtreyi kaldır
          </button>
        </div>
      )}
      {rentalIncomes.length === 0 ? (
        <p className="text-xs text-text-muted text-center py-4 border border-dashed rounded-xl">
          Kayıtlı kira geliri bulunamadı. Kiralar sayfasından yeni sözleşme ekleyebilirsiniz.
        </p>
      ) : (
        <div className="overflow-x-auto border border-border rounded-xl">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface text-text-muted uppercase font-semibold">
              <tr>
                <th className="py-2.5 px-3">Mülk / Kira Başlığı</th>
                <th className="py-2.5 px-3">Kiracı / Muhatap</th>
                <th className="py-2.5 px-3">Ödeme Günü</th>
                <th className="py-2.5 px-3 text-right">Aylık Kira Bedeli</th>
                <th className="py-2.5 px-3 text-right">Ortak Başı Pay</th>
                <th className="py-2.5 px-3 text-center">Durum</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {(statusFilter === "paid" ? paidRents : statusFilter === "unpaid" ? unpaidRents : rentalIncomes).map((r) => {
                const partnerShare = partners.length > 0 ? r.amount / partners.length : r.amount;
                return (
                  <tr key={r.id} className="hover:bg-surface/50">
                    <td className="py-2.5 px-3 font-bold text-text">{r.title}</td>
                    <td className="py-2.5 px-3 text-text-muted">{r.counterpart_name}</td>
                    <td className="py-2.5 px-3 text-text-muted">Her ayın {r.payment_day}. günü</td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-text">
                      {formatCurrency(r.amount)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold text-emerald-700">
                      {formatCurrency(partnerShare)}
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          r.status === "Ödendi"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {r.status}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
