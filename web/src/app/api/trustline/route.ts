import type { NextRequest } from "next/server";
import {
  Asset,
  BASE_FEE,
  Operation,
  StrKey,
  TransactionBuilder,
  rpc,
  type Transaction,
} from "@stellar/stellar-sdk";
import { config } from "@/lib/server/config";

/**
 * Cüzdan yardımcısı:
 *  GET  ?address=G...                 -> XLM / USDC bakiyesi ve trustline durumu (Horizon)
 *  POST {action:"build", address}     -> USDC trustline için imzasız işlem (XDR)
 *  POST {action:"buildSwap", address}  -> testnet borsasında XLM -> 20 USDC takası için imzasız işlem
 *  POST {action:"submit", signedXdr}  -> imzalı işlemi ağa gönderir
 * Gönderim yalnızca tek bir USDC trustline işlemine ya da hesabın kendisine
 * USDC getiren tek bir XLM->USDC takasına izin verir.
 */
const SWAP_USDC = "20";
const HORIZON = process.env.HORIZON_URL?.trim() || "https://horizon-testnet.stellar.org";
const usdc = () => new Asset("USDC", config.usdcIssuer);
const server = () => new rpc.Server(config.rpcUrl);

type HorizonBalance = { asset_type: string; asset_code?: string; asset_issuer?: string; balance: string };

export async function GET(request: NextRequest) {
  const address = request.nextUrl.searchParams.get("address") ?? "";
  if (!StrKey.isValidEd25519PublicKey(address)) {
    return Response.json({ error: "Geçerli bir G... adresi girin" }, { status: 400 });
  }
  try {
    const res = await fetch(`${HORIZON}/accounts/${address}`, { cache: "no-store" });
    if (res.status === 404) {
      return Response.json({ exists: false, xlm: 0, hasUsdcTrustline: false, usdc: 0 });
    }
    if (!res.ok) throw new Error(`Horizon hatası (${res.status})`);
    const data = (await res.json()) as { balances: HorizonBalance[] };
    const native = data.balances.find((b) => b.asset_type === "native");
    const u = data.balances.find((b) => b.asset_code === "USDC" && b.asset_issuer === config.usdcIssuer);
    return Response.json({
      exists: true,
      xlm: Number(native?.balance ?? 0),
      hasUsdcTrustline: Boolean(u),
      usdc: Number(u?.balance ?? 0),
    });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (!body) return Response.json({ error: "Geçersiz JSON" }, { status: 400 });

  try {
    if (body.action === "build") {
      const address = String(body.address ?? "");
      if (!StrKey.isValidEd25519PublicKey(address)) {
        return Response.json({ error: "Geçerli bir G... adresi girin" }, { status: 400 });
      }
      const account = await server().getAccount(address);
      const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: config.networkPassphrase })
        .addOperation(Operation.changeTrust({ asset: usdc() }))
        .setTimeout(300)
        .build();
      return Response.json({ xdr: tx.toXDR() });
    }

    if (body.action === "buildSwap") {
      const address = String(body.address ?? "");
      if (!StrKey.isValidEd25519PublicKey(address)) {
        return Response.json({ error: "Geçerli bir G... adresi girin" }, { status: 400 });
      }
      const q = new URLSearchParams({
        destination_asset_type: "credit_alphanum4",
        destination_asset_code: "USDC",
        destination_asset_issuer: config.usdcIssuer,
        destination_amount: SWAP_USDC,
        source_assets: "native",
      });
      const res = await fetch(`${HORIZON}/paths/strict-receive?${q}`, { cache: "no-store" });
      const data = (await res.json()) as { _embedded?: { records?: { source_amount: string }[] } };
      const best = data._embedded?.records?.[0];
      if (!best) throw new Error("Testnet borsasında şu an XLM -> USDC likiditesi bulunamadı");
      const sendMax = (Number(best.source_amount) * 1.2 + 0.01).toFixed(7); // %20 kayma payı
      const account = await server().getAccount(address);
      const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: config.networkPassphrase })
        .addOperation(
          Operation.pathPaymentStrictReceive({
            sendAsset: Asset.native(),
            sendMax,
            destination: address,
            destAsset: usdc(),
            destAmount: SWAP_USDC,
            path: [],
          }),
        )
        .setTimeout(300)
        .build();
      return Response.json({ xdr: tx.toXDR(), sendMax, usdc: SWAP_USDC });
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
        return Response.json({ error: "Yalnızca USDC trustline veya XLM->USDC takası gönderilebilir" }, { status: 400 });
      }

      const s = server();
      const sent = await s.sendTransaction(tx);
      if (sent.status === "ERROR") throw new Error("İşlem ağ tarafından reddedildi");
      for (let i = 0; i < 30; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        const res = await s.getTransaction(sent.hash);
        if (res.status === rpc.Api.GetTransactionStatus.SUCCESS) return Response.json({ hash: sent.hash });
        if (res.status === rpc.Api.GetTransactionStatus.FAILED) throw new Error(`İşlem başarısız (${sent.hash})`);
      }
      throw new Error(`Zaman aşımı (${sent.hash})`);
    }

    return Response.json({ error: "action: build | submit" }, { status: 400 });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
