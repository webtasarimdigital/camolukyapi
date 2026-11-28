"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import * as XLSX from "xlsx";
import {
  Building2,
  Plus,
  Search,
  Edit3,
  Trash2,
  Phone,
  MessageSquare,
  ChevronDown,
  ChevronRight,
  FileText,
  Download,
  Loader2,
  X,
  Check,
  MapPin,
  ArrowRight,
  Camera,
  ImagePlus,
  LocateFixed,
  ChevronLeft,
} from "lucide-react";
import { formatCurrency } from "@/lib/formatters";
import { uploadMultipleToStorage } from "@/lib/storage-upload";
import { DestinationLink, DestinationPreview } from "@/components/ui/DestinationLink";
import {
  PROJECT_STATUSES,
  PROJECT_STATUS_META,
  QUOTE_STATUS_LABELS,
  type Project,
  type ProjectStatus,
  type QuoteLive,
} from "./types";
import { saveProject, deleteProject, importSeedProjects, unassignQuote } from "./actions";

function trDate(iso: string) {
  if (!iso) return "-";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}.${m}.${y}`;
}
function todayIso() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
}
const waLink = (phone: string) => `https://wa.me/${phone.replace(/\D/g, "").replace(/^0/, "90")}`;

type FormState = {
  id?: string;
  firm_name: string;
  contact_name: string;
  phone: string;
  date: string;
  description: string;
  status: ProjectStatus;
  notes: string;
  location: string;
  images: string[];
};
const emptyForm = (): FormState => ({
  firm_name: "",
  contact_name: "",
  phone: "",
  date: todayIso(),
  description: "",
  status: "Takipte",
  notes: "",
  location: "",
  images: [],
});

interface Props {
  initialProjects: Project[];
  quotesLive: QuoteLive[];
  canDelete: boolean;
}

export function ProjeTakipClient({ initialProjects, quotesLive, canDelete }: Props) {
  const [projects, setProjects] = useState<Project[]>(initialProjects);
  useEffect(() => setProjects(initialProjects), [initialProjects]);
  const liveMap = useMemo(() => new Map(quotesLive.map((q) => [q.id, q])), [quotesLive]);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<ProjectStatus | "all">("all");
  const [sortBy, setSortBy] = useState<"date_desc" | "date_asc" | "name">("date_desc");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [form, setForm] = useState<FormState | null>(null);
  const [isPending, startTransition] = useTransition();
  const [uploading, setUploading] = useState(false);
  const [locating, setLocating] = useState(false);
  const [gallery, setGallery] = useState<{ images: string[]; index: number; title: string } | null>(null);

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files: File[] = Array.from<File>(e.target.files ?? []).filter((f: File) => f.type.startsWith("image/"));
    e.target.value = "";
    if (!files.length || !form) return;
    setUploading(true);
    const folder = `proje-takip/${todayIso().slice(0, 7)}`;
    const { urls, errors } = await uploadMultipleToStorage("shipment-photos", files, folder, 15);
    setUploading(false);
    if (errors.length) toast.error(`${errors.length} görsel yüklenemedi: ${errors[0]}`);
    if (urls.length) {
      setForm((f) => (f ? { ...f, images: [...f.images, ...urls] } : f));
      toast.success(`${urls.length} görsel eklendi. Kaydetmeyi unutmayın.`);
    }
  }

  function handleLocate() {
    if (!navigator.geolocation) return toast.error("Tarayıcınız konum almayı desteklemiyor.");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const v = `${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`;
        setForm((f) => (f ? { ...f, location: v } : f));
        toast.success("Bulunduğunuz konum eklendi.");
      },
      (err) => {
        setLocating(false);
        toast.error(err.code === 1 ? "Konum izni verilmedi. Tarayıcı ayarlarından izin verin." : "Konum alınamadı.");
      },
      { enableHighAccuracy: true, timeout: 15000 }
    );
  }

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: projects.length };
    for (const s of PROJECT_STATUSES) c[s] = 0;
    for (const p of projects) c[p.status]++;
    return c;
  }, [projects]);

  const visible = useMemo(() => {
    const q = search.trim().toLocaleLowerCase("tr-TR");
    let list = projects.filter((p) => statusFilter === "all" || p.status === statusFilter);
    if (q)
      list = list.filter((p) =>
        [p.firm_name, p.contact_name, p.phone, p.description, p.location, p.notes, ...p.quotes.map((x) => x.quote_code)]
          .join(" ")
          .toLocaleLowerCase("tr-TR")
          .includes(q)
      );
    return [...list].sort((a, b) => {
      if (sortBy === "name") return a.firm_name.localeCompare(b.firm_name, "tr");
      if (sortBy === "date_asc") return a.date < b.date ? -1 : 1;
      return a.date < b.date ? 1 : -1;
    });
  }, [projects, search, statusFilter, sortBy]);

  const totalQuoted = useMemo(
    () => projects.reduce((s, p) => s + p.quotes.reduce((t, x) => t + (liveMap.get(x.quote_id)?.grand_total ?? x.grand_total ?? 0), 0), 0),
    [projects, liveMap]
  );

  function handleSave() {
    if (!form) return;
    if (!form.firm_name.trim()) return toast.error("Firma adı zorunludur.");
    startTransition(async () => {
      const res = await saveProject(form);
      if (res.success && res.project) {
        setProjects((prev) => {
          const i = prev.findIndex((p) => p.id === res.project!.id);
          if (i >= 0) {
            const next = [...prev];
            next[i] = res.project!;
            return next;
          }
          return [res.project!, ...prev];
        });
        toast.success(form.id ? "Firma güncellendi." : "Firma proje takibine eklendi.");
        setForm(null);
      } else toast.error(res.error || "Kaydedilemedi.");
    });
  }

  function handleStatus(p: Project, status: ProjectStatus) {
    setProjects((prev) => prev.map((x) => (x.id === p.id ? { ...x, status } : x)));
    startTransition(async () => {
      const res = await saveProject({ ...p, status });
      if (!res.success) {
        setProjects((prev) => prev.map((x) => (x.id === p.id ? p : x)));
        toast.error(res.error || "Güncellenemedi.");
      }
    });
  }

  function handleDelete(p: Project) {
    if (!confirm(`"${p.firm_name}" proje takibinden silinsin mi? Bağlı teklifler silinmez, sadece bağlantı kalkar.`)) return;
    startTransition(async () => {
      const res = await deleteProject(p.id);
      if (res.success) {
        setProjects((prev) => prev.filter((x) => x.id !== p.id));
        toast.success("Silindi.");
      } else toast.error(res.error || "Silinemedi.");
    });
  }

  function handleUnassign(p: Project, quoteId: string) {
    if (!confirm("Teklif bu firmadan çıkarılsın mı?")) return;
    startTransition(async () => {
      const res = await unassignQuote(quoteId, p.id);
      if (res.success) {
        setProjects((prev) => prev.map((x) => (x.id === p.id ? { ...x, quotes: x.quotes.filter((q) => q.quote_id !== quoteId) } : x)));
        toast.success("Teklif bağlantısı kaldırıldı.");
      } else toast.error(res.error || "Kaldırılamadı.");
    });
  }

  function handleImportSeed() {
    if (!confirm("Kâğıt listedeki 7 firma (HC İnşaat, Koza İnşaat, İmar İnşaat, Mefa Yapı, YS Uçar Yapı, İkizel Yapı) eklensin mi? Zaten var olanlar atlanır.")) return;
    startTransition(async () => {
      const res = await importSeedProjects();
      if (res.success) {
        toast.success(`${res.added} firma eklendi.`);
        window.location.reload();
      } else toast.error(res.error || "Eklenemedi.");
    });
  }

  function handleExport() {
    const rows = visible.map((p, i) => ({
      "Sıra": i + 1,
      "İnşaat Firma Adı / Ünvanı": p.firm_name,
      "Yetkili": p.contact_name,
      "İletişim": p.phone,
      "Tarih": trDate(p.date),
      "Açıklama": p.description,
      "Konum": p.location,
      "Görsel Sayısı": p.images.length,
      "Durum": p.status,
      "Teklif Sayısı": p.quotes.length,
      "Teklifler": p.quotes.map((q) => q.quote_code).join(", "),
      "Toplam Teklif (₺)": p.quotes.reduce((t, x) => t + (liveMap.get(x.quote_id)?.grand_total ?? x.grand_total ?? 0), 0),
      "Not": p.notes,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    ws["!cols"] = [{ wch: 5 }, { wch: 32 }, { wch: 16 }, { wch: 16 }, { wch: 11 }, { wch: 26 }, { wch: 14 }, { wch: 8 }, { wch: 30 }, { wch: 16 }, { wch: 30 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Proje_Takip");
    XLSX.writeFile(wb, `Proje_Takip_${todayIso()}.xlsx`);
  }

  const inputCls = "w-full text-xs border border-border rounded-lg px-2.5 py-2 bg-white outline-none focus:border-brand-navy";

  return (
    <div className="space-y-5">
      {/* Başlık */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-text flex items-center gap-2">
            <Building2 className="text-brand-navy" size={24} /> Proje Takip
          </h1>
          <p className="text-xs text-text-muted mt-0.5">
            İnşaat firmaları, yetkililer, şantiyeler ve bu firmalara verilen teklifler tek listede
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {projects.length === 0 && (
            <button
              onClick={handleImportSeed}
              disabled={isPending}
              className="flex items-center gap-1.5 bg-white border border-brand-gold text-amber-800 hover:bg-amber-50 px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer"
            >
              📋 Kâğıttaki 7 firmayı ekle
            </button>
          )}
          <button
            onClick={handleExport}
            className="flex items-center gap-1.5 bg-surface hover:bg-neutral-100 text-text border border-border px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer"
          >
            <Download size={15} /> Excel
          </button>
          <button
            onClick={() => setForm(emptyForm())}
            className="flex items-center gap-1.5 bg-brand-gold hover:bg-brand-gold-light text-brand-navy px-4 py-2 rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
          >
            <Plus size={16} /> Yeni Firma / Proje
          </button>
        </div>
      </div>

      {/* Özet */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-brand-navy text-white rounded-2xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-brand-gold font-bold">Toplam Firma</div>
          <div className="text-2xl font-black mt-1">{projects.length}</div>
        </div>
        <div className="bg-white border border-border rounded-2xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-blue-700 font-bold">Teklif Verilen</div>
          <div className="text-2xl font-black mt-1 text-blue-700">{projects.filter((p) => p.quotes.length > 0).length}</div>
        </div>
        <div className="bg-white border border-border rounded-2xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-emerald-700 font-bold">Kazanılan</div>
          <div className="text-2xl font-black mt-1 text-emerald-700">{counts["Kazanıldı"] || 0}</div>
        </div>
        <div className="bg-white border border-border rounded-2xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-text-muted font-bold">Toplam Teklif Tutarı</div>
          <div className="text-lg font-black mt-1 text-text tabular-nums">{formatCurrency(totalQuoted)}</div>
        </div>
      </div>

      {/* Filtreler */}
      <div className="bg-white border border-border rounded-2xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(["all", ...PROJECT_STATUSES] as const).map((s) => (
            <button
              key={s}
              onClick={() => setStatusFilter(s)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition cursor-pointer ${
                statusFilter === s ? "bg-brand-navy text-white border-brand-navy" : "bg-white text-text-muted border-border hover:bg-surface"
              }`}
            >
              {s === "all" ? "Tümü" : s} <span className="opacity-70">{counts[s] || 0}</span>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="text-xs border border-border rounded-lg px-2.5 py-1.5 bg-white outline-none font-semibold"
          >
            <option value="date_desc">Tarih (Yeni → Eski)</option>
            <option value="date_asc">Tarih (Eski → Yeni)</option>
            <option value="name">Firma Adı (A → Z)</option>
          </select>
          <div className="relative">
            <Search size={13} className="absolute left-2 top-1/2 -translate-y-1/2 text-text-muted" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Firma, yetkili, telefon, semt, teklif no..."
              className="text-xs border border-border rounded-lg pl-7 pr-2.5 py-1.5 bg-white outline-none w-60"
            />
          </div>
        </div>
      </div>

      {/* Tablo (kâğıttaki sütunlar) */}
      <div className="bg-white border border-border rounded-2xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-brand-navy text-white uppercase text-[10px] tracking-wide">
              <tr>
                <th className="py-3 px-3 text-center w-10">#</th>
                <th className="py-3 px-3 text-left min-w-[220px]">İnşaat Firma Adı / Ünvanı</th>
                <th className="py-3 px-3 text-left">Yetkili</th>
                <th className="py-3 px-3 text-left">İletişim</th>
                <th className="py-3 px-3 text-left">Tarih</th>
                <th className="py-3 px-3 text-left min-w-[180px]">Açıklama / Konum</th>
                <th className="py-3 px-3 text-left">Görseller</th>
                <th className="py-3 px-3 text-left">Durum</th>
                <th className="py-3 px-3 text-left">Teklifler</th>
                <th className="py-3 px-3 text-center w-20">İşlem</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {visible.length === 0 && (
                <tr>
                  <td colSpan={10} className="py-14 text-center text-text-muted">
                    <Building2 size={30} className="mx-auto opacity-30 mb-2" />
                    {projects.length === 0 ? "Henüz firma eklenmedi." : "Filtreye uyan firma yok."}
                  </td>
                </tr>
              )}
              {visible.map((p, i) => {
                const open = !!expanded[p.id];
                const total = p.quotes.reduce((t, x) => t + (liveMap.get(x.quote_id)?.grand_total ?? x.grand_total ?? 0), 0);
                return (
                  <FragmentRow key={p.id}>
                    <tr className="hover:bg-surface/60 align-top">
                      <td className="py-3 px-3 text-center font-mono text-text-muted">{i + 1}</td>
                      <td className="py-3 px-3">
                        <div className="font-black text-text text-[13px]">{p.firm_name}</div>
                        {p.notes && <div className="text-[10px] text-text-muted mt-0.5 line-clamp-2">{p.notes}</div>}
                      </td>
                      <td className="py-3 px-3 font-semibold text-text">{p.contact_name || "-"}</td>
                      <td className="py-3 px-3">
                        {p.phone ? (
                          <div className="flex items-center gap-1">
                            <a href={`tel:${p.phone.replace(/\s+/g, "")}`} className="font-mono font-semibold text-brand-navy hover:underline whitespace-nowrap flex items-center gap-1">
                              <Phone size={11} /> {p.phone}
                            </a>
                            <a href={waLink(p.phone)} target="_blank" rel="noopener noreferrer" className="p-1 rounded bg-green-500 text-white hover:bg-green-600" title="WhatsApp">
                              <MessageSquare size={11} />
                            </a>
                          </div>
                        ) : (
                          "-"
                        )}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">{trDate(p.date)}</td>
                      <td className="py-3 px-3 max-w-[260px]">
                        {p.description && <div className="text-text">{p.description}</div>}
                        {p.location ? (
                          <div className="mt-1">
                            <DestinationLink destination={p.location} />
                          </div>
                        ) : (
                          !p.description && "-"
                        )}
                      </td>
                      <td className="py-3 px-3">
                        {p.images.length > 0 ? (
                          <button
                            onClick={() => setGallery({ images: p.images, index: 0, title: p.firm_name })}
                            className="flex items-center -space-x-2 cursor-pointer group"
                            title="Görselleri aç"
                          >
                            {p.images.slice(0, 3).map((u, k) => (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img key={k} src={u} alt="" className="w-9 h-9 rounded-lg object-cover border-2 border-white shadow-xs group-hover:scale-105 transition" />
                            ))}
                            {p.images.length > 3 && (
                              <span className="w-9 h-9 rounded-lg bg-brand-navy text-white text-[10px] font-black flex items-center justify-center border-2 border-white">
                                +{p.images.length - 3}
                              </span>
                            )}
                          </button>
                        ) : (
                          <button
                            onClick={() => setForm({ id: p.id, firm_name: p.firm_name, contact_name: p.contact_name, phone: p.phone, date: p.date, description: p.description, status: p.status, notes: p.notes, location: p.location, images: p.images })}
                            className="text-[10px] font-bold text-text-muted hover:text-brand-navy flex items-center gap-1 cursor-pointer"
                          >
                            <ImagePlus size={12} /> Ekle
                          </button>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <select
                          value={p.status}
                          onChange={(e) => handleStatus(p, e.target.value as ProjectStatus)}
                          className={`text-[11px] font-bold border rounded-full px-2 py-0.5 outline-none cursor-pointer ${PROJECT_STATUS_META[p.status]}`}
                        >
                          {PROJECT_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 px-3">
                        {p.quotes.length > 0 ? (
                          <button
                            onClick={() => setExpanded((x) => ({ ...x, [p.id]: !x[p.id] }))}
                            className="flex items-center gap-1 text-[11px] font-bold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg px-2 py-1 hover:bg-blue-100 cursor-pointer whitespace-nowrap"
                          >
                            {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                            <FileText size={11} /> {p.quotes.length} teklif · {formatCurrency(total)}
                          </button>
                        ) : (
                          <span className="text-[11px] text-text-muted italic">Teklif yok</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        <button
                          onClick={() => setForm({ id: p.id, firm_name: p.firm_name, contact_name: p.contact_name, phone: p.phone, date: p.date, description: p.description, status: p.status, notes: p.notes, location: p.location, images: p.images })}
                          className="p-1.5 rounded text-brand-navy hover:bg-surface cursor-pointer"
                          title="Düzenle"
                        >
                          <Edit3 size={14} />
                        </button>
                        {canDelete && (
                          <button onClick={() => handleDelete(p)} className="p-1.5 rounded text-rose-400 hover:text-rose-600 cursor-pointer" title="Sil">
                            <Trash2 size={14} />
                          </button>
                        )}
                      </td>
                    </tr>
                    {open && p.quotes.length > 0 && (
                      <tr className="bg-blue-50/40">
                        <td />
                        <td colSpan={9} className="py-2 px-3">
                          <div className="space-y-1.5">
                            {p.quotes.map((x) => {
                              const live = liveMap.get(x.quote_id);
                              const st = live ? QUOTE_STATUS_LABELS[live.status] : null;
                              return (
                                <div key={x.quote_id} className="flex flex-wrap items-center gap-3 bg-white border border-border rounded-lg px-3 py-2">
                                  <Link href={`/teklifler/${x.quote_id}`} className="font-mono font-black text-brand-navy hover:underline flex items-center gap-1">
                                    <FileText size={12} /> {live?.quote_code || x.quote_code}
                                  </Link>
                                  <span className="text-text-muted">{live?.customer_name || x.customer_name}</span>
                                  {st && <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${st.cls}`}>{st.label}</span>}
                                  {live?.deleted && <span className="text-[10px] font-bold text-rose-600">(silinmiş)</span>}
                                  <span className="font-black tabular-nums">{formatCurrency(live?.grand_total ?? x.grand_total)}</span>
                                  <span className="text-[10px] text-text-muted">
                                    Atayan: {x.assigned_by} · {trDate(x.assigned_at)}
                                  </span>
                                  <span className="flex-1" />
                                  <Link href={`/teklifler/${x.quote_id}`} className="text-[11px] font-bold text-brand-navy hover:underline flex items-center gap-0.5">
                                    Teklife git <ArrowRight size={11} />
                                  </Link>
                                  <button onClick={() => handleUnassign(p, x.quote_id)} className="text-[11px] text-rose-600 hover:underline cursor-pointer">
                                    Çıkar
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        </td>
                      </tr>
                    )}
                  </FragmentRow>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Ekle / Düzenle */}
      {form && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4" onClick={() => setForm(null)}>
          <div className="bg-white w-full max-w-lg max-h-[92vh] rounded-2xl shadow-2xl overflow-hidden flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="bg-brand-navy text-white px-5 py-3.5 flex items-center justify-between">
              <div className="text-sm font-black flex items-center gap-2">
                <Building2 size={17} className="text-brand-gold" /> {form.id ? "Firma / Projeyi Düzenle" : "Yeni Firma / Proje"}
              </div>
              <button onClick={() => setForm(null)} className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer">
                <X size={18} />
              </button>
            </div>
            <div className="p-5 space-y-3 overflow-y-auto">
              <div>
                <label className="block text-[11px] font-bold text-text-muted mb-1">İnşaat Firma Adı / Ünvanı *</label>
                <input autoFocus value={form.firm_name} onChange={(e) => setForm({ ...form, firm_name: e.target.value })} placeholder="Örn: Koza İnşaat" className={`${inputCls} font-bold`} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-text-muted mb-1">Yetkili</label>
                  <input value={form.contact_name} onChange={(e) => setForm({ ...form, contact_name: e.target.value })} placeholder="Örn: Mustafa Bey" className={inputCls} />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-text-muted mb-1">İletişim</label>
                  <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="05xx xxx xx xx" className={`${inputCls} font-mono`} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-text-muted mb-1">Tarih</label>
                  <input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className={inputCls} />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-text-muted mb-1">Durum</label>
                  <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as ProjectStatus })} className={`${inputCls} font-semibold`}>
                    {PROJECT_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-text-muted mb-1">Açıklama (semt / şantiye / proje)</label>
                <input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Örn: Çengelköy, 24 daireli konut" className={inputCls} />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-bold text-text-muted">Konum</label>
                  <button
                    type="button"
                    onClick={handleLocate}
                    disabled={locating}
                    className="flex items-center gap-1 text-[10px] font-bold text-brand-navy bg-brand-navy/10 hover:bg-brand-navy/20 px-2 py-0.5 rounded-md cursor-pointer"
                  >
                    {locating ? <Loader2 size={11} className="animate-spin" /> : <LocateFixed size={11} />} Konumumu al
                  </button>
                </div>
                <input
                  value={form.location}
                  onChange={(e) => setForm({ ...form, location: e.target.value })}
                  placeholder="Google Maps linki, koordinat (41.04, 29.05) veya adres yapıştırın"
                  className={inputCls}
                />
                <DestinationPreview destination={form.location} />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-bold text-text-muted">Görseller ({form.images.length})</label>
                  <label className={`flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md cursor-pointer ${uploading ? "bg-surface text-text-muted" : "text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200"}`}>
                    {uploading ? <Loader2 size={11} className="animate-spin" /> : <Camera size={11} />} {uploading ? "Yükleniyor…" : "Fotoğraf / Görsel Ekle"}
                    <input type="file" accept="image/*" multiple className="hidden" disabled={uploading} onChange={handleUpload} />
                  </label>
                </div>
                {form.images.length === 0 ? (
                  <div className="text-[11px] text-text-muted border border-dashed border-border rounded-lg px-3 py-3 text-center">
                    Şantiye fotoğrafı, plan, kartvizit vb. ekleyebilirsiniz (telefondan kamera ile de çekilebilir).
                  </div>
                ) : (
                  <div className="grid grid-cols-4 gap-2">
                    {form.images.map((u, k) => (
                      <div key={u + k} className="relative group">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={u}
                          alt=""
                          onClick={() => setGallery({ images: form.images, index: k, title: form.firm_name || "Görsel" })}
                          className="w-full h-20 object-cover rounded-lg border border-border cursor-zoom-in"
                        />
                        <button
                          type="button"
                          onClick={() => setForm({ ...form, images: form.images.filter((_, j) => j !== k) })}
                          className="absolute top-1 right-1 p-0.5 rounded-md bg-black/60 text-white opacity-0 group-hover:opacity-100 transition cursor-pointer"
                          title="Kaldır"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <label className="block text-[11px] font-bold text-text-muted mb-1">Not</label>
                <textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={2} className={`${inputCls} resize-y`} />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button onClick={() => setForm(null)} className="px-4 py-2 rounded-xl text-xs font-bold border border-border bg-white cursor-pointer">
                  Vazgeç
                </button>
                <button
                  onClick={handleSave}
                  disabled={isPending}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black bg-brand-gold hover:bg-brand-gold-light text-brand-navy cursor-pointer disabled:opacity-60"
                >
                  {isPending ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Kaydet
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {gallery && <Lightbox gallery={gallery} setGallery={setGallery} />}
    </div>
  );
}

function Lightbox({
  gallery,
  setGallery,
}: {
  gallery: { images: string[]; index: number; title: string };
  setGallery: (g: { images: string[]; index: number; title: string } | null) => void;
}) {
  const { images, index, title } = gallery;
  const go = (d: number) => setGallery({ ...gallery, index: (index + d + images.length) % images.length });
  return (
    <div className="fixed inset-0 z-[60] bg-black/90 flex flex-col items-center justify-center p-4" onClick={() => setGallery(null)}>
      <div className="absolute top-3 left-4 right-4 flex items-center justify-between text-white text-sm font-bold">
        <span>
          {title} · {index + 1}/{images.length}
        </span>
        <div className="flex items-center gap-2">
          <a href={images[index]} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="text-xs underline">
            Tam boyut aç
          </a>
          <button onClick={() => setGallery(null)} className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer">
            <X size={20} />
          </button>
        </div>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={images[index]} alt="" className="max-h-[80vh] max-w-full object-contain rounded-lg" onClick={(e) => e.stopPropagation()} />
      {images.length > 1 && (
        <>
          <button onClick={(e) => { e.stopPropagation(); go(-1); }} className="absolute left-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-white/15 hover:bg-white/25 text-white cursor-pointer">
            <ChevronLeft size={24} />
          </button>
          <button onClick={(e) => { e.stopPropagation(); go(1); }} className="absolute right-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-white/15 hover:bg-white/25 text-white cursor-pointer">
            <ChevronRight size={24} />
          </button>
          <div className="absolute bottom-4 flex gap-2 overflow-x-auto max-w-full px-4" onClick={(e) => e.stopPropagation()}>
            {images.map((u, k) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={k}
                src={u}
                alt=""
                onClick={() => setGallery({ ...gallery, index: k })}
                className={`w-14 h-14 object-cover rounded-md cursor-pointer border-2 ${k === index ? "border-brand-gold" : "border-transparent opacity-60"}`}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function FragmentRow({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
