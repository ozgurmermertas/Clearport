import "server-only";
import {
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { config, platformKeypair } from "./config";

/** Kervan Pasaportu Soroban kontratı için sunucu tarafı istemci. */

export type Profile = {
  trades: number;
  asSeller: number;
  asBuyer: number;
  onTime: number;
  disputes: number;
  volumePoints: number;
  firstTradeAt: number;
  lastTradeAt: number;
};

export type PassportView = {
  address: string;
  profile: Profile;
  score: number;
  tier: number;
  upfrontBps: number;
};

const TIER_NAMES = ["Yeni", "Bronz", "Gümüş", "Altın"];
export const tierName = (t: number) => TIER_NAMES[t] ?? "Yeni";

function server() {
  return new rpc.Server(config.rpcUrl, {
    allowHttp: config.rpcUrl.startsWith("http://"),
  });
}

function requireSetup(): { kp: Keypair; contract: Contract } {
  const kp = platformKeypair();
  if (!kp) throw new Error("PLATFORM_SECRET_KEY tanımlı değil veya geçersiz");
  if (!config.passportId) throw new Error("PASSPORT_CONTRACT_ID tanımlı değil");
  return { kp, contract: new Contract(config.passportId) };
}

async function simulate(method: string, args: xdr.ScVal[]): Promise<unknown> {
  const { kp, contract } = requireSetup();
  const s = server();
  const account = await s.getAccount(kp.publicKey());
  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: config.networkPassphrase,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();
  const sim = await s.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    throw new Error(`Simülasyon hatası (${method}): ${sim.error}`);
  }
  const retval = sim.result?.retval;
  return retval ? scValToNative(retval) : null;
}

function toNumber(v: unknown): number {
  if (typeof v === "bigint") return Number(v);
  if (typeof v === "number") return v;
  return 0;
}

export async function readPassport(address: string): Promise<PassportView> {
  const who = new Address(address).toScVal();
  const [p, score, tier, upfront] = await Promise.all([
    simulate("get_profile", [who]),
    simulate("score", [who]),
    simulate("tier", [who]),
    simulate("suggested_upfront_bps", [who]),
  ]);
  const raw = (p ?? {}) as Record<string, unknown>;
  return {
    address,
    profile: {
      trades: toNumber(raw.trades),
      asSeller: toNumber(raw.as_seller),
      asBuyer: toNumber(raw.as_buyer),
      onTime: toNumber(raw.on_time),
      disputes: toNumber(raw.disputes),
      volumePoints: toNumber(raw.volume_points),
      firstTradeAt: toNumber(raw.first_trade_at),
      lastTradeAt: toNumber(raw.last_trade_at),
    },
    score: toNumber(score),
    tier: toNumber(tier),
    upfrontBps: toNumber(upfront),
  };
}

export type RecordTradeInput = {
  escrowId: string;
  buyer: string;
  seller: string;
  /** Gerçek sipariş tutarı (USD). Kontrat yalnızca aralığını saklar. */
  amountUsd: number;
  onTime: boolean;
  disputed: boolean;
  /** 64 karakter hex SHA-256 */
  docsHash: string;
};

export async function recordTrade(input: RecordTradeInput) {
  const { kp, contract } = requireSetup();
  if (!/^[0-9a-f]{64}$/i.test(input.docsHash)) {
    throw new Error("docsHash 64 karakterlik hex olmalı");
  }
  const amount = BigInt(Math.round(input.amountUsd * 10_000_000));
  const args = [
    new Address(kp.publicKey()).toScVal(),
    nativeToScVal(input.escrowId, { type: "string" }),
    new Address(input.buyer).toScVal(),
    new Address(input.seller).toScVal(),
    nativeToScVal(amount, { type: "i128" }),
    nativeToScVal(input.onTime),
    nativeToScVal(input.disputed),
    xdr.ScVal.scvBytes(Buffer.from(input.docsHash, "hex")),
  ];

  const s = server();
  const account = await s.getAccount(kp.publicKey());
  const built = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: config.networkPassphrase,
  })
    .addOperation(contract.call("record_trade", ...args))
    .setTimeout(60)
    .build();

  const prepared = await s.prepareTransaction(built);
  prepared.sign(kp);
  const sent = await s.sendTransaction(prepared);
  if (sent.status === "ERROR") {
    throw new Error(`İşlem reddedildi: ${sent.errorResult?.toXDR("base64") ?? "bilinmiyor"}`);
  }

  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    const res = await s.getTransaction(sent.hash);
    if (res.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      const score = res.returnValue ? toNumber(scValToNative(res.returnValue)) : null;
      return { hash: sent.hash, newSellerScore: score };
    }
    if (res.status === rpc.Api.GetTransactionStatus.FAILED) {
      throw new Error(`Kontrat işlemi başarısız (hash: ${sent.hash})`);
    }
  }
  throw new Error(`İşlem zaman aşımına uğradı (hash: ${sent.hash})`);
}
