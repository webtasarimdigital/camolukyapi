"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Building2, Search, Loader2, X, Check, Plus, ArrowRight } from "lucide-react";
import type { Project } from "../../proje-takip/types";
import { assignQuoteToProject, unassignQuote, saveProject } from "../../proje-takip/actions";

interface Props {
  quoteId: string;
  quoteCode: string;
  customerName: string;
  projects: Project[];
  current: Project | null;
}

/** Teklif detayında "Proje Takibine Ata" kutusu */
export function ProjectAssign({ quoteId, quoteCode, customerName, projects: initialProjects, current: initialCurrent }: Props) {
  const [projects, setProjects] = useState<Project[]>(initialProjects);
  const [current, setCurrent] = useState<Project | null>(initialCurrent);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [newFirm, setNewFirm] = useState("");
  const [isPending, startTransition] = useTransition();

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase("tr-TR");
    const list = q
      ? projects.filter((p) => [p.firm_name, p.contact_name, p.description, p.phone].join(" ").toLocaleLowerCase("tr-TR").includes(q))
      : projects;
    return [...list].sort((a, b) => a.firm_name.localeCompare(b.firm_name, "tr"));
  }, [projects, search]);

  function assign(p: Project) {
    startTransition(async () => {
      const res = await assignQuoteToProject(p.id, quoteId);
      if (res.success && res.project) {
        setCurrent(res.project);
        setProjects((prev) => prev.map((x) => (x.id === res.project!.id ? res.project! : x)));
        setOpen(false);
        toast.success(`TKF-${quoteCode} → "${p.firm_name}" projesine atandı. Proje Takip sayfasında görünür.`);
      } else toast.error(res.error || "Atanamadı.");
    });
  }

  function createAndAssign() {
    const name = newFirm.trim();
    if (!name) return toast.error("Firma adı yazın.");
    startTransition(async () => {
      const res = await saveProject({ firm_name: name, contact_name: "", phone: "", date: new Date().toISOString().slice(0, 10), description: "" });
      if (!res.success || !res.project) return void toast.error(res.error || "Firma eklenemedi.");
      setProjects((prev) => [res.project!, ...prev]);
      setNewFirm("");
      assign(res.project);
    });
  }

  function remove() {
    if (!current) return;
    if (!confirm(`Teklif "${current.firm_name}" projesinden çıkarılsın mı?`)) return;
    startTransition(async () => {
      const res = await unassignQuote(quoteId, current.id);
      if (res.success) {
        setCurrent(null);
        toast.success("Proje bağlantısı kaldırıldı.");
      } else toast.error(res.error || "Kaldırılamadı.");
    });
  }

  return (
    <div className="bg-white rounded-2xl border border-border p-4 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-black uppercase text-text flex items-center gap-1.5">
          <Building2 size={15} className="text-brand-navy" /> Proje Takibi
        </h3>
        <button
          onClick={() => setOpen(true)}
          className="flex items-center gap-1.5 bg-brand-navy hover:bg-brand-navy-2 text-white px-3 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer"
        >
          <Building2 size={13} /> {current ? "Başka Projeye Ata" : "Proje Takibine Ata"}
        </button>
      </div>

      {current ? (
        <div className="flex flex-wrap items-center gap-2 bg-blue-50 border border-blue-200 rounded-xl px-3 py-2 text-xs">
          <span className="font-black text-blue-900">{current.firm_name}</span>
          {current.contact_name && <span className="text-blue-800">· {current.contact_name}</span>}
          {current.phone && <span className="font-mono text-blue-800">· {current.phone}</span>}
          {current.description && <span className="text-blue-700">· {current.description}</span>}
          <span className="flex-1" />
          <Link href="/proje-takip" className="font-bold text-brand-navy hover:underline flex items-center gap-0.5">
            Proje Takip <ArrowRight size={12} />
          </Link>
          <button onClick={remove} disabled={isPending} className="text-rose-600 font-semibold hover:underline cursor-pointer">
            Kaldır
          </button>
        </div>
      ) : (
        <p className="text-[11px] text-text-muted">
          Bu teklif ({customerName}) henüz bir inşaat firmasına / projeye bağlı değil.
        </p>
      )}

      {open && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4" onClick={() => setOpen(false)}>
          <div className="bg-white w-full max-w-md max-h-[85vh] rounded-2xl shadow-2xl overflow-hidden flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="bg-brand-navy text-white px-5 py-3.5 flex items-center justify-between">
              <div>
                <div className="text-sm font-black">Proje Takibine Ata</div>
                <div className="text-[11px] text-slate-300">TKF-{quoteCode} · {customerName}</div>
              </div>
              <button onClick={() => setOpen(false)} className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer">
                <X size={18} />
              </button>
            </div>
            <div className="p-4 border-b border-border space-y-2">
              <div className="relative">
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted" />
                <input
                  autoFocus
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Firma, yetkili veya semt ara..."
                  className="w-full text-xs border border-border rounded-lg pl-8 pr-3 py-2 outline-none focus:border-brand-navy"
                />
              </div>
            </div>
            <div className="overflow-y-auto flex-1 divide-y divide-border">
              {filtered.length === 0 && <div className="p-6 text-center text-xs text-text-muted">Firma bulunamadı. Aşağıdan yeni ekleyebilirsiniz.</div>}
              {filtered.map((p) => {
                const isCurrent = current?.id === p.id;
                return (
                  <button
                    key={p.id}
                    onClick={() => !isCurrent && assign(p)}
                    disabled={isPending || isCurrent}
                    className={`w-full text-left px-4 py-2.5 flex items-center gap-3 transition cursor-pointer ${isCurrent ? "bg-blue-50" : "hover:bg-surface"}`}
                  >
                    <Building2 size={16} className="text-text-muted shrink-0" />
                    <span className="flex-1 min-w-0">
                      <span className="block text-xs font-black text-text truncate">{p.firm_name}</span>
                      <span className="block text-[10px] text-text-muted truncate">
                        {[p.contact_name, p.phone, p.description].filter(Boolean).join(" · ") || "—"}
                        {p.quotes.length > 0 ? ` · ${p.quotes.length} teklif` : ""}
                      </span>
                    </span>
                    {isCurrent ? (
                      <span className="text-[10px] font-black text-blue-700 flex items-center gap-0.5">
                        <Check size={12} /> Atalı
                      </span>
                    ) : (
                      <span className="text-[11px] font-bold text-brand-navy">Ata →</span>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="p-3 border-t border-border bg-surface/50 flex gap-2">
              <input
                value={newFirm}
                onChange={(e) => setNewFirm(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && createAndAssign()}
                placeholder="Listede yoksa: yeni firma adı"
                className="flex-1 text-xs border border-border rounded-lg px-3 py-2 outline-none focus:border-brand-navy bg-white"
              />
              <button
                onClick={createAndAssign}
                disabled={isPending}
                className="flex items-center gap-1 bg-brand-gold hover:bg-brand-gold-light text-brand-navy text-[11px] font-black px-3 py-2 rounded-lg cursor-pointer disabled:opacity-60"
              >
                {isPending ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} Ekle & Ata
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
