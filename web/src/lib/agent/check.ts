import { DOC_LABELS, type AnalyzedDoc, type DocType, type Finding, type Order } from "./types";

/**
 * Deterministik çapraz kontrol motoru. Belge Ajanı'nın kararı her zaman buradan çıkar:
 * yapay zekâ yalnızca belgeleri okur, karar kuralları açık ve denetlenebilirdir.
 */

export const REQUIRED_DOCS: Record<"production" | "shipment", DocType[]> = {
  production: ["production_report"],
  shipment: ["commercial_invoice", "packing_list", "bill_of_lading", "certificate_of_origin"],
};

const STOP_WORDS = new Set([
  "co", "ltd", "ltda", "llc", "inc", "jsc", "sa", "sas", "company", "limited", "corp",
  "corporation", "the", "and", "trading", "import", "export", "imp", "exp", "me", "eireli",
]);

export function normName(s: string | undefined): string {
  return (s ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !STOP_WORDS.has(w))
    .join(" ");
}

function sameName(a: string | undefined, b: string | undefined): boolean {
  const x = normName(a);
  const y = normName(b);
  if (!x || !y) return true; // alan yoksa bu kontrol atlanır
  return x === y || x.includes(y) || y.includes(x);
}

function samePlace(a: string | undefined, b: string | undefined): boolean {
  const x = normName(a).replace(/\b(port|cang|vn|br|vietnam|brazil|brasil)\b/g, "").trim();
  const y = normName(b).replace(/\b(port|cang|vn|br|vietnam|brazil|brasil)\b/g, "").trim();
  if (!x || !y) return true;
  return x === y || x.includes(y) || y.includes(x);
}

const fmt = (n: number) => n.toLocaleString("tr-TR", { maximumFractionDigits: 2 });

export function crossCheck(
  mode: "production" | "shipment",
  order: Order,
  docs: AnalyzedDoc[],
): { findings: Finding[]; onTime: boolean | null } {
  const findings: Finding[] = [];
  const byType = new Map<DocType, AnalyzedDoc>();
  for (const d of docs) if (!byType.has(d.fields.docType)) byType.set(d.fields.docType, d);

  // 1) Zorunlu belgeler
  for (const t of REQUIRED_DOCS[mode]) {
    if (!byType.has(t)) {
      findings.push({
        severity: "critical",
        title: `${DOC_LABELS[t]} eksik`,
        detail: `Bu aşamanın onayı için ${DOC_LABELS[t].toLowerCase()} yüklenmeli.`,
        docs: [t],
      });
    }
  }
  const unknown = docs.filter((d) => d.fields.docType === "unknown");
  for (const d of unknown) {
    findings.push({
      severity: "warning",
      title: "Belge türü tanınamadı",
      detail: `${d.fileName} bir ticaret belgesi olarak tanınamadı ve kontrole dahil edilmedi.`,
      docs: ["unknown"],
    });
  }

  // 2) Miktar: her belge siparişle aynı olmalı
  for (const d of docs) {
    const q = d.fields.quantity;
    if (q === undefined || d.fields.docType === "unknown") continue;
    if (Math.abs(q - order.quantity) > 0.0001) {
      findings.push({
        severity: "critical",
        title: `Miktar uyuşmuyor: ${DOC_LABELS[d.fields.docType]}`,
        detail: `Siparişte ${fmt(order.quantity)} ${order.unit}, bu belgede ${fmt(q)} yazıyor (fark: ${fmt(q - order.quantity)}).`,
        docs: [d.fields.docType],
      });
    }
  }

  // 3) Ticari fatura: fiyat, tutar ve matematik
  const inv = byType.get("commercial_invoice")?.fields;
  if (inv) {
    if (inv.unitPrice !== undefined && Math.abs(inv.unitPrice - order.unitPrice) > 0.0001) {
      findings.push({
        severity: "critical",
        title: "Birim fiyat proformadan farklı",
        detail: `Proforma: ${order.currency} ${fmt(order.unitPrice)}, fatura: ${order.currency} ${fmt(inv.unitPrice)}.`,
        docs: ["commercial_invoice"],
      });
    }
    if (inv.total !== undefined && Math.abs(inv.total - order.total) > 0.01) {
      findings.push({
        severity: "critical",
        title: "Fatura toplamı escrow tutarından farklı",
        detail: `Escrow'daki sipariş tutarı ${order.currency} ${fmt(order.total)}, faturada ${order.currency} ${fmt(inv.total)}.`,
        docs: ["commercial_invoice"],
      });
    }
    if (inv.quantity !== undefined && inv.unitPrice !== undefined && inv.total !== undefined) {
      const expected = inv.quantity * inv.unitPrice;
      if (Math.abs(expected - inv.total) > 0.01) {
        findings.push({
          severity: "warning",
          title: "Faturada hesap hatası",
          detail: `${fmt(inv.quantity)} × ${fmt(inv.unitPrice)} = ${fmt(expected)} olmalı, faturada ${fmt(inv.total)} yazıyor.`,
          docs: ["commercial_invoice"],
        });
      }
    }
  }

  // 4) Taraflar: satıcı ve alıcı (consignee) her belgede aynı olmalı
  for (const d of docs) {
    const t = d.fields.docType;
    if (t === "unknown") continue;
    if (!sameName(d.fields.buyer, order.buyer)) {
      findings.push({
        severity: "critical",
        title: `Alıcı/consignee farklı: ${DOC_LABELS[t]}`,
        detail: `Sipariş alıcısı "${order.buyer}", belgede "${d.fields.buyer}". Mal başka birine gönderiliyor olabilir.`,
        docs: [t],
      });
    }
    if (!sameName(d.fields.seller, order.seller)) {
      findings.push({
        severity: "critical",
        title: `Satıcı/gönderici farklı: ${DOC_LABELS[t]}`,
        detail: `Sipariş satıcısı "${order.seller}", belgede "${d.fields.seller}".`,
        docs: [t],
      });
    }
  }

  // 5) Ürün kodu
  for (const d of docs) {
    const hs = d.fields.hsCode;
    if (!hs || !order.hsCode) continue;
    const a = hs.replace(/\D/g, "");
    const b = order.hsCode.replace(/\D/g, "");
    if (!a.startsWith(b.slice(0, 6)) && !b.startsWith(a.slice(0, 6))) {
      findings.push({
        severity: "warning",
        title: `GTİP/HS kodu farklı: ${DOC_LABELS[d.fields.docType]}`,
        detail: `Proforma: ${order.hsCode}, belge: ${hs}. Gümrükte sorun çıkarabilir.`,
        docs: [d.fields.docType],
      });
    }
  }

  // 6) Limanlar (konşimento)
  const bl = byType.get("bill_of_lading")?.fields;
  if (bl) {
    if (!samePlace(bl.portOfLoading, order.portOfLoading)) {
      findings.push({
        severity: "critical",
        title: "Yükleme limanı farklı",
        detail: `Sipariş: ${order.portOfLoading}, konşimento: ${bl.portOfLoading}.`,
        docs: ["bill_of_lading"],
      });
    }
    if (!samePlace(bl.portOfDischarge, order.portOfDischarge)) {
      findings.push({
        severity: "critical",
        title: "Varış limanı farklı",
        detail: `Sipariş: ${order.portOfDischarge}, konşimento: ${bl.portOfDischarge}.`,
        docs: ["bill_of_lading"],
      });
    }
  }

  // 7) Belgeler arası tutarlılık: koli ve ağırlık
  const pl = byType.get("packing_list")?.fields;
  if (pl && bl) {
    if (pl.cartons !== undefined && bl.cartons !== undefined && pl.cartons !== bl.cartons) {
      findings.push({
        severity: "warning",
        title: "Koli sayısı çeki listesiyle konşimentoda farklı",
        detail: `Çeki listesi: ${fmt(pl.cartons)}, konşimento: ${fmt(bl.cartons)}.`,
        docs: ["packing_list", "bill_of_lading"],
      });
    }
    if (
      pl.grossWeightKg !== undefined &&
      bl.grossWeightKg !== undefined &&
      Math.abs(pl.grossWeightKg - bl.grossWeightKg) / Math.max(pl.grossWeightKg, 1) > 0.02
    ) {
      findings.push({
        severity: "warning",
        title: "Brüt ağırlık uyuşmuyor",
        detail: `Çeki listesi: ${fmt(pl.grossWeightKg)} kg, konşimento: ${fmt(bl.grossWeightKg)} kg.`,
        docs: ["packing_list", "bill_of_lading"],
      });
    }
  }

  // 8) Menşe
  const coo = byType.get("certificate_of_origin")?.fields;
  if (
    coo?.origin &&
    order.sellerCountry &&
    !normName(coo.origin).includes(normName(order.sellerCountry)) &&
    !normName(order.sellerCountry).includes(normName(coo.origin))
  ) {
    findings.push({
      severity: "warning",
      title: "Menşe ülkesi beklenenden farklı",
      detail: `Satıcı ülkesi ${order.sellerCountry}, menşe şahadetnamesinde ${coo.origin}.`,
      docs: ["certificate_of_origin"],
    });
  }

  // 9) Üretim raporu sonucu
  const prod = byType.get("production_report")?.fields;
  if (mode === "production" && prod?.inspection && !/pass|approved|uygun|ok/i.test(prod.inspection)) {
    findings.push({
      severity: "critical",
      title: "Kalite kontrol başarısız",
      detail: `Rapordaki sonuç: "${prod.inspection}".`,
      docs: ["production_report"],
    });
  }

  // 10) Zamanında sevkiyat
  let onTime: boolean | null = null;
  if (mode === "shipment" && bl?.onBoardDate && order.shipBy) {
    onTime = bl.onBoardDate <= order.shipBy;
    if (!onTime) {
      findings.push({
        severity: "warning",
        title: "Sevkiyat gecikmiş",
        detail: `Son sevkiyat tarihi ${order.shipBy}, mal ${bl.onBoardDate} tarihinde gemiye yüklenmiş. Bu, satıcının sicilinde "geç teslim" olarak kaydedilir.`,
        docs: ["bill_of_lading"],
      });
    }
  }

  if (findings.length === 0) {
    findings.push({
      severity: "ok",
      title: "Tüm kontroller geçti",
      detail:
        mode === "shipment"
          ? "Miktar, tutar, taraflar, limanlar, ürün kodu ve tarihler sipariş şartlarıyla tutarlı."
          : "Üretim raporu sipariş şartlarıyla tutarlı ve kalite kontrolü geçmiş.",
      docs: [],
    });
  }

  return { findings, onTime };
}
