import "server-only";
import {
  Asset,
  BASE_FEE,
  Keypair,
  Operation,
  TransactionBuilder,
  rpc,
  type Transaction,
  type xdr,
} from "@stellar/stellar-sdk";
import { config } from "./config";

/** Hesap bakiyeleri, trustline, takas ve klasik işlem gönderimi için yardımcılar. */

export const HORIZON = process.env.HORIZON_URL?.trim() || "https://horizon-testnet.stellar.org";
export const usdcAsset = () => new Asset("USDC", config.usdcIssuer);
export const rpcServer = () => new rpc.Server(config.rpcUrl);

export type AccountStatus = { exists: boolean; xlm: number; hasUsdcTrustline: boolean; usdc: number };

type HorizonBalance = { asset_type: string; asset_code?: string; asset_issuer?: string; balance: string };

export async function accountStatus(address: string): Promise<AccountStatus> {
  const res = await fetch(`${HORIZON}/accounts/${address}`, { cache: "no-store" });
  if (res.status === 404) return { exists: false, xlm: 0, hasUsdcTrustline: false, usdc: 0 };
  if (!res.ok) throw new Error(`Horizon error (${res.status})`);
  const data = (await res.json()) as { balances: HorizonBalance[] };
  const native = data.balances.find((b) => b.asset_type === "native");
  const u = data.balances.find((b) => b.asset_code === "USDC" && b.asset_issuer === config.usdcIssuer);
  return {
    exists: true,
    xlm: Number(native?.balance ?? 0),
    hasUsdcTrustline: Boolean(u),
    usdc: Number(u?.balance ?? 0),
  };
}

export async function friendbot(address: string) {
  const res = await fetch(`https://friendbot.stellar.org/?addr=${address}`);
  if (!res.ok && res.status !== 400) throw new Error(`Friendbot error (${res.status})`);
}

export async function buildClassic(source: string, op: xdr.Operation): Promise<Transaction> {
  const account = await rpcServer().getAccount(source);
  return new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: config.networkPassphrase })
    .addOperation(op)
    .setTimeout(300)
    .build();
}

export const trustlineOp = () => Operation.changeTrust({ asset: usdcAsset() });

export async function swapOp(destination: string, usdcAmount: string) {
  const q = new URLSearchParams({
    destination_asset_type: "credit_alphanum4",
    destination_asset_code: "USDC",
    destination_asset_issuer: config.usdcIssuer,
    destination_amount: usdcAmount,
    source_assets: "native",
  });
  const res = await fetch(`${HORIZON}/paths/strict-receive?${q}`, { cache: "no-store" });
  const data = (await res.json()) as { _embedded?: { records?: { source_amount: string }[] } };
  const best = data._embedded?.records?.[0];
  if (!best) throw new Error("No XLM -> USDC liquidity on the testnet DEX right now");
  const sendMax = (Number(best.source_amount) * 1.2 + 0.01).toFixed(7);
  return Operation.pathPaymentStrictReceive({
    sendAsset: Asset.native(),
    sendMax,
    destination,
    destAsset: usdcAsset(),
    destAmount: usdcAmount,
    path: [],
  });
}

export async function submitAndWait(tx: Transaction): Promise<string> {
  const s = rpcServer();
  const sent = await s.sendTransaction(tx);
  if (sent.status === "ERROR") throw new Error("Transaction rejected by the network");
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    const res = await s.getTransaction(sent.hash);
    if (res.status === rpc.Api.GetTransactionStatus.SUCCESS) return sent.hash;
    if (res.status === rpc.Api.GetTransactionStatus.FAILED) throw new Error(`Transaction failed (${sent.hash})`);
  }
  throw new Error(`Timed out (${sent.hash})`);
}

export async function signAndSubmit(kp: Keypair, op: xdr.Operation): Promise<string> {
  const tx = await buildClassic(kp.publicKey(), op);
  tx.sign(kp);
  return submitAndWait(tx);
}
