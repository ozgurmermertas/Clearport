import "server-only";
import { config } from "./config";

/** Trustless Work REST API çağrıları (multi-release escrow). */
const TYPE = "multi-release";

export const TW_ACTIONS: Record<string, { method: "GET" | "POST"; path: string }> = {
  deploy: { method: "POST", path: `/deployer/${TYPE}` },
  fund: { method: "POST", path: `/escrow/${TYPE}/fund-escrow` },
  changeStatus: { method: "POST", path: `/escrow/${TYPE}/change-milestone-status` },
  approve: { method: "POST", path: `/escrow/${TYPE}/approve-milestone` },
  release: { method: "POST", path: `/escrow/${TYPE}/release-milestone-funds` },
  dispute: { method: "POST", path: `/escrow/${TYPE}/dispute-milestone` },
  send: { method: "POST", path: `/helper/send-transaction` },
  get: { method: "GET", path: `/helper/get-escrow-by-contract-ids` },
};

export type TwResult = { ok: boolean; status: number; data: Record<string, unknown> };

export async function twCall(action: string, payload: Record<string, unknown>): Promise<TwResult> {
  const spec = TW_ACTIONS[action];
  if (!spec) return { ok: false, status: 400, data: { error: "Unknown action" } };
  if (!config.twApiKey) {
    return { ok: false, status: 500, data: { error: "TRUSTLESS_WORK_API_KEY is not set (.env.local)" } };
  }

  let url = config.twBaseUrl.replace(/\/$/, "") + spec.path;
  const init: RequestInit = {
    method: spec.method,
    headers: { "Content-Type": "application/json", "x-api-key": config.twApiKey },
  };
  if (spec.method === "GET") {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(payload)) {
      if (Array.isArray(v)) v.forEach((item) => params.append(`${k}[]`, String(item)));
      else if (v !== undefined) params.append(k, String(v));
    }
    url += `?${params.toString()}`;
  } else {
    init.body = JSON.stringify(payload);
  }

  try {
    const res = await fetch(url, init);
    const text = await res.text();
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
    if (!res.ok) {
      data = { error: extractMessage(data) ?? `Trustless Work error (${res.status})`, details: data };
    }
    return { ok: res.ok, status: res.status, data };
  } catch (e) {
    return { ok: false, status: 502, data: { error: `Trustless Work unreachable: ${(e as Error).message}` } };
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
