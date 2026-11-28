"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Phone, Pencil, Check, X, Loader2 } from "lucide-react";
import { actionUpdateUserPhone } from "./actions";

/** Kullanıcılar tablosunda telefon numarası — tıklayıp yerinde düzenlenir. */
export function UserPhoneCell({ userId, initialPhone }: { userId: string; initialPhone: string }) {
  const [phone, setPhone] = useState(initialPhone);
  const [draft, setDraft] = useState(initialPhone);
  const [editing, setEditing] = useState(false);
  const [isPending, startTransition] = useTransition();

  function save() {
    startTransition(async () => {
      const res = await actionUpdateUserPhone(userId, draft);
      if (res.success) {
        setPhone(res.phone || "");
        setEditing(false);
        toast.success(res.phone ? `Telefon kaydedildi: ${res.phone}` : "Telefon silindi.");
      } else toast.error(res.error || "Kaydedilemedi.");
    });
  }

  if (editing) {
    return (
      <div className="flex items-center gap-1">
        <input
          autoFocus
          type="tel"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") save();
            if (e.key === "Escape") {
              setDraft(phone);
              setEditing(false);
            }
          }}
          placeholder="0532 123 45 67"
          className="w-36 border border-brand-navy/40 rounded-lg px-2 py-1 text-xs outline-none focus:border-brand-navy font-mono"
        />
        <button onClick={save} disabled={isPending} className="p-1 rounded-md bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer" title="Kaydet">
          {isPending ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
        </button>
        <button
          onClick={() => {
            setDraft(phone);
            setEditing(false);
          }}
          className="p-1 rounded-md border border-border text-text-muted hover:text-text cursor-pointer"
          title="Vazgeç"
        >
          <X size={12} />
        </button>
      </div>
    );
  }

  return (
    <button
      onClick={() => {
        setDraft(phone);
        setEditing(true);
      }}
      className="group inline-flex items-center gap-1.5 text-xs cursor-pointer"
      title="Telefonu düzenle"
    >
      {phone ? (
        <>
          <Phone size={12} className="text-emerald-600" />
          <span className="font-mono font-semibold text-text">{phone}</span>
        </>
      ) : (
        <span className="text-amber-700 font-semibold">+ Numara ekle</span>
      )}
      <Pencil size={11} className="text-text-muted opacity-0 group-hover:opacity-100 transition" />
    </button>
  );
}
