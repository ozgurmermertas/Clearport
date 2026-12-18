import { config } from "@/lib/server/config";

/**
 * Trustless Work REST API için sunucu tarafı köprü.
 * API anahtarı tarayıcıya gitmez. Sadece izin verilen işlemler geçer.
 * Tüm escrow işlemleri imzasız bir XDR döndürür; tarayıcı Freighter ile imzalar
 * ve "send" işlemiyle geri gönderir.
 */
const TYPE = "multi-release";

const ACTIONS: Record<string, { method: "GET" | "POST"; path: string }> = {
  deploy: { method: "POST", path: `/deployer/${TYPE}` },
  fund: { method: "POST", path: `/escrow/${TYPE}/fund-escrow` },
  changeStatus: { method: "POST", path: `/escrow/${TYPE}/change-milestone-status` },
  approve: { method: "POST", path: `/escrow/${TYPE}/approve-milestone` },
  release: { method: "POST", path: `/escrow/${TYPE}/release-milestone-funds` },
  dispute: { method: "POST", path: `/escrow/${TYPE}/dispute-milestone` },
  send: { method: "POST", path: `/helper/send-transaction` },
  get: { method: "GET", path: `/helper/get-escrow-by-contract-id` },
};

export async function POST(request: Request) {
  if (!config.twApiKey) {
    return Response.json(
      { error: "TRUSTLESS_WORK_API_KEY tanımlı değil (.env.local)" },
      { status: 500 },
    );
  }

  let body: { action?: string; payload?: Record<string, unknown> };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Geçersiz JSON" }, { status: 400 });
  }

  const spec = body.action ? ACTIONS[body.action] : undefined;
  if (!spec) {
    return Response.json({ error: "Bilinmeyen işlem" }, { status: 400 });
  }

  let url = config.twBaseUrl.replace(/\/$/, "") + spec.path;
  const init: RequestInit = {
    method: spec.method,
    headers: {
      "Content-Type": "application/json",
      "x-api-key": config.twApiKey,
    },
  };

  if (spec.method === "GET") {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(body.payload ?? {})) {
      if (Array.isArray(v)) v.forEach((item) => params.append(`${k}[]`, String(item)));
      else if (v !== undefined) params.append(k, String(v));
    }
    url += `?${params.toString()}`;
  } else {
    init.body = JSON.stringify(body.payload ?? {});
  }

  try {
    const res = await fetch(url, init);
    const text = await res.text();
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
    if (!res.ok) {
      return Response.json(
        { error: extractMessage(data) ?? `Trustless Work hatası (${res.status})`, details: data },
        { status: res.status },
      );
    }
    return Response.json(data);
  } catch (e) {
    return Response.json(
      { error: `Trustless Work'e ulaşılamadı: ${(e as Error).message}` },
      { status: 502 },
    );
  }
}

function extractMessage(data: unknown): string | null {
  if (data && typeof data === "object") {
    const d = data as Record<string, unknown>;
    const m = d.message ?? d.error;
    if (typeof m === "string") return m;
    if (Array.isArray(m)) return m.join(", ");
  }
  return null;
}
