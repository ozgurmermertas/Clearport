import type { NextRequest } from "next/server";
import { Asset, StrKey, TransactionBuilder, type Transaction } from "@stellar/stellar-sdk";
import { config } from "@/lib/server/config";
import { accountStatus, buildClassic, submitAndWait, swapOp, trustlineOp } from "@/lib/server/stellar";

/** Zincir işlemleri birkaç saniye sürebilir; barındırmada (Vercel) zaman aşımını uzatır. */
export const maxDuration = 60;

/**
 * Cüzdan yardımcısı (cüzdanla imzalama modu):
 *  GET  ?address=G...                  -> XLM / USDC bakiyesi ve trustline durumu
 *  POST {action:"build", address}      -> USDC trustline için imzasız işlem
 *  POST {action:"buildSwap", address}  -> testnet borsasında XLM -> 20 USDC takası için imzasız işlem
 *  POST {action:"submit", signedXdr}   -> imzalı işlemi gönderir
 * Gönderim yalnızca tek bir USDC trustline işlemine ya da hesabın kendisine USDC
 * getiren tek bir XLM->USDC takasına izin verir.
 */
const SWAP_USDC = "20";

export async function GET(request: NextRequest) {
  const address = request.nextUrl.searchParams.get("address") ?? "";
  if (!StrKey.isValidEd25519PublicKey(address)) {
    return Response.json({ error: "Invalid G... address" }, { status: 400 });
  }
  try {
    return Response.json(await accountStatus(address));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (!body) return Response.json({ error: "Invalid JSON" }, { status: 400 });

  try {
    if (body.action === "build" || body.action === "buildSwap") {
      const address = String(body.address ?? "");
      if (!StrKey.isValidEd25519PublicKey(address)) {
        return Response.json({ error: "Invalid G... address" }, { status: 400 });
      }
      const op = body.action === "build" ? trustlineOp() : await swapOp(address, SWAP_USDC);
      const tx = await buildClassic(address, op);
      return Response.json({ xdr: tx.toXDR() });
    }

    if (body.action === "submit") {
      const tx = TransactionBuilder.fromXDR(String(body.signedXdr ?? ""), config.networkPassphrase) as Transaction;
      const ops = tx.operations;
      const op = ops[0];
      const isTrustline =
        ops.length === 1 &&
        op.type === "changeTrust" &&
        (op.line as Asset).code === "USDC" &&
        (op.line as Asset).issuer === config.usdcIssuer;
      const isSwap =
        ops.length === 1 &&
        op.type === "pathPaymentStrictReceive" &&
        op.destination === tx.source &&
        op.sendAsset.isNative() &&
        op.destAsset.code === "USDC" &&
        op.destAsset.issuer === config.usdcIssuer &&
        Number(op.sendMax) <= 100;
      if (!isTrustline && !isSwap) {
        return Response.json({ error: "Only a USDC trustline or an XLM->USDC swap can be submitted" }, { status: 400 });
      }
      return Response.json({ hash: await submitAndWait(tx) });
    }

    return Response.json({ error: "action: build | buildSwap | submit" }, { status: 400 });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
