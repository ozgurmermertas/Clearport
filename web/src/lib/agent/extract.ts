import type { DocFields, DocType } from "./types";

/**
 * Kural tabanlı alan çıkarıcı. "Etiket: değer" biçimindeki ticaret belgelerini okur.
 * Claude anahtarı yoksa Belge Ajanı bunu kullanır; anahtar varsa Claude'un
 * çıkardığı alanlar aynı yapıya normalize edilir.
 */

const LABELS: Array<[keyof DocFields, string[]]> = [
  ["refNo", ["proforma no", "invoice no", "packing list no", "b/l no", "bill of lading no", "certificate no", "report no"]],
  ["date", ["date of issue", "issue date", "date"]],
  ["seller", ["seller", "shipper", "exporter", "manufacturer"]],
  ["sellerCountry", ["seller country", "exporter country"]],
  ["buyer", ["buyer", "consignee", "importer"]],
  ["buyerCountry", ["buyer country", "importer country"]],
  ["product", ["description of goods", "description", "goods"]],
  ["hsCode", ["hs code"]],
  ["quantity", ["total quantity", "quantity"]],
  ["unitPrice", ["unit price"]],
  ["total", ["total amount", "total"]],
  ["incoterm", ["incoterm", "incoterms"]],
  ["portOfLoading", ["port of loading"]],
  ["portOfDischarge", ["port of discharge"]],
  ["shipBy", ["latest shipment date", "ship by"]],
  ["onBoardDate", ["shipped on board", "on board date"]],
  ["grossWeightKg", ["gross weight"]],
  ["cartons", ["number of packages", "cartons"]],
  ["origin", ["country of origin"]],
  ["vessel", ["vessel / voyage", "vessel"]],
  ["inspection", ["inspection result"]],
  ["paymentTerms", ["payment terms"]],
];

const TYPE_HINTS: Array<[DocType, RegExp]> = [
  ["proforma_invoice", /proforma\s+invoice/i],
  ["commercial_invoice", /commercial\s+invoice/i],
  ["packing_list", /packing\s+list/i],
  ["bill_of_lading", /bill\s+of\s+lading/i],
  ["certificate_of_origin", /certificate\s+of\s+origin/i],
  ["production_report", /(production|quality|inspection)\s+(completion\s+)?report/i],
];

export function detectType(text: string): DocType {
  const docLine = text.match(/document\s*:\s*([^\n]+)/i)?.[1] ?? text.slice(0, 400);
  for (const [t, re] of TYPE_HINTS) if (re.test(docLine)) return t;
  for (const [t, re] of TYPE_HINTS) if (re.test(text)) return t;
  return "unknown";
}

export function parseNumber(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const m = raw.replace(/\s/g, "").match(/-?[\d.,]+/);
  if (!m) return undefined;
  let s = m[0];
  // "6,450.00" veya "6.450,00" veya "3,000"
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma > -1 && lastDot > -1) {
    s = lastComma > lastDot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (lastComma > -1) {
    const decimals = s.length - lastComma - 1;
    s = decimals === 3 ? s.replace(/,/g, "") : s.replace(",", ".");
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

export function normalizeDate(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const iso = raw.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  const dmy = raw.match(/(\d{1,2})[./](\d{1,2})[./](\d{4})/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const named = raw.match(/(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?\s+(\d{4})/);
  if (named) {
    const mi = months.indexOf(named[2].toLowerCase());
    if (mi >= 0) return `${named[3]}-${String(mi + 1).padStart(2, "0")}-${named[1].padStart(2, "0")}`;
  }
  return undefined;
}

function cleanValue(v: string): string {
  return v.replace(/\s+/g, " ").trim();
}

export function extractWithRules(text: string): DocFields {
  const fields: DocFields = { docType: detectType(text) };
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const raw: Partial<Record<keyof DocFields, string>> = {};

  for (const line of lines) {
    const idx = line.indexOf(":");
    if (idx <= 0) continue;
    const label = line.slice(0, idx).trim().toLowerCase();
    const value = cleanValue(line.slice(idx + 1));
    if (!value) continue;
    for (const [key, names] of LABELS) {
      if (raw[key] !== undefined) continue;
      if (names.includes(label)) {
        raw[key] = value;
        break;
      }
    }
  }

  const str = (k: keyof DocFields) => (raw[k] ? cleanValue(raw[k]!) : undefined);
  fields.refNo = str("refNo");
  fields.date = normalizeDate(raw.date);
  fields.seller = str("seller");
  fields.sellerCountry = str("sellerCountry");
  fields.buyer = str("buyer");
  fields.buyerCountry = str("buyerCountry");
  fields.product = str("product");
  fields.hsCode = raw.hsCode?.match(/[\d.]+/)?.[0];
  fields.quantity = parseNumber(raw.quantity);
  fields.unit = raw.quantity?.match(/[\d.,]+\s*([A-Za-z]+)/)?.[1]?.toLowerCase();
  fields.unitPrice = parseNumber(raw.unitPrice);
  fields.total = parseNumber(raw.total);
  fields.currency = (raw.total ?? raw.unitPrice)?.match(/\b(USD|EUR|USDC|BRL|VND|TRY)\b/i)?.[1]?.toUpperCase();
  fields.incoterm = str("incoterm");
  fields.portOfLoading = str("portOfLoading");
  fields.portOfDischarge = str("portOfDischarge");
  fields.shipBy = normalizeDate(raw.shipBy);
  fields.onBoardDate = normalizeDate(raw.onBoardDate);
  fields.grossWeightKg = parseNumber(raw.grossWeightKg);
  fields.cartons = parseNumber(raw.cartons);
  fields.origin = str("origin");
  fields.vessel = str("vessel");
  fields.inspection = str("inspection");
  fields.paymentTerms = str("paymentTerms");
  return fields;
}
