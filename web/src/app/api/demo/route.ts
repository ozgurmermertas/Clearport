import { TransactionBuilder, type Keypair, type Transaction } from "@stellar/stellar-sdk";
import { config, demoKeypair } from "@/lib/server/config";
import { accountStatus, friendbot, signAndSubmit, swapOp, trustlineOp } from "@/lib/server/stellar";
import { twCall } from "@/lib/server/tw";

/**
 * HIZLI DEMO MODU (yalnızca testnet).
 * Platform anahtarından türetilen iki test hesabı (alıcı ve satıcı) kullanılır;
 * escrow işlemlerini cüzdan penceresi açmadan sunucu imzalar.
 *  GET                                   -> iki demo hesabının durumu
 *  POST {action:"setup"}                 -> fonlama, USDC trustline, alıcıya test USDC
 *  POST {action:"tw", twAction, payload, role} -> Trustless Work işlemini rolün anahtarıyla imzalayıp gönderir
 */
export const maxDuration = 120;

const ALLOWED_TW = new Set(["deploy", "fund", "changeStatus", "approve", "release", "dispute"]);
const ROLE_FIELD: Record<string, string[]> = {
  deploy: ["signer"],
  fund: ["signer"],
  changeStatus: ["serviceProvider"],
  approve: ["approver"],
  release: ["releaseSigner"],
  dispute: ["signer"],
};

function keys(): { buyer: Keypair; seller: Keypair } | null {
  if (!config.networkPassphrase.startsWith("Test SDF Network")) return null; // asla mainnet'te çalışmaz
  const buyer = demoKeypair("buyer");
  const seller = demoKeypair("seller");
  return buyer && seller ? { buyer, seller } : null;
}

export async function GET() {
  const k = keys();
  if (!k) return Response.json({ error: "Demo mode needs PLATFORM_SECRET_KEY on testnet" }, { status: 500 });
  try {
    const [buyer, seller] = await Promise.all([
      accountStatus(k.buyer.publicKey()),
      accountStatus(k.seller.publicKey()),
    ]);
    return Response.json({
      buyer: { address: k.buyer.publicKey(), ...buyer },
      seller: { address: k.seller.publicKey(), ...seller },
    });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}

export async function POST(request: Request) {
  const k = keys();
  if (!k) return Response.json({ error: "Demo mode needs PLATFORM_SECRET_KEY on testnet" }, { status: 500 });
  const body = await request.json().catch(() => null);
  if (!body) return Response.json({ error: "Invalid JSON" }, { status: 400 });

  try {
    if (body.action === "setup") {
      const steps: string[] = [];
      for (const [role, kp] of [["buyer", k.buyer], ["seller", k.seller]] as const) {
        let st = await accountStatus(kp.publicKey());
        if (!st.exists) {
          await friendbot(kp.publicKey());
          steps.push(`${role}: funded`);
          st = await accountStatus(kp.publicKey());
        }
        if (!st.hasUsdcTrustline) {
          await signAndSubmit(kp, trustlineOp());
          steps.push(`${role}: USDC trustline`);
        }
        if (role === "buyer" && st.usdc < 10) {
          await signAndSubmit(kp, await swapOp(kp.publicKey(), "20"));
          steps.push(`${role}: +20 USDC`);
        }
      }
      return Response.json({ ok: true, steps });
    }

    if (body.action === "tw") {
      const twAction = String(body.twAction ?? "");
      const role = body.role === "seller" ? "seller" : "buyer";
      const kp = k[role];
      const payload = (body.payload ?? {}) as Record<string, unknown>;
      if (!ALLOWED_TW.has(twAction)) return Response.json({ error: "Action not allowed" }, { status: 400 });
      for (const field of ROLE_FIELD[twAction]) {
        if (payload[field] !== kp.publicKey()) {
          return Response.json({ error: `${field} must be the demo ${role} address` }, { status: 400 });
        }
      }

      const prepared = await twCall(twAction, payload);
      if (!prepared.ok) return Response.json(prepared.data, { status: prepared.status });
      const unsigned = prepared.data.unsignedTransaction;
      if (typeof unsigned !== "string") {
        return Response.json({ error: "Trustless Work did not return an unsigned transaction" }, { status: 502 });
      }
      const tx = TransactionBuilder.fromXDR(unsigned, config.networkPassphrase) as Transaction;
      if (tx.source !== kp.publicKey()) {
        return Response.json({ error: "Transaction source is not the demo account" }, { status: 400 });
      }
      tx.sign(kp);
      const sent = await twCall("send", { signedXdr: tx.toXDR() });
      if (!sent.ok) return Response.json(sent.data, { status: sent.status });
      return Response.json({ ...sent.data, contractId: sent.data.contractId ?? prepared.data.contractId });
    }

    return Response.json({ error: "action: setup | tw" }, { status: 400 });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
