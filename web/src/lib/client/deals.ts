"use client";

import type { AgentReport, Order } from "@/lib/agent/types";
import type { PayoutResult } from "./api";

export type MilestoneKey = "production" | "shipment";

export type MilestoneState = {
  key: MilestoneKey;
  /** Escrow'a yazılan açıklama (oluşturulduğu dilde). */
  title: string;
  shareBps: number;
  amountUsd: number; // gerçek sipariş tutarı
  amountOnChain: number; // testnet ölçeğinde USDC
  report?: AgentReport;
  marked?: boolean;
  approved?: boolean;
  released?: boolean;
  disputed?: boolean;
  payout?: PayoutResult;
};

export type TxLog = { label: string; at: string; hash?: string };

export type Deal = {
  id: string;
  createdAt: string;
  order: Order;
  proformaHash: string;
  /** "demo": sunucu demo hesaplarıyla imzalar; "wallet": kullanıcının cüzdanı imzalar. */
  signMode?: "demo" | "wallet";
  demoMode: boolean;
  roles: {
    buyer: string;
    seller: string;
    platform: string;
    receiver: string;
  };
  /** Pasaport kaydında kullanılan taraflar (demo modunda alıcı türetilmiş adrestir). */
  passportParties: { buyer: string; seller: string };
  sellerScoreBefore: number;
  sellerTierBefore: string;
  upfrontBps: number;
  scale: number;
  contractId?: string;
  engagementId: string;
  funded?: boolean;
  milestones: MilestoneState[];
  log: TxLog[];
  passport?: { hash: string; newScore: number | null };
};

const KEY = "kervan.deals.v1";

export function loadDeals(): Deal[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Deal[]) : [];
  } catch {
    return [];
  }
}

export function saveDeals(deals: Deal[]) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(deals));
  } catch {
    // Tarayıcı depolaması kapalıysa siparişler yalnızca bu oturumda kalır
  }
}

/** Satıcının itibar katmanına göre üretim (peşin) payı. Yeni satıcıda da en az %10. */
export function splitForTier(upfrontBps: number): number {
  return Math.max(upfrontBps, 1_000);
}

export const round7 = (n: number) => Math.round(n * 1e7) / 1e7;
export const usd = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
