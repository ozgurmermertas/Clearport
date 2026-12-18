export type DocType =
  | "proforma_invoice"
  | "commercial_invoice"
  | "packing_list"
  | "bill_of_lading"
  | "certificate_of_origin"
  | "production_report"
  | "unknown";

export const DOC_LABELS: Record<DocType, string> = {
  proforma_invoice: "Proforma fatura",
  commercial_invoice: "Ticari fatura",
  packing_list: "Çeki listesi",
  bill_of_lading: "Konşimento (B/L)",
  certificate_of_origin: "Menşe şahadetnamesi",
  production_report: "Üretim / kalite raporu",
  unknown: "Tanınmayan belge",
};

/** Belgelerden çıkarılan alanlar. Hepsi isteğe bağlı: her belgede her alan olmaz. */
export type DocFields = {
  docType: DocType;
  refNo?: string;
  date?: string; // YYYY-MM-DD
  seller?: string;
  sellerCountry?: string;
  buyer?: string;
  buyerCountry?: string;
  product?: string;
  hsCode?: string;
  quantity?: number;
  unit?: string;
  unitPrice?: number;
  total?: number;
  currency?: string;
  incoterm?: string;
  portOfLoading?: string;
  portOfDischarge?: string;
  shipBy?: string; // YYYY-MM-DD
  onBoardDate?: string; // YYYY-MM-DD
  grossWeightKg?: number;
  cartons?: number;
  origin?: string;
  vessel?: string;
  inspection?: string;
  paymentTerms?: string;
};

/** Proforma faturadan çıkan sipariş şartları: escrow'un sözleşmesi. */
export type Order = {
  proformaNo: string;
  seller: string;
  sellerCountry: string;
  buyer: string;
  buyerCountry: string;
  product: string;
  hsCode: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  total: number;
  currency: string;
  incoterm: string;
  portOfLoading: string;
  portOfDischarge: string;
  shipBy: string;
  paymentTerms: string;
};

export type Severity = "critical" | "warning" | "ok";

export type Finding = {
  severity: Severity;
  title: string;
  detail: string;
  docs: DocType[];
};

export type AnalyzedDoc = {
  fileName: string;
  sha256: string;
  fields: DocFields;
};

export type AgentReport = {
  mode: "production" | "shipment";
  verdict: "approve" | "review" | "stop";
  verdictText: string;
  findings: Finding[];
  docs: AnalyzedDoc[];
  docsHash: string;
  evidence: string;
  onTime: boolean | null;
  engine: "claude" | "rules";
  createdAt: string;
};
