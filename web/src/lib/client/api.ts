"use client";

import {
  getAddress,
  isConnected,
  requestAccess,
  signTransaction,
} from "@stellar/freighter-api";
import type { AgentReport, Order } from "@/lib/agent/types";

export type PublicConfig = {
  platformAddress: string | null;
  demoCounterparty: string | null;
  networkPassphrase: string;
  usdcIssuer: string;
  demoScale: number;
  trustlessWorkReady: boolean;
  passportReady: boolean;
  aiReady: boolean;
};

export type PassportView = {
  address: string;
  profile: {
    trades: number;
    asSeller: number;
    asBuyer: number;
    onTime: number;
    disputes: number;
    volumePoints: number;
    firstTradeAt: number;
    lastTradeAt: number;
  };
  score: number;
  tier: number;
  tierName: string;
  upfrontBps: number;
};

async function json<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `İstek başarısız (${res.status})`);
  return data as T;
}

export const getConfig = () => fetch("/api/config").then((r) => json<PublicConfig>(r));

// ---------- Cüzdan ----------

export async function connectWallet(): Promise<string> {
  const c = await isConnected();
  if (!c.isConnected) {
    throw new Error("Freighter bulunamadı. Tarayıcıya Freighter eklentisini kurun ve testnet'e geçin.");
  }
  const res = await requestAccess();
  if (res.error) throw new Error(String(res.error.message ?? res.error));
  return res.address;
}

export async function currentAddress(): Promise<string | null> {
  try {
    const res = await getAddress();
    return res.address || null;
  } catch {
    return null;
  }
}

// ---------- Trustless Work ----------

type TwResponse = {
  status?: string;
  unsignedTransaction?: string;
  contractId?: string;
  message?: string;
};

export async function twAction(action: string, payload: Record<string, unknown>): Promise<TwResponse> {
  const res = await fetch("/api/tw", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, payload }),
  });
  return json<TwResponse>(res);
}

/**
 * Trustless Work işlemini çalıştırır: imzasız XDR al -> Freighter ile imzala -> gönder.
 * `signer`, bu işlemi imzalaması gereken roldeki adres.
 */
export async function runEscrowTx(
  action: string,
  payload: Record<string, unknown>,
  signer: string,
  networkPassphrase: string,
): Promise<TwResponse> {
  const active = await currentAddress();
  if (active && active !== signer) {
    throw new Error(
      `Bu adımı ${short(signer)} imzalamalı. Freighter'da şu an ${short(active)} seçili; hesabı değiştirip tekrar deneyin.`,
    );
  }
  const prepared = await twAction(action, payload);
  if (!prepared.unsignedTransaction) {
    throw new Error(prepared.message ?? "Trustless Work imzasız işlem döndürmedi");
  }
  const signed = await signTransaction(prepared.unsignedTransaction, {
    networkPassphrase,
    address: signer,
  });
  if (signed.error) throw new Error(`İmza reddedildi: ${String(signed.error.message ?? signed.error)}`);
  const sent = await twAction("send", { signedXdr: signed.signedTxXdr });
  if (sent.status && sent.status !== "SUCCESS") {
    throw new Error(sent.message ?? "İşlem ağda başarısız oldu");
  }
  return { ...sent, contractId: sent.contractId ?? prepared.contractId };
}

// ---------- Cüzdan durumu ve USDC trustline ----------

export type WalletStatus = { exists: boolean; xlm: number; hasUsdcTrustline: boolean; usdc: number };

export const getWalletStatus = (address: string) =>
  fetch(`/api/trustline?address=${encodeURIComponent(address)}`).then((r) => json<WalletStatus>(r));

export async function addUsdcTrustline(address: string, networkPassphrase: string): Promise<string> {
  const built = await json<{ xdr: string }>(
    await fetch("/api/trustline", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "build", address }),
    }),
  );
  const signed = await signTransaction(built.xdr, { networkPassphrase, address });
  if (signed.error) throw new Error(`İmza reddedildi: ${String(signed.error.message ?? signed.error)}`);
  const res = await json<{ hash: string }>(
    await fetch("/api/trustline", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "submit", signedXdr: signed.signedTxXdr }),
    }),
  );
  return res.hash;
}

// ---------- Belge Ajanı ----------

export async function fetchDemoFile(name: string): Promise<File> {
  const res = await fetch(`/demo/${name}`);
  if (!res.ok) throw new Error(`Demo belgesi bulunamadı: ${name}`);
  return new File([await res.blob()], name, { type: "application/pdf" });
}

export async function agentProforma(file: File): Promise<{ order: Order; sha256: string; engine: string }> {
  const fd = new FormData();
  fd.set("mode", "proforma");
  fd.append("files", file);
  return json(await fetch("/api/agent", { method: "POST", body: fd }));
}

export async function agentCheck(
  mode: "production" | "shipment",
  order: Order,
  files: File[],
): Promise<AgentReport> {
  const fd = new FormData();
  fd.set("mode", mode);
  fd.set("order", JSON.stringify(order));
  files.forEach((f) => fd.append("files", f));
  return json(await fetch("/api/agent", { method: "POST", body: fd }));
}

// ---------- Pasaport ----------

export const getPassport = (address: string) =>
  fetch(`/api/passport?address=${encodeURIComponent(address)}`).then((r) => json<PassportView>(r));

export async function recordTrade(input: {
  escrowId: string;
  buyer: string;
  seller: string;
  amountUsd: number;
  onTime: boolean;
  disputed: boolean;
  docsHash: string;
}): Promise<{ hash: string; newSellerScore: number | null }> {
  return json(
    await fetch("/api/passport", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

// ---------- Ödeme çıkışı (simülasyon) ----------

export type PayoutResult = {
  simulated: true;
  fystack: {
    wallet: string;
    policies: { rule: string; pass: boolean }[];
    signers: string[];
    allowed: boolean;
  };
  gaian: null | {
    quoteId: string;
    orderId: string;
    settlementWallet: string;
    amountUsdc: number;
    feeUsdc: number;
    rate: number;
    rateNote: string;
    fiatCurrency: string;
    fiatAmount: number;
    timeline: { at: string; text: string }[];
  };
};

export async function simulatePayout(input: {
  amountUsdc: number;
  country: string;
  fromAddress?: string;
  bank?: Record<string, string>;
}): Promise<PayoutResult> {
  return json(
    await fetch("/api/payout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

// ---------- Yardımcılar ----------

export const short = (a?: string | null) => (a ? `${a.slice(0, 4)}…${a.slice(-4)}` : "—");

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export const explorerTx = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;
export const explorerContract = (id: string) => `https://stellar.expert/explorer/testnet/contract/${id}`;
export const escrowViewer = (id: string) => `https://viewer.trustlesswork.com/${id}`;
