import "server-only";
import { createHash } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { config } from "@/lib/server/config";
import { crossCheck } from "./check";
import { extractWithRules, normalizeDate, parseNumber } from "./extract";
import { AGENT_MSG, type Lang } from "./messages";
import type { AgentReport, AnalyzedDoc, DocFields, DocType, Order } from "./types";

export type InputFile = { name: string; bytes: Uint8Array };

export function sha256Hex(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}

/** Belge setinin tek parmak izi: tek tek hash'ler sıralanıp birleştirilir. */
export function combinedHash(hashes: string[]): string {
  return sha256Hex([...hashes].sort().join("\n"));
}

export async function fileToText(file: InputFile): Promise<string> {
  const isPdf =
    file.name.toLowerCase().endsWith(".pdf") ||
    (file.bytes[0] === 0x25 && file.bytes[1] === 0x50 && file.bytes[2] === 0x44 && file.bytes[3] === 0x46);
  if (!isPdf) return new TextDecoder().decode(file.bytes);
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(file.bytes));
  const { text } = await extractText(pdf, { mergePages: true });
  return Array.isArray(text) ? text.join("\n") : text;
}

const VALID_TYPES: DocType[] = [
  "proforma_invoice",
  "commercial_invoice",
  "packing_list",
  "bill_of_lading",
  "certificate_of_origin",
  "production_report",
  "unknown",
];

/** Claude ile alan çıkarımı. Hata olursa null döner ve kural tabanlı çıkarıma düşülür. */
async function extractWithClaude(texts: { name: string; text: string }[]): Promise<DocFields[] | null> {
  if (!config.anthropicKey) return null;
  try {
    const client = new Anthropic({ apiKey: config.anthropicKey });
    const prompt = `You are a trade-finance document checker. Extract structured fields from each document below.
Return ONLY a JSON array, one object per document, in the same order. Use these keys (omit unknown ones):
docType (one of: ${VALID_TYPES.join(", ")}), refNo, date (YYYY-MM-DD), seller, sellerCountry, buyer, buyerCountry,
product, hsCode, quantity (number), unit, unitPrice (number), total (number), currency, incoterm, portOfLoading,
portOfDischarge, shipBy (YYYY-MM-DD, latest shipment date), onBoardDate (YYYY-MM-DD, shipped on board date),
grossWeightKg (number), cartons (number), origin, vessel, inspection, paymentTerms.
For bills of lading, "shipper" is the seller and "consignee" is the buyer. Copy values exactly; never guess.

${texts.map((t, i) => `--- DOCUMENT ${i + 1}: ${t.name} ---\n${t.text.slice(0, 6000)}`).join("\n\n")}`;
    const msg = await client.messages.create({
      model: config.anthropicModel,
      max_tokens: 4000,
      messages: [{ role: "user", content: prompt }],
    });
    const out = msg.content
      .map((c) => (c.type === "text" ? c.text : ""))
      .join("")
      .trim();
    const json = out.slice(out.indexOf("["), out.lastIndexOf("]") + 1);
    const arr = JSON.parse(json) as Record<string, unknown>[];
    if (!Array.isArray(arr) || arr.length !== texts.length) return null;
    return arr.map(normalizeClaudeFields);
  } catch (e) {
    console.warn("[Belge Ajanı] Claude çıkarımı başarısız, kurallara geçiliyor:", (e as Error).message);
    return null;
  }
}

function normalizeClaudeFields(o: Record<string, unknown>): DocFields {
  const s = (k: string) => (typeof o[k] === "string" && o[k] !== "" ? String(o[k]) : undefined);
  const n = (k: string) =>
    typeof o[k] === "number" ? (o[k] as number) : parseNumber(typeof o[k] === "string" ? (o[k] as string) : undefined);
  const t = s("docType") as DocType | undefined;
  return {
    docType: t && VALID_TYPES.includes(t) ? t : "unknown",
    refNo: s("refNo"),
    date: normalizeDate(s("date")),
    seller: s("seller"),
    sellerCountry: s("sellerCountry"),
    buyer: s("buyer"),
    buyerCountry: s("buyerCountry"),
    product: s("product"),
    hsCode: s("hsCode"),
    quantity: n("quantity"),
    unit: s("unit"),
    unitPrice: n("unitPrice"),
    total: n("total"),
    currency: s("currency"),
    incoterm: s("incoterm"),
    portOfLoading: s("portOfLoading"),
    portOfDischarge: s("portOfDischarge"),
    shipBy: normalizeDate(s("shipBy")),
    onBoardDate: normalizeDate(s("onBoardDate")),
    grossWeightKg: n("grossWeightKg"),
    cartons: n("cartons"),
    origin: s("origin"),
    vessel: s("vessel"),
    inspection: s("inspection"),
    paymentTerms: s("paymentTerms"),
  };
}

async function analyze(files: InputFile[]): Promise<{ docs: AnalyzedDoc[]; engine: "claude" | "rules" }> {
  const texts = await Promise.all(files.map(async (f) => ({ name: f.name, text: await fileToText(f) })));
  const claude = await extractWithClaude(texts);
  const docs = files.map((f, i) => {
    const rules = extractWithRules(texts[i].text);
    // Claude bir alanı bulamazsa kural tabanlı sonuç tamamlar
    const fields = claude ? { ...rules, ...stripUndefined(claude[i]) } : rules;
    if (claude && claude[i].docType === "unknown") fields.docType = rules.docType;
    return { fileName: f.name, sha256: sha256Hex(f.bytes), fields };
  });
  return { docs, engine: claude ? "claude" : "rules" };
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

/** Proforma faturadan sipariş şartlarını (escrow şablonunu) çıkarır. */
export async function orderFromProforma(
  file: InputFile,
  lang: Lang = "tr",
): Promise<{ order: Order; sha256: string; engine: string }> {
  const N = AGENT_MSG[lang].fieldNames;
  const { docs, engine } = await analyze([file]);
  const f = docs[0].fields;
  const missing: string[] = [];
  const req = <T,>(v: T | undefined, name: string, fallback: T): T => {
    if (v === undefined || v === "") missing.push(name);
    return v ?? fallback;
  };
  const quantity = req(f.quantity, N.quantity, 0);
  const unitPrice = req(f.unitPrice, N.unitPrice, 0);
  const order: Order = {
    proformaNo: f.refNo ?? "PI-?",
    seller: req(f.seller, N.seller, ""),
    sellerCountry: f.sellerCountry ?? "",
    buyer: req(f.buyer, N.buyer, ""),
    buyerCountry: f.buyerCountry ?? "",
    product: req(f.product, N.product, ""),
    hsCode: f.hsCode ?? "",
    quantity,
    unit: f.unit ?? "pcs",
    unitPrice,
    total: f.total ?? Math.round(quantity * unitPrice * 100) / 100,
    currency: f.currency ?? "USD",
    incoterm: f.incoterm ?? "",
    portOfLoading: f.portOfLoading ?? "",
    portOfDischarge: f.portOfDischarge ?? "",
    shipBy: req(f.shipBy, N.shipBy, ""),
    paymentTerms: f.paymentTerms ?? "",
  };
  if (missing.length) {
    throw new Error(AGENT_MSG[lang].proformaMissing(missing.join(", ")));
  }
  return { order, sha256: docs[0].sha256, engine };
}

/** Bir milestone için yüklenen belge setini sipariş şartlarına karşı denetler. */
export async function checkDocuments(
  mode: "production" | "shipment",
  order: Order,
  files: InputFile[],
  lang: Lang = "tr",
): Promise<AgentReport> {
  const M = AGENT_MSG[lang];
  const { docs, engine } = await analyze(files);
  const { findings, onTime } = crossCheck(mode, order, docs, lang);
  const critical = findings.filter((f) => f.severity === "critical").length;
  const warnings = findings.filter((f) => f.severity === "warning").length;
  const verdict = critical > 0 ? "stop" : warnings > 0 ? "review" : "approve";
  const verdictText =
    verdict === "stop" ? M.verdictStop(critical) : verdict === "review" ? M.verdictReview(warnings) : M.verdictOk();
  const docsHash = combinedHash(docs.map((d) => d.sha256));
  const evidence = `clearport:v1|${mode}|docs=${docsHash}|${verdict}`;
  return {
    mode,
    verdict,
    verdictText,
    findings,
    docs,
    docsHash,
    evidence,
    onTime,
    engine,
    createdAt: new Date().toISOString(),
  };
}
