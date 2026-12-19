"use client";

import { useEffect, useState } from "react";
import {
  agentCheck,
  getEscrowState,
  runDemoTx,
  escrowViewer,
  explorerTx,
  fetchDemoFile,
  getPassport,
  recordTrade,
  runEscrowTx,
  sha256Hex,
  short,
  simulatePayout,
  type PassportView,
  type PublicConfig,
} from "@/lib/client/api";
import { inviteLink, round7, usd, type Deal, type MilestoneState } from "@/lib/client/deals";
import { useI18n, type I18nKey } from "@/lib/i18n";
import { AgentReportView } from "./AgentReportView";
import { PassportCard } from "./PassportCard";
import { PayoutView } from "./PayoutView";

const DEMO_SETS: Record<MilestoneState["key"], { label: I18nKey; files: string[]; tone: "ok" | "bad" }[]> = {
  production: [{ label: "deal.demoProd", files: ["production-report.pdf"], tone: "ok" }],
  shipment: [
    {
      label: "deal.demoOk",
      files: ["commercial-invoice.pdf", "packing-list.pdf", "bill-of-lading.pdf", "certificate-of-origin.pdf"],
      tone: "ok",
    },
    {
      label: "deal.demoBad",
      files: ["commercial-invoice.pdf", "packing-list.pdf", "bill-of-lading-hatali.pdf", "certificate-of-origin.pdf"],
      tone: "bad",
    },
  ],
};

type Role = "buyer" | "seller" | "observer";

export function DealView({
  deal,
  config,
  address,
  fromInvite,
  onChange,
  onBack,
}: {
  deal: Deal;
  config: PublicConfig;
  address: string | null;
  fromInvite?: boolean;
  onChange: (d: Deal) => void;
  onBack: () => void;
}) {
  const { t, lang, locale } = useI18n();
  const isDemo = deal.signMode === "demo";
  const canSwitch = isDemo || deal.demoMode;
  const ownRole: Role =
    address === deal.roles.buyer ? "buyer" : address === deal.roles.seller ? "seller" : "observer";
  const [viewAs, setViewAs] = useState<Role>(fromInvite ? "seller" : "buyer");
  const role: Role = canSwitch ? viewAs : ownRole;
  const asBuyer = role === "buyer";
  const asSeller = role === "seller";
  const [notice, setNotice] = useState<string | null>(fromInvite ? t("invite.opened") : null);
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [passportAfter, setPassportAfter] = useState<PassportView | null>(null);
  const chainReady = config.trustlessWorkReady;
  const { order, roles } = deal;
  const totalOnChain = round7(deal.milestones.reduce((s, m) => s + m.amountOnChain, 0));

  function update(mut: (d: Deal) => void, logLabel?: string, hash?: string) {
    const next: Deal = structuredClone(deal);
    mut(next);
    if (logLabel) next.log = [...next.log, { label: logLabel, at: new Date().toISOString(), hash }];
    onChange(next);
    return next;
  }

  async function step<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(label);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError((e as Error).message);
      return undefined;
    } finally {
      setBusy(null);
    }
  }

  const tx = (action: string, payload: Record<string, unknown>, signer: string) =>
    isDemo
      ? runDemoTx(action, payload, signer === roles.seller && action === "changeStatus" ? "seller" : "buyer")
      : runEscrowTx(action, payload, signer, config.networkPassphrase);
  const sig = isDemo ? "" : t("busy.sign");

  // ---- Zincirden durum ----
  async function sync() {
    if (!deal.contractId) return;
    const st = await step(t("sync.busy"), () => getEscrowState(deal.contractId!));
    if (!st) return;
    update((d) => {
      d.funded = d.funded || st.balance > 0 || st.milestones.some((m) => m.released);
      st.milestones.forEach((m, i) => {
        const x = d.milestones[i];
        if (!x) return;
        x.marked = x.marked || m.marked;
        x.approved = x.approved || m.approved;
        x.released = x.released || m.released;
        x.disputed = x.disputed || m.disputed;
      });
    });
    setNotice(t("sync.ok"));
  }

  useEffect(() => {
    if (fromInvite && deal.contractId && chainReady) sync();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function invite() {
    const url = inviteLink(deal);
    setInviteUrl(url);
    try {
      await navigator.clipboard.writeText(url);
      setNotice(t("invite.copied"));
    } catch {
      setNotice(null);
    }
  }

  // ---- 1. Escrow kurulumu ----
  async function deploy() {
    const res = await step(t("busy.deploy") + sig, () =>
      tx(
        "deploy",
        {
          signer: roles.buyer,
          engagementId: deal.engagementId,
          title: `Clearport ${order.proformaNo}`,
          description: `${order.quantity} ${order.unit} ${order.product} | ${order.seller} -> ${order.buyer}`,
          roles: {
            approver: roles.buyer,
            serviceProvider: roles.seller,
            platformAddress: roles.platform,
            releaseSigner: roles.buyer,
            disputeResolver: roles.platform,
          },
          platformFee: 0.5,
          trustline: { address: config.usdcIssuer, symbol: "USDC" },
          milestones: deal.milestones.map((m) => ({
            description: m.title,
            amount: m.amountOnChain,
            receiver: roles.receiver,
          })),
        },
        roles.buyer,
      ),
    );
    if (!res) return;
    if (!res.contractId) {
      setError(t("err.noContract"));
      return;
    }
    update((d) => (d.contractId = res.contractId), t("log.deployed", { id: short(res.contractId) }));
  }

  async function fund() {
    const res = await step(t("busy.fund") + sig, () =>
      tx("fund", { contractId: deal.contractId, signer: roles.buyer, amount: totalOnChain }, roles.buyer),
    );
    if (res) update((d) => (d.funded = true), t("log.funded", { n: totalOnChain }));
  }

  // ---- 2. Milestone işlemleri ----
  async function check(i: number, files: File[]) {
    const m = deal.milestones[i];
    const report = await step(t("busy.check"), () => agentCheck(m.key, order, files, lang));
    if (report) {
      update(
        (d) => (d.milestones[i].report = report),
        t("log.agent", { m: t(m.key === "production" ? "deal.m.production" : "deal.m.shipment"), v: report.verdictText }),
      );
    }
  }

  async function runDemo(i: number, files: string[]) {
    const loaded = await step(t("busy.demoDocs"), () => Promise.all(files.map(fetchDemoFile)));
    if (loaded) await check(i, loaded);
  }

  async function mark(i: number) {
    const m = deal.milestones[i];
    const res = await step(t("busy.mark") + sig, () =>
      tx(
        "changeStatus",
        {
          contractId: deal.contractId,
          milestoneIndex: String(i),
          newStatus: lang === "en" ? "Completed" : "Tamamlandı",
          newEvidence: m.report!.evidence,
          serviceProvider: roles.seller,
        },
        roles.seller,
      ),
    );
    if (res) update((d) => (d.milestones[i].marked = true), t("log.marked", { i: i + 1 }));
  }

  async function approve(i: number) {
    const res = await step(t("busy.approve") + sig, () =>
      tx("approve", { contractId: deal.contractId, milestoneIndex: String(i), approver: roles.buyer }, roles.buyer),
    );
    if (res) update((d) => (d.milestones[i].approved = true), t("log.approved", { i: i + 1 }));
  }

  async function release(i: number) {
    const res = await step(t("busy.release") + sig, () =>
      tx(
        "release",
        { contractId: deal.contractId, milestoneIndex: String(i), releaseSigner: roles.buyer },
        roles.buyer,
      ),
    );
    if (res) {
      update(
        (d) => (d.milestones[i].released = true),
        t("log.released", { i: i + 1, n: deal.milestones[i].amountOnChain }),
      );
    }
  }

  async function dispute(i: number) {
    const res = await step(t("busy.dispute") + sig, () =>
      tx("dispute", { contractId: deal.contractId, milestoneIndex: String(i), signer: roles.buyer }, roles.buyer),
    );
    if (res) {
      update(
        (d) => (d.milestones[i].disputed = true),
        t("log.disputed", { i: i + 1 }),
      );
    }
  }

  async function payout(i: number) {
    const m = deal.milestones[i];
    const res = await step(t("busy.payout"), () =>
      simulatePayout({ amountUsdc: m.amountOnChain, country: "VN", fromAddress: roles.receiver, lang }),
    );
    if (res) update((d) => (d.milestones[i].payout = res), t("log.payout"));
  }

  // ---- 3. Pasaport ----
  const allReleased = deal.milestones.every((m) => m.released);
  const anyDisputed = deal.milestones.some((m) => m.disputed);
  const shipReport = deal.milestones[1].report;

  async function writePassport() {
    const hashes = deal.milestones.map((m) => m.report?.docsHash).filter(Boolean) as string[];
    const docsHash = hashes.length ? await sha256Hex(hashes.sort().join("\n")) : deal.proformaHash;
    const res = await step(t("busy.record"), () =>
      recordTrade({
        escrowId: deal.contractId ?? deal.engagementId,
        buyer: deal.passportParties.buyer,
        seller: deal.passportParties.seller,
        amountUsd: order.total,
        onTime: anyDisputed ? false : shipReport?.onTime ?? true,
        disputed: anyDisputed,
        docsHash,
      }),
    );
    if (!res) return;
    update((d) => (d.passport = { hash: res.hash, newScore: res.newSellerScore }), t("log.passport"), res.hash);
    const view = await step(t("busy.readPassport"), () => getPassport(deal.passportParties.seller));
    if (view) setPassportAfter(view);
  }

  function waitText(m: MilestoneState, enabled: boolean): string | null {
    if (m.released) return null;
    if (!deal.funded) return null;
    if (!enabled) return t("wait.prev");
    if (m.disputed) return null;
    if (!m.marked) return asSeller ? null : t("wait.docs");
    if (!m.released) return asBuyer ? null : t("wait.approve");
    return null;
  }

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <button className="text-sm text-ink-500 hover:text-ink-900" onClick={onBack}>{t("deal.back")}</button>
          <h2 className="font-[family-name:var(--font-display)] text-2xl">
            {order.proformaNo}: {order.quantity.toLocaleString(locale)} {order.unit}
          </h2>
          <p className="text-sm text-ink-700">
            {order.seller} ({order.sellerCountry}) → {order.buyer} ({order.buyerCountry}) · {usd(order.total)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {asBuyer && (
            <button className="btn btn-dark" onClick={invite}>{t("invite.btn")}</button>
          )}
          {deal.contractId && chainReady && (
            <button className="btn btn-ghost" disabled={!!busy} onClick={sync}>{t("sync.btn")}</button>
          )}
          {deal.contractId && (
            <a className="btn btn-ghost" href={escrowViewer(deal.contractId)} target="_blank" rel="noreferrer">
              {t("deal.viewer")}
            </a>
          )}
        </div>
      </div>

      <div className="card flex flex-wrap items-center justify-between gap-3 px-5 py-3">
        {canSwitch ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-semibold">{t("role.viewAs")}</span>
            <div className="flex rounded-full border border-sand-300 p-0.5 text-sm font-semibold" role="group">
              {(["buyer", "seller"] as Role[]).map((r) => (
                <button
                  key={r}
                  onClick={() => setViewAs(r)}
                  aria-pressed={viewAs === r}
                  className={`rounded-full px-3.5 py-1 ${viewAs === r ? "bg-clay-600 text-white" : "text-ink-500 hover:text-ink-900"}`}
                >
                  {t(r === "buyer" ? "role.buyer" : "role.seller")}
                </button>
              ))}
            </div>
            <span className="text-xs text-ink-500">{t("role.demoNote")}</span>
          </div>
        ) : (
          <p className="text-sm">
            <span className="font-semibold">{t("role.you")}</span>{" "}
            <span className={role === "observer" ? "text-ink-500" : "font-semibold text-clay-600"}>
              {t(role === "buyer" ? "role.buyer" : role === "seller" ? "role.seller" : "role.observer")}
            </span>
            {role === "observer" && <span className="ml-2 text-xs text-ink-500">{t("role.observerNote")}</span>}
          </p>
        )}
      </div>

      {notice && <p className="rounded-lg bg-oasis-100 px-3 py-2 text-sm text-oasis-600">{notice}</p>}
      {inviteUrl && (
        <div className="rounded-lg border border-sand-200 bg-sand-50 p-3 text-xs">
          <p className="font-semibold">{t("invite.manual")}</p>
          <input className="input mono mt-1 w-full text-xs" readOnly value={inviteUrl} onFocus={(e) => e.target.select()} />
          <p className="mt-1 text-ink-500">{t("invite.note")}</p>
        </div>
      )}

      {!chainReady && (
        <p className="rounded-lg bg-[#fbf0cf] px-3 py-2 text-sm text-[#7a5a0c]">
          {t("deal.twMissing")}
        </p>
      )}
      {isDemo && <p className="rounded-lg bg-oasis-100 px-3 py-2 text-sm text-oasis-600">{t("deal.modeDemo")}</p>}

      {/* Escrow */}
      <Step n={1} title={t("deal.s1")} done={!!deal.funded}>
        <p className="text-sm text-ink-700">
          {t("deal.s1d", {
            up: deal.upfrontBps / 100,
            a: deal.milestones[0].amountOnChain,
            rest: (10_000 - deal.upfrontBps) / 100,
            b: deal.milestones[1].amountOnChain,
            tier: deal.sellerTierBefore,
            score: deal.sellerScoreBefore,
          })}
        </p>
        <RoleList deal={deal} />
        {!asBuyer && !deal.funded && <p className="mt-3 text-sm text-ink-500">⏳ {t("wait.fund")}</p>}
        {asBuyer && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button className="btn btn-dark" disabled={!chainReady || !!busy || !!deal.contractId} onClick={deploy}>
            {deal.contractId ? t("deal.deployed") : t("deal.deploy")}
          </button>
          <button
            className="btn btn-primary"
            disabled={!chainReady || !!busy || !deal.contractId || deal.funded}
            onClick={fund}
          >
            {deal.funded ? t("deal.funded") : t("deal.fund", { n: totalOnChain })}
          </button>
        </div>
        )}
        {deal.funded && (
          <p className="mt-2 text-xs text-oasis-600">
            {t("deal.fundedNote")}
          </p>
        )}
      </Step>

      {deal.milestones.map((m, i) => {
        const enabled = !!deal.funded && (i === 0 || !!deal.milestones[0].released);
        const stop = m.report?.verdict === "stop";
        return (
          <Step key={m.key} n={i + 2} title={`${t(m.key === "production" ? "deal.m.production" : "deal.m.shipment")} · ${m.amountOnChain} USDC`} done={!!m.released} muted={!enabled}>
            <p className="text-sm text-ink-700">
              {t(m.key === "production" ? "deal.m.productionD" : "deal.m.shipmentD")}
            </p>

            {waitText(m, enabled) && <p className="mt-3 text-sm text-ink-500">⏳ {waitText(m, enabled)}</p>}

            {asSeller && !m.marked && (
            <div className="mt-3 flex flex-wrap gap-2">
              <label className={`btn btn-ghost ${enabled ? "cursor-pointer" : "pointer-events-none opacity-45"}`}>
                {t("deal.upload")}
                <input
                  type="file"
                  multiple
                  accept=".pdf,.txt"
                  className="hidden"
                  disabled={!enabled}
                  onChange={(e) => e.target.files && e.target.files.length && check(i, Array.from(e.target.files))}
                />
              </label>
              {DEMO_SETS[m.key].map((s) => (
                <button
                  key={s.label}
                  className={`btn ${s.tone === "bad" ? "btn-ghost !text-alert-600 !border-alert-600/40" : "btn-ghost"}`}
                  disabled={!enabled || !!busy || m.marked}
                  onClick={() => runDemo(i, s.files)}
                >
                  {t(s.label)}
                </button>
              ))}
            </div>
            )}

            {m.report && <div className="mt-3"><AgentReportView report={m.report} /></div>}

            <div className="mt-3 flex flex-wrap gap-2">
              {asSeller && (
              <button
                className="btn btn-dark"
                disabled={!chainReady || !enabled || !!busy || !m.report || stop || m.marked || m.disputed}
                onClick={() => mark(i)}
                title={stop ? t("agent.v.stop") : undefined}
              >
                {m.marked ? t("deal.marked") : t("deal.mark")}
              </button>
              )}
              {asBuyer && (
              <>
              <button
                className="btn btn-dark"
                disabled={!chainReady || !!busy || !m.marked || m.approved || m.disputed}
                onClick={() => approve(i)}
              >
                {m.approved ? t("deal.approved") : t("deal.approve")}
              </button>
              <button
                className="btn btn-primary"
                disabled={!chainReady || !!busy || !m.approved || m.released || m.disputed}
                onClick={() => release(i)}
              >
                {m.released ? t("deal.released") : t("deal.release")}
              </button>
              </>
              )}
              {asBuyer && stop && !m.disputed && !m.released && (
                <button className="btn btn-ghost !text-alert-600" disabled={!chainReady || !!busy} onClick={() => dispute(i)}>
                  {t("deal.dispute")}
                </button>
              )}
            </div>
            {stop && !m.disputed && (
              <p className="mt-2 text-xs text-alert-600">
                {t("deal.stopHint")}
              </p>
            )}
            {m.disputed && <p className="mt-2 text-sm font-semibold text-alert-600">{t("deal.disputed")}</p>}

            {m.released && (asSeller || m.payout) && (
              <div className="mt-4">
                {!m.payout ? (
                  <button className="btn btn-ghost" disabled={!!busy} onClick={() => payout(i)}>
                    {t("deal.payout")}
                  </button>
                ) : (
                  <PayoutView payout={m.payout} />
                )}
              </div>
            )}
          </Step>
        );
      })}

      <Step n={4} title={t("deal.s4")} done={!!deal.passport}>
        <p className="text-sm text-ink-700">
          {t("deal.s4d")}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            className="btn btn-primary"
            disabled={role === "observer" || !config.passportReady || !!busy || !!deal.passport || !(allReleased || anyDisputed)}
            onClick={writePassport}
          >
            {deal.passport ? t("deal.recorded") : t("deal.record")}
          </button>
          {deal.passport && (
            <a className="text-sm text-clay-600 underline" href={explorerTx(deal.passport.hash)} target="_blank" rel="noreferrer">
              {t("deal.explorer")}
            </a>
          )}
        </div>
        {!config.passportReady && (
          <p className="mt-2 text-xs text-ink-500">{t("deal.passportNotSet")}</p>
        )}
        {passportAfter && (
          <div className="mt-3">
            <PassportCard view={passportAfter} title={t("deal.passportAfter")} previousScore={deal.sellerScoreBefore} />
          </div>
        )}
      </Step>

      {busy && (
        <p className="sticky bottom-4 rounded-lg bg-ink-900 px-4 py-2.5 text-sm text-white shadow-lg" role="status">
          {busy}
        </p>
      )}
      {error && (
        <p className="sticky bottom-4 rounded-lg bg-alert-100 px-4 py-2.5 text-sm text-alert-600 shadow" role="alert">
          {error}
        </p>
      )}

      <details className="card p-4 text-sm">
        <summary className="cursor-pointer font-semibold">{t("deal.history")}</summary>
        <ol className="mt-2 space-y-1">
          {deal.log.map((l, i) => (
            <li key={i} className="flex gap-2">
              <span className="mono text-xs text-ink-500">{new Date(l.at).toLocaleTimeString(locale)}</span>
              <span>{l.label}</span>
            </li>
          ))}
        </ol>
      </details>
    </section>
  );
}

function Step({
  n,
  title,
  done,
  muted,
  children,
}: {
  n: number;
  title: string;
  done?: boolean;
  muted?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={`card p-5 ${muted ? "opacity-60" : ""}`}>
      <div className="mb-2 flex items-center gap-3">
        <span
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
            done ? "bg-oasis-600 text-white" : "bg-sand-100 text-ink-700"
          }`}
        >
          {done ? "✓" : n}
        </span>
        <h3 className="font-semibold">{title}</h3>
      </div>
      {children}
    </div>
  );
}

function RoleList({ deal }: { deal: Deal }) {
  const { t } = useI18n();
  const r = deal.roles;
  const rows: [string, string][] = [
    [t("deal.roles.buyer"), r.buyer],
    [t("deal.roles.seller"), r.seller],
    [t("deal.roles.receiver"), r.receiver],
    [t("deal.roles.platform"), r.platform],
  ];
  return (
    <dl className="mt-3 grid gap-1 text-xs sm:grid-cols-2">
      {rows.map(([k, v]) => (
        <div key={k} className="flex gap-2">
          <dt className="text-ink-500">{k}:</dt>
          <dd className="mono">{short(v)}</dd>
        </div>
      ))}
      {deal.demoMode && <p className="text-ink-500 sm:col-span-2">{t("deal.singleWallet")}</p>}
    </dl>
  );
}
