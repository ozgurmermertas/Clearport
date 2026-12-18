"use client";

import { useState } from "react";
import {
  agentCheck,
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
import { round7, usd, type Deal, type MilestoneState } from "@/lib/client/deals";
import { AgentReportView } from "./AgentReportView";
import { PassportCard } from "./PassportCard";
import { PayoutView } from "./PayoutView";

const DEMO_SETS: Record<MilestoneState["key"], { label: string; files: string[]; tone: "ok" | "bad" }[]> = {
  production: [{ label: "Demo üretim raporu", files: ["production-report.pdf"], tone: "ok" }],
  shipment: [
    {
      label: "Doğru belge seti",
      files: ["commercial-invoice.pdf", "packing-list.pdf", "bill-of-lading.pdf", "certificate-of-origin.pdf"],
      tone: "ok",
    },
    {
      label: "Hatalı konşimentoyla",
      files: ["commercial-invoice.pdf", "packing-list.pdf", "bill-of-lading-hatali.pdf", "certificate-of-origin.pdf"],
      tone: "bad",
    },
  ],
};

export function DealView({
  deal,
  config,
  onChange,
  onBack,
}: {
  deal: Deal;
  config: PublicConfig;
  onChange: (d: Deal) => void;
  onBack: () => void;
}) {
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
    runEscrowTx(action, payload, signer, config.networkPassphrase);

  // ---- 1. Escrow kurulumu ----
  async function deploy() {
    const res = await step("Escrow oluşturuluyor: Freighter'da imzalayın…", () =>
      tx(
        "deploy",
        {
          signer: roles.buyer,
          engagementId: deal.engagementId,
          title: `Kervan ${order.proformaNo}`,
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
      setError("Escrow oluşturuldu ama kontrat kimliği dönmedi. Trustless Work panelinden kontrol edin.");
      return;
    }
    update((d) => (d.contractId = res.contractId), `Escrow kontratı oluşturuldu (${short(res.contractId)})`);
  }

  async function fund() {
    const res = await step("Escrow fonlanıyor: Freighter'da imzalayın…", () =>
      tx("fund", { contractId: deal.contractId, signer: roles.buyer, amount: totalOnChain }, roles.buyer),
    );
    if (res) update((d) => (d.funded = true), `${totalOnChain} USDC escrow'a kilitlendi`);
  }

  // ---- 2. Milestone işlemleri ----
  async function check(i: number, files: File[]) {
    const m = deal.milestones[i];
    const report = await step("Belge Ajanı belgeleri karşılaştırıyor…", () => agentCheck(m.key, order, files));
    if (report) {
      update(
        (d) => (d.milestones[i].report = report),
        `Belge Ajanı (${m.key === "production" ? "üretim" : "sevkiyat"}): ${report.verdictText}`,
      );
    }
  }

  async function runDemo(i: number, files: string[]) {
    const loaded = await step("Demo belgeleri yükleniyor…", () => Promise.all(files.map(fetchDemoFile)));
    if (loaded) await check(i, loaded);
  }

  async function mark(i: number) {
    const m = deal.milestones[i];
    const res = await step("Satıcı milestone'u kanıtla işaretliyor…", () =>
      tx(
        "changeStatus",
        {
          contractId: deal.contractId,
          milestoneIndex: String(i),
          newStatus: "Tamamlandı",
          newEvidence: m.report!.evidence,
          serviceProvider: roles.seller,
        },
        roles.seller,
      ),
    );
    if (res) update((d) => (d.milestones[i].marked = true), `Milestone ${i + 1} işaretlendi (kanıt: belge hash'i)`);
  }

  async function approve(i: number) {
    const res = await step("Alıcı onaylıyor…", () =>
      tx("approve", { contractId: deal.contractId, milestoneIndex: String(i), approver: roles.buyer }, roles.buyer),
    );
    if (res) update((d) => (d.milestones[i].approved = true), `Milestone ${i + 1} onaylandı`);
  }

  async function release(i: number) {
    const res = await step("Ödeme serbest bırakılıyor…", () =>
      tx(
        "release",
        { contractId: deal.contractId, milestoneIndex: String(i), releaseSigner: roles.buyer },
        roles.buyer,
      ),
    );
    if (res) {
      update(
        (d) => (d.milestones[i].released = true),
        `Milestone ${i + 1}: ${deal.milestones[i].amountOnChain} USDC satıcıya serbest bırakıldı`,
      );
    }
  }

  async function dispute(i: number) {
    const res = await step("İtiraz başlatılıyor…", () =>
      tx("dispute", { contractId: deal.contractId, milestoneIndex: String(i), signer: roles.buyer }, roles.buyer),
    );
    if (res) {
      update(
        (d) => (d.milestones[i].disputed = true),
        `Milestone ${i + 1} için itiraz başlatıldı: para hakem kararına kadar kilitli`,
      );
    }
  }

  async function payout(i: number) {
    const m = deal.milestones[i];
    const res = await step("Fystack ve Gaian ödeme çıkışı (simülasyon)…", () =>
      simulatePayout({ amountUsdc: m.amountOnChain, country: "VN", fromAddress: roles.receiver }),
    );
    if (res) update((d) => (d.milestones[i].payout = res), `Tedarikçiye yerel para ödemesi (simülasyon)`);
  }

  // ---- 3. Pasaport ----
  const allReleased = deal.milestones.every((m) => m.released);
  const anyDisputed = deal.milestones.some((m) => m.disputed);
  const shipReport = deal.milestones[1].report;

  async function writePassport() {
    const hashes = deal.milestones.map((m) => m.report?.docsHash).filter(Boolean) as string[];
    const docsHash = hashes.length ? await sha256Hex(hashes.sort().join("\n")) : deal.proformaHash;
    const res = await step("Ticaret Kervan Pasaportu'na yazılıyor…", () =>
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
    update((d) => (d.passport = { hash: res.hash, newScore: res.newSellerScore }), "Ticaret Pasaport'a yazıldı", res.hash);
    const view = await step("Pasaport okunuyor…", () => getPassport(deal.passportParties.seller));
    if (view) setPassportAfter(view);
  }

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <button className="text-sm text-ink-500 hover:text-ink-900" onClick={onBack}>← Siparişler</button>
          <h2 className="font-[family-name:var(--font-display)] text-2xl">
            {order.proformaNo}: {order.quantity.toLocaleString("tr-TR")} {order.unit}
          </h2>
          <p className="text-sm text-ink-700">
            {order.seller} ({order.sellerCountry}) → {order.buyer} ({order.buyerCountry}) · {usd(order.total)}
          </p>
        </div>
        {deal.contractId && (
          <a className="btn btn-ghost" href={escrowViewer(deal.contractId)} target="_blank" rel="noreferrer">
            Escrow'u herkese açık görüntüle ↗
          </a>
        )}
      </div>

      {!chainReady && (
        <p className="rounded-lg bg-[#fbf0cf] px-3 py-2 text-sm text-[#7a5a0c]">
          Trustless Work API anahtarı tanımlı değil. Belge Ajanı çalışır ama zincir işlemleri devre dışı.
        </p>
      )}

      {/* Escrow */}
      <Step n={1} title="Escrow: para kilitlenir" done={!!deal.funded}>
        <p className="text-sm text-ink-700">
          Trustless Work çok aşamalı (multi-release) escrow: üretim %{deal.upfrontBps / 100} (
          {deal.milestones[0].amountOnChain} USDC), sevkiyat %{(10_000 - deal.upfrontBps) / 100} (
          {deal.milestones[1].amountOnChain} USDC). Satıcının itibarı ({deal.sellerTierBefore}, {deal.sellerScoreBefore}{" "}
          puan) bu oranı belirledi.
        </p>
        <RoleList deal={deal} />
        <div className="mt-3 flex flex-wrap gap-2">
          <button className="btn btn-dark" disabled={!chainReady || !!busy || !!deal.contractId} onClick={deploy}>
            {deal.contractId ? "Escrow oluşturuldu ✓" : "Escrow'u oluştur (alıcı imzalar)"}
          </button>
          <button
            className="btn btn-primary"
            disabled={!chainReady || !!busy || !deal.contractId || deal.funded}
            onClick={fund}
          >
            {deal.funded ? "Fonlandı ✓" : `${totalOnChain} USDC kilitle`}
          </button>
        </div>
        {deal.funded && (
          <p className="mt-2 text-xs text-oasis-600">
            Tedarikçi paranın kilitlendiğini Escrow Viewer'dan kendisi doğrulayabilir; peşinat istemeden üretime başlar.
          </p>
        )}
      </Step>

      {deal.milestones.map((m, i) => {
        const enabled = !!deal.funded && (i === 0 || !!deal.milestones[0].released);
        const stop = m.report?.verdict === "stop";
        return (
          <Step key={m.key} n={i + 2} title={`${m.title} · ${m.amountOnChain} USDC`} done={!!m.released} muted={!enabled}>
            <p className="text-sm text-ink-700">
              {m.key === "production"
                ? "Satıcı üretim/kalite raporunu yükler. Belge Ajanı raporu sipariş şartlarıyla karşılaştırır."
                : "Satıcı ticari fatura, çeki listesi, konşimento ve menşe şahadetnamesini yükler. Ajan tüm belgeleri çapraz kontrol eder."}
            </p>

            <div className="mt-3 flex flex-wrap gap-2">
              <label className={`btn btn-ghost ${enabled ? "cursor-pointer" : "pointer-events-none opacity-45"}`}>
                Belge yükle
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
                  {s.label}
                </button>
              ))}
            </div>

            {m.report && <div className="mt-3"><AgentReportView report={m.report} /></div>}

            <div className="mt-3 flex flex-wrap gap-2">
              <button
                className="btn btn-dark"
                disabled={!chainReady || !enabled || !!busy || !m.report || stop || m.marked || m.disputed}
                onClick={() => mark(i)}
                title={stop ? "Belge Ajanı kritik tutarsızlık buldu" : undefined}
              >
                {m.marked ? "İşaretlendi ✓" : "Kanıtla işaretle (satıcı)"}
              </button>
              <button
                className="btn btn-dark"
                disabled={!chainReady || !!busy || !m.marked || m.approved || m.disputed}
                onClick={() => approve(i)}
              >
                {m.approved ? "Onaylandı ✓" : "Onayla (alıcı)"}
              </button>
              <button
                className="btn btn-primary"
                disabled={!chainReady || !!busy || !m.approved || m.released || m.disputed}
                onClick={() => release(i)}
              >
                {m.released ? "Serbest bırakıldı ✓" : "Ödemeyi serbest bırak"}
              </button>
              {stop && !m.disputed && !m.released && (
                <button className="btn btn-ghost !text-alert-600" disabled={!chainReady || !!busy} onClick={() => dispute(i)}>
                  İtiraz başlat
                </button>
              )}
            </div>
            {stop && !m.disputed && (
              <p className="mt-2 text-xs text-alert-600">
                Kritik tutarsızlık olduğu için satıcı bu milestone'u işaretleyemez. Düzeltilmiş belgeleri yüklemesi
                gerekir; ya da alıcı itiraz başlatır ve para hakem kararına kadar kilitli kalır.
              </p>
            )}
            {m.disputed && <p className="mt-2 text-sm font-semibold text-alert-600">İtiraz açık: para hakem kararına kadar kilitli.</p>}

            {m.released && (
              <div className="mt-4">
                {!m.payout ? (
                  <button className="btn btn-ghost" disabled={!!busy} onClick={() => payout(i)}>
                    Tedarikçiye yerel parayla öde (Fystack → Gaian, simülasyon)
                  </button>
                ) : (
                  <PayoutView payout={m.payout} />
                )}
              </div>
            )}
          </Step>
        );
      })}

      <Step n={4} title="Kervan Pasaportu: itibar kaydı" done={!!deal.passport}>
        <p className="text-sm text-ink-700">
          Ticaret bitince sonucu (zamanında mı, itiraz var mı, tutar aralığı, belge seti parmak izi) Soroban üzerindeki
          Pasaport kontratına yazılır. Tam tutar yazılmaz; yalnızca aralığı saklanır.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            className="btn btn-primary"
            disabled={!config.passportReady || !!busy || !!deal.passport || !(allReleased || anyDisputed)}
            onClick={writePassport}
          >
            {deal.passport ? "Pasaport'a yazıldı ✓" : "Ticareti Pasaport'a yaz"}
          </button>
          {deal.passport && (
            <a className="text-sm text-clay-600 underline" href={explorerTx(deal.passport.hash)} target="_blank" rel="noreferrer">
              İşlemi Stellar Expert'te gör ↗
            </a>
          )}
        </div>
        {!config.passportReady && (
          <p className="mt-2 text-xs text-ink-500">Pasaport kontratı .env.local'de ayarlanınca etkinleşir.</p>
        )}
        {passportAfter && (
          <div className="mt-3">
            <PassportCard view={passportAfter} title="Satıcının güncel Pasaportu" previousScore={deal.sellerScoreBefore} />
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
        <summary className="cursor-pointer font-semibold">İşlem geçmişi</summary>
        <ol className="mt-2 space-y-1">
          {deal.log.map((l, i) => (
            <li key={i} className="flex gap-2">
              <span className="mono text-xs text-ink-500">{new Date(l.at).toLocaleTimeString("tr-TR")}</span>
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
  const r = deal.roles;
  const rows: [string, string][] = [
    ["Alıcı (onaylayan + ödeme serbest bırakan)", r.buyer],
    ["Satıcı (milestone işaretleyen)", r.seller],
    ["Ödeme alan", r.receiver],
    ["Platform + hakem (Kervan)", r.platform],
  ];
  return (
    <dl className="mt-3 grid gap-1 text-xs sm:grid-cols-2">
      {rows.map(([k, v]) => (
        <div key={k} className="flex gap-2">
          <dt className="text-ink-500">{k}:</dt>
          <dd className="mono">{short(v)}</dd>
        </div>
      ))}
      {deal.demoMode && <p className="text-ink-500 sm:col-span-2">Tek cüzdan demo modu açık.</p>}
    </dl>
  );
}
