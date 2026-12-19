// Demo belge setini üretir: public/demo/*.pdf
// Çalıştırma: node scripts/make-demo-docs.mjs
// Tüm firma ve gemi adları kurgusaldır.
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const OUT = join(process.cwd(), "public", "demo");
mkdirSync(OUT, { recursive: true });

const SELLER = "Mekong Loom Garment Co., Ltd.";
const SELLER_ADDR = "Lot 14, Tan Binh Industrial Park, Ho Chi Minh City, Vietnam";
const BUYER = "Bruna Modas Ltda.";
const BUYER_ADDR = "Rua Augusta 1420, Sao Paulo - SP, Brazil";
const PRODUCT = "100% cotton crew-neck T-shirt, 180 gsm, assorted sizes";
const HS = "6109.10";
const POL = "Cat Lai, Ho Chi Minh City";
const POD = "Santos, Brazil";

async function makePdf(fileName, title, rows, footer) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let y = 790;
  page.drawText(title, { x: 50, y, size: 18, font: bold, color: rgb(0.1, 0.15, 0.3) });
  y -= 14;
  page.drawLine({ start: { x: 50, y }, end: { x: 545, y }, thickness: 1, color: rgb(0.7, 0.7, 0.75) });
  y -= 24;
  for (const [label, value] of rows) {
    if (label === "") {
      y -= 10;
      continue;
    }
    page.drawText(`${label}:`, { x: 50, y, size: 10, font: bold });
    page.drawText(String(value), { x: 200, y, size: 10, font });
    y -= 18;
  }
  if (footer) {
    y -= 20;
    for (const line of footer) {
      page.drawText(line, { x: 50, y, size: 9, font, color: rgb(0.35, 0.35, 0.4) });
      y -= 13;
    }
  }
  page.drawText("Demo document generated for the Clearport prototype. All parties are fictional.", {
    x: 50,
    y: 40,
    size: 8,
    font,
    color: rgb(0.55, 0.55, 0.6),
  });
  writeFileSync(join(OUT, fileName), await pdf.save());
  console.log("yazıldı:", fileName);
}

const common = [
  ["Seller", SELLER],
  ["Seller Country", "Vietnam"],
  ["Buyer", BUYER],
  ["Buyer Country", "Brazil"],
];

await makePdf("proforma.pdf", "PROFORMA INVOICE", [
  ["Document", "Proforma Invoice"],
  ["Proforma No", "PI-2026-0412"],
  ["Date", "2026-12-01"],
  ...common,
  ["", ""],
  ["Description", PRODUCT],
  ["HS Code", HS],
  ["Quantity", "3,000 pcs"],
  ["Unit Price", "USD 2.15"],
  ["Total Amount", "USD 6,450.00"],
  ["Incoterm", "FOB Cat Lai"],
  ["Port of Loading", POL],
  ["Port of Discharge", POD],
  ["Latest Shipment Date", "2026-12-28"],
  ["Payment Terms", "Milestone escrow via Clearport (production + shipment)"],
], [`Seller address: ${SELLER_ADDR}`, `Buyer address: ${BUYER_ADDR}`]);

await makePdf("production-report.pdf", "PRODUCTION COMPLETION REPORT", [
  ["Document", "Production Completion Report"],
  ["Report No", "QC-2026-0112"],
  ["Date", "2026-12-15"],
  ["Manufacturer", SELLER],
  ["Buyer", BUYER],
  ["Description", PRODUCT],
  ["HS Code", HS],
  ["Quantity", "3,000 pcs"],
  ["Inspection Result", "PASSED - AQL 2.5, 0 critical / 3 minor defects"],
], ["Third-party inspection performed at the factory. Photos attached in the original report."]);

await makePdf("commercial-invoice.pdf", "COMMERCIAL INVOICE", [
  ["Document", "Commercial Invoice"],
  ["Invoice No", "INV-2026-0918"],
  ["Date", "2026-12-17"],
  ...common,
  ["", ""],
  ["Description", PRODUCT],
  ["HS Code", HS],
  ["Quantity", "3,000 pcs"],
  ["Unit Price", "USD 2.15"],
  ["Total Amount", "USD 6,450.00"],
  ["Incoterm", "FOB Cat Lai"],
  ["Proforma Ref", "PI-2026-0412"],
]);

await makePdf("packing-list.pdf", "PACKING LIST", [
  ["Document", "Packing List"],
  ["Packing List No", "PL-2026-0918"],
  ["Date", "2026-12-17"],
  ...common,
  ["Description", PRODUCT],
  ["Total Quantity", "3,000 pcs"],
  ["Number of Packages", "125 cartons (24 pcs per carton)"],
  ["Gross Weight", "1,125 kg"],
  ["Net Weight", "1,020 kg"],
]);

const blRows = (qty, cartons, weight) => [
  ["Document", "Bill of Lading"],
  ["B/L No", "SLNL-772104"],
  ["Date", "2026-12-18"],
  ["Shipper", SELLER],
  ["Consignee", BUYER],
  ["Notify Party", "Same as consignee"],
  ["Vessel", "MV Southern Lantern / 051E"],
  ["Port of Loading", POL],
  ["Port of Discharge", POD],
  ["Description of Goods", PRODUCT],
  ["HS Code", HS],
  ["Quantity", qty],
  ["Number of Packages", cartons],
  ["Gross Weight", weight],
  ["Shipped on Board", "2026-12-18"],
  ["Freight", "Collect"],
];

await makePdf("bill-of-lading.pdf", "BILL OF LADING", blRows("3,000 pcs", "125 cartons", "1,125 kg"), [
  "Clean on board. Original B/L issued in 3/3.",
]);

// Bilerek hatalı: konşimentoda 2.800 adet / 117 koli. Belge Ajanı bunu yakalamalı.
await makePdf("bill-of-lading-hatali.pdf", "BILL OF LADING", blRows("2,800 pcs", "117 cartons", "1,053 kg"), [
  "Clean on board. Original B/L issued in 3/3.",
]);

await makePdf("certificate-of-origin.pdf", "CERTIFICATE OF ORIGIN", [
  ["Document", "Certificate of Origin"],
  ["Certificate No", "VN-CO-2026-55871"],
  ["Date", "2026-12-17"],
  ["Exporter", SELLER],
  ["Consignee", BUYER],
  ["Description", PRODUCT],
  ["HS Code", HS],
  ["Quantity", "3,000 pcs"],
  ["Country of Origin", "Vietnam"],
], ["Issued by the competent authority of the exporting country (demo)."]);
