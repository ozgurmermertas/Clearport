"use client";

import { useEffect, useState } from "react";
import type { Order } from "@/lib/agent/types";
import {
  agentProforma,
  fetchDemoFile,
  getPassport,
  short,
  type DemoStatus,
  type PassportView,
  type PublicConfig,
} from "@/lib/client/api";
import { round7, splitForTier, usd, type Deal } from "@/lib/client/deals";
import { useI18n, type I18nKey } from "@/lib/i18n";
import { isDemoReady } from "./DemoPanel";
import { PassportCard } from "./PassportCard";

export function NewDeal({
  config,
  address,
  demo,
  initialMode,
  onCreate,
  onCancel,
}: {
  config: PublicConfig;
  address: string | null;
  demo: DemoStatus | null;
  initialMode: "demo" | "wallet";
  onCreate: (deal: Deal) => void;
  onCancel: () => void;
}) {
  const { t, lang, locale } = useI18n();
  const [order, setOrder] = useState<Order | null>(null);
  const [proformaHash, setProformaHash] = useState("");
  const [engine, setEngine] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"demo" | "wallet">(initialMode);
  const [singleWallet, setSingleWallet] = useState(true);
  const [sellerInput, setSellerInput] = useState("");
  const [passport, setPassport] = useState<PassportView | null>(null);

  const demoReady = isDemoReady(demo);
  const demoAcc = config.demoAccounts;
  const buyer = mode === "demo" ? demoAcc?.buyer ?? "" : address ?? "";
  const seller = mode === "demo" ? demoAcc?.seller ?? "" : singleWallet ? address ?? "" : sellerInput.trim();

  async function readProforma(file: File) {
    setBusy(t("new.reading"));
    setError(null);
    try {
      const res = await agentProforma(file, lang);
      setOrder(res.order);
      setProformaHash(res.sha256);
      setEngine(res.engine);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function lookupSeller(addr: string) {
    if (!addr || !config.passportReady) {
      setPassport(null);
      return;
    }
    setBusy(t("new.readingPassport"));
    setError(null);
    try {
      setPassport(await getPassport(addr));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  // Demo modunda satıcının Pasaportunu otomatik oku
  useEffect(() => {
    if (order && mode === "demo" && demoAcc?.seller) lookupSeller(demoAcc.seller);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order, mode, demoAcc?.seller]);

  const upfrontBps = splitForTier(passport?.upfrontBps ?? 0);
  const tierLabel = t(`tier.${passport?.tier ?? 0}` as I18nKey);
  const canCreate = !!order && !!buyer && !!seller && !busy && (mode === "wallet" || demoReady);

  function create() {
    if (!order || !buyer || !seller) return;
    const platform = config.platformAddress ?? buyer;
    const scale = config.demoScale;
    const prodUsd = Math.round(order.total * upfrontBps) / 10_000;
    const shipUsd = Math.round((order.total - prodUsd) * 100) / 100;
    const singleParty = mode === "wallet" && singleWallet;
    const deal: Deal = {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      order,
      proformaHash,
      signMode: mode,
      demoMode: singleParty,
      roles: { buyer, seller, platform, receiver: seller },
      passportParties: { buyer: singleParty ? config.demoCounterparty ?? platform : buyer, seller },
      sellerScoreBefore: passport?.score ?? 0,
      sellerTierBefore: tierLabel,
      upfrontBps,
      scale,
      engagementId: `KRV-${order.proformaNo}-${Date.now().toString(36).slice(-5)}`,
      milestones: [
        {
          key: "production",
          title: t("deal.m.production"),
          shareBps: upfrontBps,
          amountUsd: prodUsd,
          amountOnChain: round7(prodUsd * scale),
        },
        {
          key: "shipment",
          title: t("deal.m.shipment"),
          shareBps: 10_000 - upfrontBps,
          amountUsd: shipUsd,
          amountOnChain: round7(shipUsd * scale),
        },
      ],
      log: [{ label: t("log.created"), at: new Date().toISOString() }],
    };
    onCreate(deal);
  }

  return (
    <section className="space-y-5">
      <div className="flex items-center justify-between">
        <h2 className="font-[family-name:var(--font-display)] text-2xl">{t("new.title")}</h2>
        <button className="btn btn-ghost" onClick={onCancel}>{t("new.cancel")}</button>
      </div>

      <div className="card p-5">
        <p className="text-xs font-semibold uppercase tracking-wider text-ink-500">{t("new.s1")}</p>
        <p className="mt-1 text-sm text-ink-700">{t("new.s1d")}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <label className="btn btn-ghost cursor-pointer">
            {t("new.upload")}
            <input
              type="file"
              accept=".pdf,.txt"
              className="hidden"
              onChange={(e) => e.target.files?.[0] && readProforma(e.target.files[0])}
            />
          </label>
          <button className="btn btn-dark" disabled={!!busy} onClick={async () => readProforma(await fetchDemoFile("proforma.pdf"))}>
            {t("new.useDemo")}
          </button>
        </div>

        {order && (
          <div className="mt-4 rounded-xl border border-sand-200 bg-sand-50 p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">{order.proformaNo}</p>
              <span className="text-xs text-ink-500">{engine === "claude" ? t("new.readClaude") : t("new.readRules")}</span>
            </div>
            <dl className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">
              <Row k={t("new.f.seller")} v={`${order.seller} (${order.sellerCountry})`} />
              <Row k={t("new.f.buyer")} v={`${order.buyer} (${order.buyerCountry})`} />
              <Row k={t("new.f.product")} v={order.product} />
              <Row k={t("new.f.hs")} v={order.hsCode} />
              <Row k={t("new.f.qty")} v={`${order.quantity.toLocaleString(locale)} ${order.unit}`} />
              <Row k={t("new.f.price")} v={`${order.currency} ${order.unitPrice}`} />
              <Row k={t("new.f.total")} v={usd(order.total)} />
              <Row k={t("new.f.incoterm")} v={order.incoterm} />
              <Row k={t("new.f.route")} v={`${order.portOfLoading} → ${order.portOfDischarge}`} />
              <Row k={t("new.f.shipBy")} v={order.shipBy} />
            </dl>
          </div>
        )}
      </div>

      {order && (
        <div className="card p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-ink-500">{t("new.s2")}</p>

          <fieldset className="mt-3 space-y-2 text-sm">
            <label className="flex items-start gap-2">
              <input
                type="radio"
                name="mode"
                className="mt-1"
                disabled={!demoAcc}
                checked={mode === "demo"}
                onChange={() => {
                  setMode("demo");
                  setPassport(null);
                }}
              />
              <span>{t("new.modeDemo")}</span>
            </label>
            <label className="flex items-start gap-2">
              <input
                type="radio"
                name="mode"
                className="mt-1"
                checked={mode === "wallet"}
                onChange={() => {
                  setMode("wallet");
                  setPassport(null);
                }}
              />
              <span>{t("new.modeWallet")}</span>
            </label>
          </fieldset>

          {mode === "wallet" && (
            <label className="mt-3 flex items-start gap-2 pl-6 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={singleWallet}
                onChange={(e) => {
                  setSingleWallet(e.target.checked);
                  setPassport(null);
                }}
              />
              <span>{t("new.singleWallet")}</span>
            </label>
          )}

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div>
              <p className="text-xs text-ink-500">{t("new.buyerRole")}</p>
              <p className="mono text-sm">{buyer ? short(buyer) : mode === "demo" ? "—" : t("new.notConnected")}</p>
            </div>
            <div>
              <p className="text-xs text-ink-500">{t("new.sellerRole")}</p>
              {mode === "wallet" && !singleWallet ? (
                <input
                  className="input mono"
                  placeholder={t("new.sellerPh")}
                  value={sellerInput}
                  onChange={(e) => {
                    setSellerInput(e.target.value);
                    setPassport(null);
                  }}
                />
              ) : (
                <p className="mono text-sm">{seller ? short(seller) : "—"}</p>
              )}
            </div>
          </div>

          {mode === "wallet" && (
            <button className="btn btn-ghost mt-3" disabled={!seller || !!busy} onClick={() => lookupSeller(seller)}>
              {t("new.readPassport")}
            </button>
          )}
          {mode === "demo" && !demoReady && <p className="mt-3 text-sm text-alert-600">{t("new.demoNotReady")}</p>}
          {!config.passportReady && <p className="mt-2 text-xs text-ink-500">{t("new.passportNotSet")}</p>}

          {passport && (
            <div className="mt-3">
              <PassportCard view={passport} title={t("new.sellerPassport")} />
            </div>
          )}

          <div className="mt-4 rounded-xl border border-clay-500/30 bg-clay-100/60 p-4 text-sm">
            <p className="font-semibold">{t("new.termsTitle")}</p>
            <p className="mt-1 text-ink-700">
              {t("new.terms", { tier: tierLabel, up: upfrontBps / 100, rest: (10_000 - upfrontBps) / 100 })}
            </p>
            <p className="mt-2 text-xs text-ink-500">
              {t("new.scale", {
                n: Math.round(1 / config.demoScale),
                total: usd(order.total),
                usdc: round7(order.total * config.demoScale),
              })}
            </p>
          </div>

          <div className="mt-4 flex justify-end">
            <button className="btn btn-primary" disabled={!canCreate} onClick={create}>{t("new.create")}</button>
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
