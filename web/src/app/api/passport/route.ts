import type { NextRequest } from "next/server";
import { StrKey } from "@stellar/stellar-sdk";
import { readPassport, recordTrade, tierName } from "@/lib/server/passport";

/** Zincir işlemleri birkaç saniye sürebilir; barındırmada (Vercel) zaman aşımını uzatır. */
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const address = request.nextUrl.searchParams.get("address") ?? "";
  if (!StrKey.isValidEd25519PublicKey(address)) {
    return Response.json({ error: "Geçerli bir Stellar adresi (G...) girin" }, { status: 400 });
  }
  try {
    const view = await readPassport(address);
    return Response.json({ ...view, tierName: tierName(view.tier) });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    for (const k of ["escrowId", "buyer", "seller", "docsHash"]) {
      if (typeof body[k] !== "string" || body[k] === "") {
        return Response.json({ error: `${k} eksik` }, { status: 400 });
      }
    }
    if (!StrKey.isValidEd25519PublicKey(body.buyer) || !StrKey.isValidEd25519PublicKey(body.seller)) {
      return Response.json({ error: "Alıcı ve satıcı geçerli G... adresleri olmalı" }, { status: 400 });
    }
    const result = await recordTrade({
      escrowId: body.escrowId,
      buyer: body.buyer,
      seller: body.seller,
      amountUsd: Number(body.amountUsd) || 0,
      onTime: Boolean(body.onTime),
      disputed: Boolean(body.disputed),
      docsHash: body.docsHash,
    });
    return Response.json(result);
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
