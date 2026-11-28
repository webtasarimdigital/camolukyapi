// İzin (günlük / saatlik) yardımcıları + yazdırılabilir İzin Formu.
// "use client" / "use server" yok: tarayıcıda kullanılır (yazdırma window gerektirir).

import type { Employee, EmployeeTransaction } from "@/lib/data/types";

/** Saatlik izinlerin güne çevrilmesinde kullanılan günlük mesai saati (45 saat / 5 gün). */
export const WORKDAY_HOURS = 9;

export const LEAVE_TYPES = ["Yıllık İzin", "Mazeret İzni", "Raporlu (Sağlık)", "Ücretsiz İzin", "Diğer"] as const;
export type LeaveType = (typeof LEAVE_TYPES)[number];

/** Yıllık izin hakkından düşülmesi varsayılan olan türler */
export const DEDUCT_BY_DEFAULT: Record<LeaveType, boolean> = {
  "Yıllık İzin": true,
  "Mazeret İzni": true,
  "Raporlu (Sağlık)": false,
  "Ücretsiz İzin": false,
  Diğer: false,
};

export interface LeaveMeta {
  mode: "gunluk" | "saatlik";
  type: string;
  start: string; // YYYY-MM-DD
  end: string; // YYYY-MM-DD (saatlikte = start)
  returnDate: string; // işe dönüş tarihi (saatlikte = start)
  startTime?: string; // HH:mm
  endTime?: string; // HH:mm
  hours?: number; // saatlik süre
  days: number; // gün karşılığı (saatlikte hours / WORKDAY_HOURS)
  deduct: boolean; // yıllık izin hakkından düşüldü mü
  note: string;
}

const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const WEEKDAYS = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];

// ───────────────────────── Tarih / saat ─────────────────────────

function parts(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return { y, m, d };
}
function utc(iso: string) {
  const { y, m, d } = parts(iso);
  return new Date(Date.UTC(y, m - 1, d));
}
function toIso(dt: Date) {
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}
export function addDaysIso(iso: string, n: number) {
  const dt = utc(iso);
  dt.setUTCDate(dt.getUTCDate() + n);
  return toIso(dt);
}
export function weekdayName(iso: string) {
  return WEEKDAYS[utc(iso).getUTCDay()];
}
export function longDateTr(iso: string, withWeekday = true) {
  if (!iso) return "-";
  const { y, m, d } = parts(iso);
  return `${d} ${MONTHS[m - 1]} ${y}${withWeekday ? ` ${weekdayName(iso)}` : ""}`;
}
export function shortDateTr(iso: string) {
  if (!iso) return "-";
  const { y, m, d } = parts(iso);
  return `${String(d).padStart(2, "0")}.${String(m).padStart(2, "0")}.${y}`;
}

/** Başlangıç–bitiş arası izin günü (Pazar hariç tutulabilir) */
export function countLeaveDays(start: string, end: string, skipSundays: boolean) {
  if (!start || !end || end < start) return 0;
  let n = 0;
  for (let cur = start; cur <= end; cur = addDaysIso(cur, 1)) {
    if (skipSundays && utc(cur).getUTCDay() === 0) continue;
    n++;
    if (n > 400) break;
  }
  return n;
}

/** Bitişten sonraki ilk iş günü (Pazar atlanır) */
export function nextWorkday(end: string) {
  let d = addDaysIso(end, 1);
  if (utc(d).getUTCDay() === 0) d = addDaysIso(d, 1);
  return d;
}

export function hoursBetween(a?: string, b?: string) {
  if (!a || !b) return 0;
  const [ah, am] = a.split(":").map(Number);
  const [bh, bm] = b.split(":").map(Number);
  const diff = bh * 60 + bm - (ah * 60 + am);
  return diff > 0 ? Math.round((diff / 60) * 100) / 100 : 0;
}

function fmtNum(n: number) {
  return Number.isInteger(n) ? String(n) : n.toLocaleString("tr-TR", { maximumFractionDigits: 2 });
}

// ───────────────────────── Sayıyı yazıya çevir ─────────────────────────

const ONES = ["", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz"];
const TENS = ["", "on", "yirmi", "otuz", "kırk", "elli", "altmış", "yetmiş", "seksen", "doksan"];
function intToWords(n: number): string {
  if (n === 0) return "sıfır";
  if (n >= 1000) return String(n);
  const h = Math.floor(n / 100);
  const t = Math.floor((n % 100) / 10);
  const o = n % 10;
  return [h ? (h === 1 ? "yüz" : `${ONES[h]} yüz`) : "", TENS[t], ONES[o]].filter(Boolean).join(" ");
}
export function numberToWordsTr(n: number) {
  const whole = Math.floor(n);
  const frac = Math.round((n - whole) * 100);
  if (frac === 50) return whole ? `${intToWords(whole)} buçuk` : "yarım";
  if (frac === 0) return intToWords(whole);
  return `${intToWords(whole)} virgül ${intToWords(frac)}`;
}

// ───────────────────────── Kodlama / çözme ─────────────────────────

const TAG_RE = /^\[İZİN\|([^\]]*)\]\s*/;

/** İzin bilgilerini açıklama alanının başına okunabilir bir etiket olarak yazar. */
export function encodeLeaveDescription(meta: LeaveMeta): string {
  const fields: string[] = [
    `t=${meta.type}`,
    `m=${meta.mode}`,
    `b=${meta.start}`,
    `e=${meta.end}`,
    `r=${meta.returnDate}`,
    `g=${meta.days}`,
    `d=${meta.deduct ? 1 : 0}`,
  ];
  if (meta.mode === "saatlik") fields.push(`s=${meta.startTime}-${meta.endTime}`, `h=${meta.hours}`);
  const tag = `[İZİN|${fields.map((f) => f.replace(/[|\]]/g, " ")).join("|")}]`;
  return meta.note.trim() ? `${tag} ${meta.note.trim()}` : tag;
}

/** Kayıttan izin bilgilerini çıkarır. Eski (etiketsiz) kayıtlar günlük izin olarak yorumlanır. */
export function parseLeave(tx: EmployeeTransaction): LeaveMeta {
  const desc = tx.description || "";
  const m = desc.match(TAG_RE);
  if (m) {
    const kv: Record<string, string> = {};
    for (const part of m[1].split("|")) {
      const i = part.indexOf("=");
      if (i > 0) kv[part.slice(0, i)] = part.slice(i + 1);
    }
    const mode = kv.m === "saatlik" ? "saatlik" : "gunluk";
    const [st, et] = (kv.s || "").split("-");
    return {
      mode,
      type: kv.t || "Yıllık İzin",
      start: kv.b || tx.transaction_date,
      end: kv.e || kv.b || tx.transaction_date,
      returnDate: kv.r || (mode === "saatlik" ? kv.b || tx.transaction_date : nextWorkday(kv.e || tx.transaction_date)),
      startTime: st || undefined,
      endTime: et || undefined,
      hours: kv.h ? Number(kv.h) : undefined,
      days: kv.g ? Number(kv.g) : Number(tx.days) || 0,
      deduct: kv.d !== "0",
      note: desc.replace(TAG_RE, "").trim(),
    };
  }
  const days = Number(tx.days) || 1;
  const end = addDaysIso(tx.transaction_date, Math.max(0, Math.ceil(days) - 1));
  return {
    mode: "gunluk",
    type: "Yıllık İzin",
    start: tx.transaction_date,
    end,
    returnDate: nextWorkday(end),
    days,
    deduct: true,
    note: desc,
  };
}

export function leaveDurationText(meta: LeaveMeta) {
  if (meta.mode === "saatlik") {
    return `${fmtNum(meta.hours || 0)} saat${meta.startTime ? ` (${meta.startTime}–${meta.endTime})` : ""}`;
  }
  return `${fmtNum(meta.days)} gün`;
}

export function leaveRangeText(meta: LeaveMeta) {
  if (meta.mode === "saatlik") return shortDateTr(meta.start);
  return meta.start === meta.end ? shortDateTr(meta.start) : `${shortDateTr(meta.start)} – ${shortDateTr(meta.end)}`;
}

// ───────────────────────── Yazdırılabilir İzin Formu ─────────────────────────

function esc(s: string) {
  return (s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

export function buildLeaveFormHtml(opts: {
  employee: Employee;
  meta: LeaveMeta;
  docNo: string;
  preparedBy: string;
  remainingAfter?: number | null;
  origin: string;
}) {
  const { employee: e, meta, docNo, preparedBy, remainingAfter, origin } = opts;
  const name = esc(e.full_name);
  const pos = esc(e.position || "-");
  const typeLower = esc(meta.type.toLocaleLowerCase("tr-TR"));
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });

  let body: string;
  if (meta.mode === "saatlik") {
    const h = meta.hours || 0;
    body = `Şirketimiz bünyesinde <b>${pos}</b> olarak görev yapan <b>${name}</b>, <b>${longDateTr(meta.start)}</b> günü
      saat <b>${esc(meta.startTime || "")}</b> ile <b>${esc(meta.endTime || "")}</b> arasında toplam
      <b>${fmtNum(h)} (${numberToWordsTr(h)}) saat</b> ${typeLower} kullanacaktır.
      Personel aynı gün saat <b>${esc(meta.endTime || "")}</b> itibarıyla görevine dönecektir.`;
  } else {
    const d = meta.days;
    const range =
      meta.start === meta.end
        ? `<b>${longDateTr(meta.start)}</b> günü`
        : `<b>${longDateTr(meta.start)}</b> ile <b>${longDateTr(meta.end)}</b> tarihleri arasında`;
    body = `Şirketimiz bünyesinde <b>${pos}</b> olarak görev yapan <b>${name}</b>, ${range} toplam
      <b>${fmtNum(d)} (${numberToWordsTr(d)}) gün</b> ${typeLower} kullanacaktır.
      Personelin <b>${longDateTr(meta.returnDate)}</b> günü mesai başlangıcında görevine başlaması gerekmektedir.`;
  }

  const row = (k: string, v: string) => `<tr><th>${k}</th><td>${v}</td></tr>`;
  const rows = [
    row("Adı Soyadı", name),
    row("Görevi", pos),
    row("İşe Giriş Tarihi", e.start_date ? shortDateTr(String(e.start_date).slice(0, 10)) : "-"),
    row("Telefon", esc(e.phone || "-")),
    row("İzin Türü", esc(meta.type)),
    row("İzin Şekli", meta.mode === "saatlik" ? "Saatlik" : "Günlük"),
    meta.mode === "saatlik"
      ? row("İzin Tarihi / Saati", `${longDateTr(meta.start)} · ${esc(meta.startTime || "")} – ${esc(meta.endTime || "")}`)
      : row("İzin Başlangıç – Bitiş", `${longDateTr(meta.start)} – ${longDateTr(meta.end)}`),
    row("İşe Başlama Tarihi", meta.mode === "saatlik" ? `${longDateTr(meta.start)} · ${esc(meta.endTime || "")}` : longDateTr(meta.returnDate)),
    row(
      "İzin Süresi",
      meta.mode === "saatlik"
        ? `${fmtNum(meta.hours || 0)} saat <span class="muted">(${fmtNum(meta.days)} gün karşılığı)</span>`
        : `${fmtNum(meta.days)} gün`
    ),
    row("Yıllık İzinden Düşülür mü?", meta.deduct ? "Evet" : "Hayır"),
    ...(meta.deduct && remainingAfter != null ? [row("Kalan Yıllık İzin Hakkı", `${fmtNum(remainingAfter)} gün`)] : []),
    row("Açıklama", esc(meta.note || "-")),
  ].join("");

  return `<!DOCTYPE html>
<html lang="tr"><head><meta charset="utf-8" />
<title>İzin Formu - ${name} - ${shortDateTr(meta.start)}</title>
<style>
  @page { size: A4; margin: 16mm 16mm 14mm; }
  * { box-sizing: border-box; }
  body { font-family: "Inter", "Segoe UI", Arial, sans-serif; color: #161A22; font-size: 11.5pt; line-height: 1.5; margin: 0; }
  .head { display: flex; align-items: center; justify-content: space-between; border-bottom: 3px solid #131B2A; padding-bottom: 10px; }
  .head img { height: 46px; }
  .head .meta { text-align: right; font-size: 9.5pt; color: #6B7280; }
  .head .meta b { color: #131B2A; }
  h1 { text-align: center; font-size: 16pt; letter-spacing: 2px; margin: 18px 0 4px; color: #131B2A; }
  .sub { text-align: center; color: #B8892F; font-weight: 700; font-size: 10pt; letter-spacing: 1px; margin-bottom: 16px; }
  table { width: 100%; border-collapse: collapse; margin: 10px 0 16px; }
  th, td { border: 1px solid #CBD2DC; padding: 6px 10px; text-align: left; vertical-align: top; font-size: 10.5pt; }
  th { width: 34%; background: #F5F6F8; color: #131B2A; font-weight: 700; }
  .muted { color: #6B7280; font-size: 9pt; }
  .text { text-align: justify; margin: 6px 0 12px; }
  .decl { border-left: 3px solid #D7A64A; background: #FBF6EC; padding: 8px 12px; font-size: 10pt; margin: 12px 0 26px; }
  .signs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; margin-top: 10px; }
  .sign { border: 1px solid #CBD2DC; border-radius: 6px; padding: 8px 10px; min-height: 120px; font-size: 9.5pt; }
  .sign .t { font-weight: 800; color: #131B2A; text-align: center; border-bottom: 1px solid #E2E5EA; padding-bottom: 4px; margin-bottom: 6px; }
  .sign .l { color: #6B7280; margin-top: 8px; }
  .sign .v { font-weight: 700; }
  .foot { margin-top: 22px; border-top: 1px solid #E2E5EA; padding-top: 6px; font-size: 8.5pt; color: #6B7280; display: flex; justify-content: space-between; }
  .noprint { position: fixed; top: 10px; right: 10px; }
  .noprint button { background: #D7A64A; color: #131B2A; border: 0; padding: 8px 16px; border-radius: 8px; font-weight: 800; cursor: pointer; font-size: 11pt; }
  @media print { .noprint { display: none; } }
</style></head>
<body>
  <div class="noprint"><button onclick="window.print()">🖨️ Yazdır / PDF Kaydet</button></div>
  <div class="head">
    <img src="${origin}/logo.png" alt="Çamoluk Yapı" onerror="this.style.display='none'" />
    <div class="meta">Belge No: <b>${esc(docNo)}</b><br/>Düzenleme Tarihi: <b>${shortDateTr(today)}</b></div>
  </div>

  <h1>PERSONEL İZİN FORMU</h1>
  <div class="sub">ÇAMOLUK YAPI · ${esc(meta.type.toLocaleUpperCase("tr-TR"))}${meta.mode === "saatlik" ? " · SAATLİK" : ""}</div>

  <p class="text">${body}</p>

  <table>${rows}</table>

  <div class="decl">
    Yukarıda belirtilen tarih${meta.mode === "saatlik" ? " ve saatlerde" : "lerde"} izinli olacağımı,
    izin bitiminde belirtilen tarih${meta.mode === "saatlik" ? " ve saatte" : "te"} görevime başlayacağımı;
    izin süresince ulaşılabilir olacağımı ve izin bilgilerimin doğru olduğunu beyan ederim.
  </div>

  <div class="signs">
    <div class="sign"><div class="t">İzin Talep Eden</div>
      <div class="l">Adı Soyadı</div><div class="v">${name}</div>
      <div class="l">Tarih / İmza</div></div>
    <div class="sign"><div class="t">Birim Sorumlusu</div>
      <div class="l">Adı Soyadı</div><div class="v">&nbsp;</div>
      <div class="l">Tarih / İmza</div></div>
    <div class="sign"><div class="t">Onaylayan (Yönetim)</div>
      <div class="l">Adı Soyadı</div><div class="v">&nbsp;</div>
      <div class="l">Tarih / İmza</div></div>
  </div>

  <div class="foot">
    <span>Çamoluk Yapı · Personel & İzin Yönetimi</span>
    <span>Hazırlayan: ${esc(preparedBy)}</span>
  </div>
  <script>window.onload = function(){ setTimeout(function(){ window.print(); }, 350); };</script>
</body></html>`;
}

/** İzin formunu yeni sekmede açar ve yazdırma penceresini getirir. */
export function printLeaveForm(opts: {
  employee: Employee;
  tx: EmployeeTransaction;
  preparedBy: string;
  remainingAfter?: number | null;
  win?: Window | null; // önceden (tıklama anında) açılmış pencere — açılır pencere engelini aşmak için
}) {
  const meta = parseLeave(opts.tx);
  const docNo = `İZN-${meta.start.replace(/-/g, "")}-${String(opts.tx.id || "").replace(/-/g, "").slice(0, 5).toUpperCase()}`;
  const html = buildLeaveFormHtml({
    employee: opts.employee,
    meta,
    docNo,
    preparedBy: opts.preparedBy,
    remainingAfter: opts.remainingAfter,
    origin: window.location.origin,
  });
  const w = opts.win && !opts.win.closed ? opts.win : window.open("", "_blank");
  if (!w) {
    alert("Yazdırma penceresi açılamadı. Lütfen tarayıcıda açılır pencerelere izin verin.");
    return;
  }
  w.document.open();
  w.document.write(html);
  w.document.close();
}

/** Tıklama anında boş bir yazdırma penceresi açar (kayıt bitince içine form yazılır). */
export function openPrintPlaceholder(): Window | null {
  const w = window.open("", "_blank");
  if (w) {
    w.document.write(
      '<p style="font-family:sans-serif;padding:40px;color:#555">İzin formu hazırlanıyor…</p>'
    );
  }
  return w;
}
