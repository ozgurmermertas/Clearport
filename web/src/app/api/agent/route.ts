import { checkDocuments, orderFromProforma, type InputFile } from "@/lib/agent/agent";
import { toLang } from "@/lib/agent/messages";
import type { Order } from "@/lib/agent/types";

export const maxDuration = 60;

const MAX_FILES = 8;
const MAX_BYTES = 8 * 1024 * 1024;

/**
 * Belge Ajanı.
 *  mode=proforma   -> proformadan sipariş şartlarını (escrow şablonu) çıkarır
 *  mode=production -> üretim milestone'u belgelerini denetler
 *  mode=shipment   -> sevkiyat milestone'u belgelerini denetler
 */
export async function POST(request: Request) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ error: "multipart/form-data bekleniyor" }, { status: 400 });
  }

  const mode = String(form.get("mode") ?? "");
  const lang = toLang(form.get("lang"));
  const files: InputFile[] = [];
  for (const entry of form.getAll("files")) {
    if (typeof entry === "string") continue;
    if (entry.size > MAX_BYTES) {
      return Response.json({ error: `${entry.name} 8 MB sınırını aşıyor` }, { status: 400 });
    }
    files.push({ name: entry.name, bytes: new Uint8Array(await entry.arrayBuffer()) });
  }
  if (files.length === 0) return Response.json({ error: "En az bir belge yükleyin" }, { status: 400 });
  if (files.length > MAX_FILES) return Response.json({ error: `En fazla ${MAX_FILES} belge` }, { status: 400 });

  try {
    if (mode === "proforma") {
      return Response.json(await orderFromProforma(files[0], lang));
    }
    if (mode === "production" || mode === "shipment") {
      const order = JSON.parse(String(form.get("order") ?? "null")) as Order | null;
      if (!order || typeof order.quantity !== "number") {
        return Response.json({ error: "Sipariş şartları (order) eksik" }, { status: 400 });
      }
      return Response.json(await checkDocuments(mode, order, files, lang));
    }
    return Response.json({ error: "mode: proforma | production | shipment olmalı" }, { status: 400 });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 422 });
  }
}
