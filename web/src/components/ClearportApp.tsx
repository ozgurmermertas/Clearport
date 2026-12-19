"use client";

import { useCallback, useEffect, useState } from "react";
import {
  connectWallet,
  currentAddress,
  disconnectWallet,
  getConfig,
  getPassport,
  short,
  type DemoStatus,
  type PassportView,
  type PublicConfig,
} from "@/lib/client/api";
import { loadDeals, readInvite, saveDeals, usd, type Deal } from "@/lib/client/deals";
import { I18nProvider, useI18n, type Lang } from "@/lib/i18n";
import { DealView } from "./DealView";
import { DemoPanel } from "./DemoPanel";
import { NewDeal } from "./NewDeal";
import { PassportCard } from "./PassportCard";
import { WalletPanel } from "./WalletPanel";

type Tab = "home" | "orders" | "passport";
type View = { name: Tab } | { name: "new"; mode: "demo" | "wallet" } | { name: "deal"; id: string; fromInvite?: boolean };

export function ClearportApp() {
  return (
    <I18nProvider>
      <App />
    </I18nProvider>
  );
}

function App() {
  const { t } = useI18n();
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [view, setView] = useState<View>({ name: "home" });
  const [demo, setDemo] = useState<DemoStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const stored = loadDeals();
    const invited = readInvite(window.location.hash);
    if (invited) {
      const next = stored.some((d) => d.id === invited.id) ? stored : [invited, ...stored];
      saveDeals(next);
      setDeals(next);
      setView({ name: "deal", id: invited.id, fromInvite: true });
      window.history.replaceState(null, "", window.location.pathname);
    } else {
      setDeals(stored);
    }
    getConfig().then(setConfig).catch((e) => setError(e.message));
    currentAddress().then(setAddress);
  }, []);

  const onDemoStatus = useCallback((s: DemoStatus | null) => setDemo(s), []);

  function upsert(deal: Deal) {
    setDeals((prev) => {
      const next = prev.some((d) => d.id === deal.id) ? prev.map((d) => (d.id === deal.id ? deal : d)) : [deal, ...prev];
      saveDeals(next);
      return next;
    });
  }

  async function connect() {
    setError(null);
    try {
      setAddress(await connectWallet());
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function disconnect() {
    await disconnectWallet();
    setAddress(null);
  }

  const active = view.name === "deal" ? deals.find((d) => d.id === view.id) : undefined;
  const tab: Tab = view.name === "new" || view.name === "deal" ? "orders" : view.name;
  const demoAvailable = !!config?.demoAccounts;

  function startNew(mode: "demo" | "wallet") {
    if (mode === "wallet" && !address) {
      connect();
      return;
    }
    setView({ name: "new", mode });
  }

  return (
    <div className="mx-auto max-w-5xl px-4 pb-24 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3 py-5">
        <button className="flex items-center gap-2.5 text-left" onClick={() => setView({ name: "home" })}>
          <Logo />
          <div>
            <p className="font-[family-name:var(--font-display)] text-xl font-bold leading-none">Clearport</p>
            <p className="text-xs text-ink-500">{t("app.tagline")}</p>
          </div>
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <LangToggle />
          <span className="rounded-full border border-sand-300 px-2.5 py-1 text-xs text-ink-500">{t("app.testnet")}</span>
          {address ? (
            <button
              className="mono rounded-full bg-ink-900 px-3 py-1.5 text-xs text-white"
              onClick={disconnect}
              title={t("wallet.disconnect")}
            >
              {short(address)} ✕
            </button>
          ) : (
            <button className="btn btn-dark" onClick={connect}>{t("wallet.connect")}</button>
          )}
        </div>
      </header>

      <nav className="mb-6 flex gap-1 border-b border-sand-200" aria-label="Main">
        {(
          [
            ["home", t("nav.home")],
            ["orders", `${t("nav.orders")}${deals.length ? ` (${deals.length})` : ""}`],
            ["passport", t("nav.passport")],
          ] as [Tab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setView({ name: key })}
            aria-current={tab === key ? "page" : undefined}
            className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors ${
              tab === key ? "border-clay-600 text-ink-900" : "border-transparent text-ink-500 hover:text-ink-900"
            }`}
          >
            {label}
          </button>
        ))}
      </nav>

      {error && <p className="mb-4 rounded-lg bg-alert-100 px-3 py-2 text-sm text-alert-600" role="alert">{error}</p>}

      {!config ? (
        <p className="text-sm text-ink-500">{t("app.loading")}</p>
      ) : view.name === "new" ? (
        <NewDeal
          config={config}
          address={address}
          demo={demo}
          initialMode={view.mode}
          onCancel={() => setView({ name: "orders" })}
          onCreate={(d) => {
            upsert(d);
            setView({ name: "deal", id: d.id });
          }}
        />
      ) : active ? (
        <DealView
          key={active.id}
          deal={active}
          config={config}
          address={address}
          fromInvite={view.name === "deal" && view.fromInvite}
          onChange={upsert}
          onBack={() => setView({ name: "orders" })}
        />
      ) : view.name === "orders" ? (
        <Orders deals={deals} onNew={() => startNew(demoAvailable ? "demo" : "wallet")} onOpen={(id) => setView({ name: "deal", id })} />
      ) : view.name === "passport" ? (
        <PassportLookup ready={config.passportReady} defaultAddress={address} demoSeller={config.demoAccounts?.seller ?? null} />
      ) : (
        <Home
          config={config}
          address={address}
          demoAvailable={demoAvailable}
          onDemoStatus={onDemoStatus}
          onStart={startNew}
        />
      )}
    </div>
  );
}

function LangToggle() {
  const { lang, setLang } = useI18n();
  return (
    <div className="flex rounded-full border border-sand-300 p-0.5 text-xs font-semibold" role="group" aria-label="Language">
      {(["tr", "en"] as Lang[]).map((l) => (
        <button
          key={l}
          onClick={() => setLang(l)}
          aria-pressed={lang === l}
          className={`rounded-full px-2.5 py-1 ${lang === l ? "bg-ink-900 text-white" : "text-ink-500 hover:text-ink-900"}`}
        >
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

function Home({
  config,
  address,
  demoAvailable,
  onDemoStatus,
  onStart,
}: {
  config: PublicConfig;
  address: string | null;
  demoAvailable: boolean;
  onDemoStatus: (s: DemoStatus | null) => void;
  onStart: (mode: "demo" | "wallet") => void;
}) {
  const { t } = useI18n();
  const steps = [1, 2, 3, 4, 5] as const;
  return (
    <div className="space-y-6">
      <section className="card overflow-hidden">
        <div className="grid gap-6 p-6 sm:p-8 md:grid-cols-[1.3fr_1fr]">
          <div>
            <h1 className="font-[family-name:var(--font-display)] text-3xl leading-tight sm:text-4xl">{t("home.title")}</h1>
            <p className="mt-3 text-ink-700">
              {t("home.body1")}
              <b>{t("home.passportName")}</b>
              {t("home.body2")}
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              {demoAvailable && (
                <button className="btn btn-primary" onClick={() => onStart("demo")}>{t("home.startDemo")}</button>
              )}
              <button className={`btn ${demoAvailable ? "btn-ghost" : "btn-primary"}`} onClick={() => onStart("wallet")}>
                {t("home.startWallet")}
              </button>
            </div>
          </div>
          <ol className="space-y-3 text-sm">
            {steps.map((i) => (
              <li key={i} className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-clay-100 text-xs font-bold text-clay-600">
                  {i}
                </span>
                <div>
                  <p className="font-semibold">{t(`home.step${i}.t`)}</p>
                  <p className="text-ink-500">{t(`home.step${i}.d`)}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
        <div className="flex flex-wrap gap-2 border-t border-sand-200 bg-sand-50 px-6 py-3 text-xs">
          <Chip ok={config.trustlessWorkReady} label={t("chip.tw")} />
          <Chip ok={config.passportReady} label={t("chip.passport")} />
          <Chip ok={config.aiReady} label={t("chip.ai")} optional />
          <Chip ok label={t("chip.sim")} />
        </div>
      </section>

      {demoAvailable && <DemoPanel onStatus={onDemoStatus} />}
      {address && <WalletPanel address={address} networkPassphrase={config.networkPassphrase} />}
    </div>
  );
}

function Orders({ deals, onNew, onOpen }: { deals: Deal[]; onNew: () => void; onOpen: (id: string) => void }) {
  const { t } = useI18n();
  return (
    <section>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-[family-name:var(--font-display)] text-xl">{t("orders.title")}</h2>
        <button className="btn btn-primary" onClick={onNew}>{t("orders.new")}</button>
      </div>
      {deals.length === 0 ? (
        <p className="text-sm text-ink-500">{t("orders.empty")}</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {deals.map((d) => {
            const done = d.milestones.filter((m) => m.released).length;
            return (
              <li key={d.id}>
                <button className="card w-full p-4 text-left hover:border-clay-500" onClick={() => onOpen(d.id)}>
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold">{d.order.proformaNo}</p>
                    <span className="rounded-full bg-sand-100 px-2 py-0.5 text-[11px] text-ink-500">
                      {d.signMode === "demo" ? t("orders.modeDemo") : t("orders.modeWallet")}
                    </span>
                  </div>
                  <p className="text-sm text-ink-700">
                    {d.order.seller} → {d.order.buyer}
                  </p>
                  <p className="mt-1 text-xs text-ink-500">
                    {usd(d.order.total)} · {t("orders.progress", { done })}
                    {d.passport ? t("orders.passportDone") : ""}
                  </p>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function PassportLookup({
  ready,
  defaultAddress,
  demoSeller,
}: {
  ready: boolean;
  defaultAddress: string | null;
  demoSeller: string | null;
}) {
  const { t } = useI18n();
  const [addr, setAddr] = useState("");
  const [view, setView] = useState<PassportView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function lookup(a: string) {
    setAddr(a);
    setBusy(true);
    setError(null);
    try {
      setView(await getPassport(a.trim()));
    } catch (e) {
      setError((e as Error).message);
      setView(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h2 className="font-[family-name:var(--font-display)] text-xl">{t("pp.title")}</h2>
      <p className="mt-1 text-sm text-ink-700">{t("pp.desc")}</p>
      <form
        className="mt-3 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          lookup(addr);
        }}
      >
        <input
          className="input mono max-w-xl flex-1"
          placeholder={t("pp.placeholder")}
          value={addr}
          onChange={(e) => setAddr(e.target.value)}
          aria-label="Stellar address"
        />
        <button className="btn btn-dark" disabled={!ready || busy || !addr}>{t("pp.query")}</button>
        {defaultAddress && (
          <button type="button" className="btn btn-ghost" disabled={!ready || busy} onClick={() => lookup(defaultAddress)}>
            {t("pp.mine")}
          </button>
        )}
        {demoSeller && (
          <button type="button" className="btn btn-ghost" disabled={!ready || busy} onClick={() => lookup(demoSeller)}>
            {t("pp.demoSeller")}
          </button>
        )}
      </form>
      {!ready && <p className="mt-2 text-xs text-ink-500">{t("pp.notReady")}</p>}
      {error && <p className="mt-2 text-sm text-alert-600">{error}</p>}
      {view && (
        <div className="mt-3 max-w-xl">
          <PassportCard view={view} />
        </div>
      )}
    </section>
  );
}

function Chip({ ok, label, optional }: { ok: boolean; label: string; optional?: boolean }) {
  const { t } = useI18n();
  return (
    <span
      className={`rounded-full border px-2.5 py-1 ${
        ok ? "border-oasis-600/30 bg-oasis-100 text-oasis-600" : "border-sand-300 bg-white text-ink-500"
      }`}
    >
      {ok ? "●" : "○"} {label}
      {!ok && (optional ? t("chip.optional") : t("chip.notSet"))}
    </span>
  );
}

function Logo() {
  return (
    <svg viewBox="0 0 40 40" className="h-10 w-10" aria-hidden>
      <rect width="40" height="40" rx="10" fill="var(--color-ink-900)" />
      <path d="M8 27 Q14 13 20 20 Q26 27 32 13" fill="none" stroke="var(--color-clay-500)" strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="12" cy="29" r="1.8" fill="var(--color-sand-200)" />
      <circle cx="20" cy="29" r="1.8" fill="var(--color-sand-200)" />
      <circle cx="28" cy="29" r="1.8" fill="var(--color-sand-200)" />
    </svg>
  );
}
