"use client";

import { useState } from "react";
import type { Order } from "@/lib/agent/types";
import {
  agentProforma,
  fetchDemoFile,
  getPassport,
  short,
  type PassportView,
  type PublicConfig,
} from "@/lib/client/api";
import { round7, splitForTier, usd, type Deal } from "@/lib/client/deals";
import { PassportCard } from "./PassportCard";

export function NewDeal({
  config,
  address,
  onCreate,
  onCancel,
}: {
  config: PublicConfig;
  address: string | null;
  onCreate: (deal: Deal) => void;
  onCancel: () => void;
}) {
  const [order, setOrder] = useState<Order | null>(null);
  const [proformaHash, setProformaHash] = useState("");
  const [engine, setEngine] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [demoMode, setDemoMode] = useState(true);
  const [sellerInput, setSellerInput] = useState("");
  const [passport, setPassport] = useState<PassportView | null>(null);

  const seller = demoMode ? address ?? "" : sellerInput.trim();

  async function readProforma(file: File) {
    setBusy("Belge Ajanı proformayı okuyor…");
    setError(null);
    try {
      const res = await agentProforma(file);
      setOrder(res.order);
      setProformaHash(res.sha256);
      setEngine(res.engine);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function lookupSeller() {
    if (!seller) return;
    setError(null);
    if (!config.passportReady) {
      setPassport(null);
      return;
    }
    setBusy("Satıcının Kervan Pasaportu okunuyor…");
    try {
      setPassport(await getPassport(seller));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const upfrontBps = splitForTier(passport?.upfrontBps ?? 0);

  function create() {
    if (!order || !address || !seller) return;
    const platform = config.platformAddress ?? address;
    const prodShare = upfrontBps;
    const scale = config.demoScale;
    const prodUsd = Math.round(order.total * prodShare) / 10_000;
    const shipUsd = Math.round((order.total - prodUsd) * 100) / 100;
    const passportBuyer = demoMode ? config.demoCounterparty ?? platform : address;
    const deal: Deal = {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      order,
      proformaHash,
      demoMode,
      roles: { buyer: address, seller, platform, receiver: seller },
      passportParties: { buyer: passportBuyer, seller },
      sellerScoreBefore: passport?.score ?? 0,
      sellerTierBefore: passport?.tierName ?? "Yeni",
      upfrontBps: prodShare,
      scale,
      engagementId: `KRV-${order.proformaNo}-${Date.now().toString(36).slice(-5)}`,
      milestones: [
        {
          key: "production",
          title: "Üretim tamamlandı + kalite kontrol",
          shareBps: prodShare,
          amountUsd: prodUsd,
          amountOnChain: round7(prodUsd * scale),
        },
        {
          key: "shipment",
          title: "Sevkiyat: konşimento ve ticari belgeler",
          shareBps: 10_000 - prodShare,
          amountUsd: shipUsd,
          amountOnChain: round7(shipUsd * scale),
        },
      ],
      log: [{ label: "Sipariş oluşturuldu", at: new Date().toISOString() }],
    };
    onCreate(deal);
  }

  return (
    <section className="space-y-5">
      <div className="flex items-center justify-between">
        <h2 className="font-[family-name:var(--font-display)] text-2xl">Yeni sipariş</h2>
        <button className="btn btn-ghost" onClick={onCancel}>Vazgeç</button>
      </div>

      {/* 1. Proforma */}
      <div className="card p-5">
        <p className="text-xs font-semibold uppercase tracking-wider text-ink-500">1. Proforma fatura</p>
        <p className="mt-1 text-sm text-ink-700">
          Belge Ajanı proformayı okur ve escrow'un şartlarını (miktar, fiyat, limanlar, son sevkiyat tarihi) çıkarır.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <label className="btn btn-ghost cursor-pointer">
            Proforma yükle (PDF)
            <input
              type="file"
              accept=".pdf,.txt"
              className="hidden"
              onChange={(e) => e.target.files?.[0] && readProforma(e.target.files[0])}
            />
          </label>
          <button
            className="btn btn-dark"
            disabled={!!busy}
            onClick={async () => readProforma(await fetchDemoFile("proforma.pdf"))}
          >
            Demo proformayı kullan
          </button>
        </div>

        {order && (
          <div className="mt-4 rounded-xl border border-sand-200 bg-sand-50 p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">{order.proformaNo}</p>
              <span className="text-xs text-ink-500">
                {engine === "claude" ? "Claude ile okundu" : "Kural tabanlı okuma"}
              </span>
            </div>
            <dl className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">
              <Row k="Satıcı" v={`${order.seller} (${order.sellerCountry})`} />
              <Row k="Alıcı" v={`${order.buyer} (${order.buyerCountry})`} />
              <Row k="Ürün" v={order.product} />
              <Row k="HS kodu" v={order.hsCode} />
              <Row k="Miktar" v={`${order.quantity.toLocaleString("tr-TR")} ${order.unit}`} />
              <Row k="Birim fiyat" v={`${order.currency} ${order.unitPrice}`} />
              <Row k="Toplam" v={usd(order.total)} />
              <Row k="Teslim şekli" v={order.incoterm} />
              <Row k="Rota" v={`${order.portOfLoading} → ${order.portOfDischarge}`} />
              <Row k="Son sevkiyat" v={order.shipBy} />
            </dl>
          </div>
        )}
      </div>

      {/* 2. Taraflar */}
      {order && (
        <div className="card p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-ink-500">2. Taraflar ve itibar</p>
          <label className="mt-3 flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={demoMode}
              onChange={(e) => {
                setDemoMode(e.target.checked);
                setPassport(null);
              }}
            />
            <span>
              <b>Tek cüzdanla demo</b>: alıcı, satıcı ve onaylayan rolleri bağlı cüzdanınız olur. Pasaport kaydında
              alıcı olarak türetilmiş bir demo adresi kullanılır.
            </span>
          </label>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <p className="text-xs text-ink-500">Alıcı (onaylar, öder)</p>
              <p className="mono text-sm">{address ? short(address) : "Cüzdan bağlı değil"}</p>
            </div>
            <div>
              <p className="text-xs text-ink-500">Satıcı / tedarikçi (belge yükler, ödeme alır)</p>
              {demoMode ? (
                <p className="mono text-sm">{address ? short(address) : "—"}</p>
              ) : (
                <input
                  className="input mono"
                  placeholder="G... satıcı adresi"
                  value={sellerInput}
                  onChange={(e) => {
                    setSellerInput(e.target.value);
                    setPassport(null);
                  }}
                />
              )}
            </div>
          </div>

          <button className="btn btn-ghost mt-3" disabled={!seller || !!busy} onClick={lookupSeller}>
            Satıcının Pasaportunu oku
          </button>
          {!config.passportReady && (
            <p className="mt-2 text-xs text-ink-500">
              Pasaport kontratı ayarlanmamış (.env.local). Satıcı "Yeni" kabul edilir.
            </p>
          )}

          {passport && <div className="mt-3"><PassportCard view={passport} title="Satıcının Pasaportu" /></div>}

          <div className="mt-4 rounded-xl border border-clay-500/30 bg-clay-100/60 p-4 text-sm">
            <p className="font-semibold">İtibar şartları belirledi</p>
            <p className="mt-1 text-ink-700">
              Satıcı {passport ? `"${passport.tierName}"` : '"Yeni"'} seviyesinde. Üretim aşamasında
              <b> %{upfrontBps / 100}</b>, sevkiyat belgeleri onaylanınca <b>%{(10_000 - upfrontBps) / 100}</b> serbest
              bırakılır.
            </p>
            <p className="mt-2 text-xs text-ink-500">
              Testnet ölçeği 1/{Math.round(1 / config.demoScale)}: {usd(order.total)} tutarındaki sipariş escrow'a{" "}
              {round7(order.total * config.demoScale)} USDC olarak kilitlenir.
            </p>
          </div>

          <div className="mt-4 flex justify-end">
            <button className="btn btn-primary" disabled={!address || !seller || !!busy} onClick={create}>
              Siparişi oluştur
            </button>
          </div>
        </div>
      )}

      {busy && <p className="text-sm text-ink-500" role="status">{busy}</p>}
      {error && <p className="rounded-lg bg-alert-100 px-3 py-2 text-sm text-alert-600" role="alert">{error}</p>}
    </section>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex gap-2">
      <dt className="w-24 shrink-0 text-ink-500">{k}</dt>
      <dd className="text-ink-900">{v || "—"}</dd>
    </div>
  );
}
