import { AGENT_MSG, DOC_LABELS_I18N, type Lang } from "./messages";
import type { AnalyzedDoc, DocType, Finding, Order } from "./types";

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


export function crossCheck(
  mode: "production" | "shipment",
  order: Order,
  docs: AnalyzedDoc[],
  lang: Lang = "tr",
): { findings: Finding[]; onTime: boolean | null } {
  const M = AGENT_MSG[lang];
  const DOC_LABELS = DOC_LABELS_I18N[lang];
  const fmt = (n: number) => n.toLocaleString(lang === "en" ? "en-US" : "tr-TR", { maximumFractionDigits: 2 });
  const findings: Finding[] = [];
  const byType = new Map<DocType, AnalyzedDoc>();
  for (const d of docs) if (!byType.has(d.fields.docType)) byType.set(d.fields.docType, d);

  // 1) Zorunlu belgeler
  for (const t of REQUIRED_DOCS[mode]) {
    if (!byType.has(t)) {
      findings.push({
        severity: "critical",
        ...M.missing(DOC_LABELS[t]),
        docs: [t],
      });
    }
  }
  const unknown = docs.filter((d) => d.fields.docType === "unknown");
  for (const d of unknown) {
    findings.push({
      severity: "warning",
      ...M.unknownDoc(d.fileName),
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
        ...M.qty(DOC_LABELS[d.fields.docType], fmt(order.quantity), order.unit, fmt(q), fmt(q - order.quantity)),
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
        ...M.unitPrice(order.currency, fmt(order.unitPrice), fmt(inv.unitPrice)),
        docs: ["commercial_invoice"],
      });
    }
    if (inv.total !== undefined && Math.abs(inv.total - order.total) > 0.01) {
      findings.push({
        severity: "critical",
        ...M.total(order.currency, fmt(order.total), fmt(inv.total)),
        docs: ["commercial_invoice"],
      });
    }
    if (inv.quantity !== undefined && inv.unitPrice !== undefined && inv.total !== undefined) {
      const expected = inv.quantity * inv.unitPrice;
      if (Math.abs(expected - inv.total) > 0.01) {
        findings.push({
          severity: "warning",
          ...M.math(fmt(inv.quantity), fmt(inv.unitPrice), fmt(expected), fmt(inv.total)),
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
        ...M.buyer(DOC_LABELS[t], order.buyer, d.fields.buyer ?? ""),
        docs: [t],
      });
    }
    if (!sameName(d.fields.seller, order.seller)) {
      findings.push({
        severity: "critical",
        ...M.seller(DOC_LABELS[t], order.seller, d.fields.seller ?? ""),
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
        ...M.hs(DOC_LABELS[d.fields.docType], order.hsCode, hs),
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
        ...M.pol(order.portOfLoading, bl.portOfLoading ?? ""),
        docs: ["bill_of_lading"],
      });
    }
    if (!samePlace(bl.portOfDischarge, order.portOfDischarge)) {
      findings.push({
        severity: "critical",
        ...M.pod(order.portOfDischarge, bl.portOfDischarge ?? ""),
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
        ...M.cartons(fmt(pl.cartons), fmt(bl.cartons)),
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
        ...M.weight(fmt(pl.grossWeightKg), fmt(bl.grossWeightKg)),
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
      ...M.origin(order.sellerCountry, coo.origin),
      docs: ["certificate_of_origin"],
    });
  }

  // 9) Üretim raporu sonucu
  const prod = byType.get("production_report")?.fields;
  if (mode === "production" && prod?.inspection && !/pass|approved|uygun|ok/i.test(prod.inspection)) {
    findings.push({
      severity: "critical",
      ...M.qc(prod.inspection),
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
        ...M.late(order.shipBy, bl.onBoardDate),
        docs: ["bill_of_lading"],
      });
    }
  }

  if (findings.length === 0) {
    findings.push({
      severity: "ok",
      ...(mode === "shipment" ? M.allOkShipment() : M.allOkProduction()),
      docs: [],
    });
  }

  return { findings, onTime };
}
