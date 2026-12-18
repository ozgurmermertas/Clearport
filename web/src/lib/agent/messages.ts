import type { DocType } from "./types";

export type Lang = "tr" | "en";

export const DOC_LABELS_I18N: Record<Lang, Record<DocType, string>> = {
  tr: {
    proforma_invoice: "Proforma fatura",
    commercial_invoice: "Ticari fatura",
    packing_list: "Çeki listesi",
    bill_of_lading: "Konşimento (B/L)",
    certificate_of_origin: "Menşe şahadetnamesi",
    production_report: "Üretim / kalite raporu",
    unknown: "Tanınmayan belge",
  },
  en: {
    proforma_invoice: "Proforma invoice",
    commercial_invoice: "Commercial invoice",
    packing_list: "Packing list",
    bill_of_lading: "Bill of lading (B/L)",
    certificate_of_origin: "Certificate of origin",
    production_report: "Production / quality report",
    unknown: "Unrecognised document",
  },
};

type F = { title: string; detail: string };

/** Belge Ajanı bulgu metinleri. `d` belge etiketi, `n` sayı biçimlendirici. */
export const AGENT_MSG = {
  tr: {
    missing: (d: string): F => ({ title: `${d} eksik`, detail: `Bu aşamanın onayı için ${d.toLowerCase()} yüklenmeli.` }),
    unknownDoc: (file: string): F => ({
      title: "Belge türü tanınamadı",
      detail: `${file} bir ticaret belgesi olarak tanınamadı ve kontrole dahil edilmedi.`,
    }),
    qty: (d: string, ordered: string, unit: string, found: string, diff: string): F => ({
      title: `Miktar uyuşmuyor: ${d}`,
      detail: `Siparişte ${ordered} ${unit}, bu belgede ${found} yazıyor (fark: ${diff}).`,
    }),
    unitPrice: (cur: string, a: string, b: string): F => ({
      title: "Birim fiyat proformadan farklı",
      detail: `Proforma: ${cur} ${a}, fatura: ${cur} ${b}.`,
    }),
    total: (cur: string, a: string, b: string): F => ({
      title: "Fatura toplamı escrow tutarından farklı",
      detail: `Escrow'daki sipariş tutarı ${cur} ${a}, faturada ${cur} ${b}.`,
    }),
    math: (q: string, p: string, exp: string, got: string): F => ({
      title: "Faturada hesap hatası",
      detail: `${q} × ${p} = ${exp} olmalı, faturada ${got} yazıyor.`,
    }),
    buyer: (d: string, a: string, b: string): F => ({
      title: `Alıcı/consignee farklı: ${d}`,
      detail: `Sipariş alıcısı "${a}", belgede "${b}". Mal başka birine gönderiliyor olabilir.`,
    }),
    seller: (d: string, a: string, b: string): F => ({
      title: `Satıcı/gönderici farklı: ${d}`,
      detail: `Sipariş satıcısı "${a}", belgede "${b}".`,
    }),
    hs: (d: string, a: string, b: string): F => ({
      title: `GTİP/HS kodu farklı: ${d}`,
      detail: `Proforma: ${a}, belge: ${b}. Gümrükte sorun çıkarabilir.`,
    }),
    pol: (a: string, b: string): F => ({ title: "Yükleme limanı farklı", detail: `Sipariş: ${a}, konşimento: ${b}.` }),
    pod: (a: string, b: string): F => ({ title: "Varış limanı farklı", detail: `Sipariş: ${a}, konşimento: ${b}.` }),
    cartons: (a: string, b: string): F => ({
      title: "Koli sayısı çeki listesiyle konşimentoda farklı",
      detail: `Çeki listesi: ${a}, konşimento: ${b}.`,
    }),
    weight: (a: string, b: string): F => ({
      title: "Brüt ağırlık uyuşmuyor",
      detail: `Çeki listesi: ${a} kg, konşimento: ${b} kg.`,
    }),
    origin: (a: string, b: string): F => ({
      title: "Menşe ülkesi beklenenden farklı",
      detail: `Satıcı ülkesi ${a}, menşe şahadetnamesinde ${b}.`,
    }),
    qc: (r: string): F => ({ title: "Kalite kontrol başarısız", detail: `Rapordaki sonuç: "${r}".` }),
    late: (shipBy: string, onBoard: string): F => ({
      title: "Sevkiyat gecikmiş",
      detail: `Son sevkiyat tarihi ${shipBy}, mal ${onBoard} tarihinde gemiye yüklenmiş. Bu, satıcının sicilinde "geç teslim" olarak kaydedilir.`,
    }),
    allOkShipment: (): F => ({
      title: "Tüm kontroller geçti",
      detail: "Miktar, tutar, taraflar, limanlar, ürün kodu ve tarihler sipariş şartlarıyla tutarlı.",
    }),
    allOkProduction: (): F => ({
      title: "Tüm kontroller geçti",
      detail: "Üretim raporu sipariş şartlarıyla tutarlı ve kalite kontrolü geçmiş.",
    }),
    verdictStop: (n: number) => `Onaylamayın: ${n} kritik tutarsızlık var. Satıcıdan düzeltilmiş belge isteyin.`,
    verdictReview: (n: number) => `Onaylanabilir ama ${n} uyarıyı gözden geçirin.`,
    verdictOk: () => "Belgeler tutarlı. Onay önerilir.",
    proformaMissing: (f: string) => `Proformada şu alanlar bulunamadı: ${f}`,
    fieldNames: {
      quantity: "miktar",
      unitPrice: "birim fiyat",
      seller: "satıcı",
      buyer: "alıcı",
      product: "ürün",
      shipBy: "son sevkiyat tarihi",
    },
  },
  en: {
    missing: (d: string): F => ({ title: `${d} missing`, detail: `Upload the ${d.toLowerCase()} to approve this milestone.` }),
    unknownDoc: (file: string): F => ({
      title: "Document type not recognised",
      detail: `${file} was not recognised as a trade document and was left out of the checks.`,
    }),
    qty: (d: string, ordered: string, unit: string, found: string, diff: string): F => ({
      title: `Quantity mismatch: ${d}`,
      detail: `The order says ${ordered} ${unit}, this document says ${found} (difference: ${diff}).`,
    }),
    unitPrice: (cur: string, a: string, b: string): F => ({
      title: "Unit price differs from the proforma",
      detail: `Proforma: ${cur} ${a}, invoice: ${cur} ${b}.`,
    }),
    total: (cur: string, a: string, b: string): F => ({
      title: "Invoice total differs from the escrowed amount",
      detail: `Order amount in escrow is ${cur} ${a}, the invoice says ${cur} ${b}.`,
    }),
    math: (q: string, p: string, exp: string, got: string): F => ({
      title: "Calculation error on the invoice",
      detail: `${q} × ${p} should be ${exp}, the invoice says ${got}.`,
    }),
    buyer: (d: string, a: string, b: string): F => ({
      title: `Buyer/consignee differs: ${d}`,
      detail: `The order's buyer is "${a}", the document says "${b}". Goods may be going to someone else.`,
    }),
    seller: (d: string, a: string, b: string): F => ({
      title: `Seller/shipper differs: ${d}`,
      detail: `The order's seller is "${a}", the document says "${b}".`,
    }),
    hs: (d: string, a: string, b: string): F => ({
      title: `HS code differs: ${d}`,
      detail: `Proforma: ${a}, document: ${b}. This can cause problems at customs.`,
    }),
    pol: (a: string, b: string): F => ({ title: "Port of loading differs", detail: `Order: ${a}, bill of lading: ${b}.` }),
    pod: (a: string, b: string): F => ({ title: "Port of discharge differs", detail: `Order: ${a}, bill of lading: ${b}.` }),
    cartons: (a: string, b: string): F => ({
      title: "Carton count differs between packing list and B/L",
      detail: `Packing list: ${a}, bill of lading: ${b}.`,
    }),
    weight: (a: string, b: string): F => ({
      title: "Gross weight mismatch",
      detail: `Packing list: ${a} kg, bill of lading: ${b} kg.`,
    }),
    origin: (a: string, b: string): F => ({
      title: "Country of origin is unexpected",
      detail: `Seller country is ${a}, the certificate of origin says ${b}.`,
    }),
    qc: (r: string): F => ({ title: "Quality inspection failed", detail: `Report result: "${r}".` }),
    late: (shipBy: string, onBoard: string): F => ({
      title: "Late shipment",
      detail: `Latest shipment date was ${shipBy}, goods were shipped on board on ${onBoard}. This is recorded as a late delivery on the seller's record.`,
    }),
    allOkShipment: (): F => ({
      title: "All checks passed",
      detail: "Quantity, amounts, parties, ports, HS code and dates match the order terms.",
    }),
    allOkProduction: (): F => ({
      title: "All checks passed",
      detail: "The production report matches the order terms and passed quality inspection.",
    }),
    verdictStop: (n: number) => `Do not approve: ${n} critical mismatch${n > 1 ? "es" : ""}. Ask the seller for corrected documents.`,
    verdictReview: (n: number) => `Can be approved, but review ${n} warning${n > 1 ? "s" : ""}.`,
    verdictOk: () => "Documents are consistent. Approval recommended.",
    proformaMissing: (f: string) => `These fields were not found in the proforma: ${f}`,
    fieldNames: {
      quantity: "quantity",
      unitPrice: "unit price",
      seller: "seller",
      buyer: "buyer",
      product: "product",
      shipBy: "latest shipment date",
    },
  },
} satisfies Record<Lang, unknown>;

export const toLang = (v: unknown): Lang => (v === "en" ? "en" : "tr");
