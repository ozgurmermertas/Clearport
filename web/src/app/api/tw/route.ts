import { twCall, TW_ACTIONS } from "@/lib/server/tw";

/** Zincir işlemleri birkaç saniye sürebilir; barındırmada (Vercel) zaman aşımını uzatır. */
export const maxDuration = 60;

/**
 * Trustless Work REST API için sunucu tarafı köprü (cüzdanla imzalama modu).
 * API anahtarı tarayıcıya gitmez. Escrow işlemleri imzasız XDR döndürür;
 * tarayıcı cüzdanla imzalar ve "send" ile geri gönderir.
 */
export async function POST(request: Request) {
  let body: { action?: string; payload?: Record<string, unknown> };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (!body.action || !TW_ACTIONS[body.action]) {
    return Response.json({ error: "Unknown action" }, { status: 400 });
  }
  const res = await twCall(body.action, body.payload ?? {});
  return Response.json(res.data, { status: res.ok ? 200 : res.status });
}
