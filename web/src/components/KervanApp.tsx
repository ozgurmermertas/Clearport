"use client";

import { useEffect, useState } from "react";
import {
  connectWallet,
  currentAddress,
  getConfig,
  getPassport,
  short,
  type PassportView,
  type PublicConfig,
} from "@/lib/client/api";
import { loadDeals, saveDeals, usd, type Deal } from "@/lib/client/deals";
import { DealView } from "./DealView";
import { NewDeal } from "./NewDeal";
import { PassportCard } from "./PassportCard";
import { WalletPanel } from "./WalletPanel";

type View = { name: "home" } | { name: "new" } | { name: "deal"; id: string };

export function KervanApp() {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [view, setView] = useState<View>({ name: "home" });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDeals(loadDeals());
    getConfig().then(setConfig).catch((e) => setError(e.message));
    currentAddress().then(setAddress);
  }, []);

  function upsert(deal: Deal) {
    setDeals((prev) => {
      const next = prev.some((d) => d.id === deal.id)
        ? prev.map((d) => (d.id === deal.id ? deal : d))
        : [deal, ...prev];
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

  const active = view.name === "deal" ? deals.find((d) => d.id === view.id) : undefined;

  return (
    <div className="mx-auto max-w-5xl px-4 pb-24 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3 py-6">
        <button className="flex items-center gap-2.5 text-left" onClick={() => setView({ name: "home" })}>
          <Logo />
          <div>
            <p className="font-[family-name:var(--font-display)] text-xl font-bold leading-none">Kervan</p>
            <p className="text-xs text-ink-500">KOBİ'ler için taşınabilir ticari itibar</p>
          </div>
        </button>
        <div className="flex items-center gap-2">
          <span className="rounded-full border border-sand-300 px-2.5 py-1 text-xs text-ink-500">Stellar Testnet</span>
          {address ? (
            <span className="mono rounded-full bg-ink-900 px-3 py-1.5 text-xs text-white">{short(address)}</span>
          ) : (
            <button className="btn btn-dark" onClick={connect}>Freighter'ı bağla</button>
          )}
        </div>
      </header>

      {error && <p className="mb-4 rounded-lg bg-alert-100 px-3 py-2 text-sm text-alert-600" role="alert">{error}</p>}

      {!config ? (
        <p className="text-sm text-ink-500">Yükleniyor…</p>
      ) : view.name === "new" ? (
        <NewDeal
          config={config}
          address={address}
          onCancel={() => setView({ name: "home" })}
          onCreate={(d) => {
            upsert(d);
            setView({ name: "deal", id: d.id });
          }}
        />
      ) : active ? (
        <DealView deal={active} config={config} onChange={upsert} onBack={() => setView({ name: "home" })} />
      ) : (
        <Home
          config={config}
          address={address}
          deals={deals}
          onNew={() => setView({ name: "new" })}
          onOpen={(id) => setView({ name: "deal", id })}
          onConnect={connect}
        />
      )}
    </div>
  );
}

function Home({
  config,
  address,
  deals,
  onNew,
  onOpen,
  onConnect,
}: {
  config: PublicConfig;
  address: string | null;
  deals: Deal[];
  onNew: () => void;
  onOpen: (id: string) => void;
  onConnect: () => void;
}) {
  return (
    <div className="space-y-8">
      <section className="card overflow-hidden">
        <div className="grid gap-6 p-6 sm:p-8 md:grid-cols-[1.3fr_1fr]">
          <div>
            <h1 className="font-[family-name:var(--font-display)] text-3xl leading-tight sm:text-4xl">
              Birbirini tanımayan iki KOBİ, bankasız ve güvenle ticaret yapsın.
            </h1>
            <p className="mt-3 text-ink-700">
              Ödeme Stellar'da escrow'a kilitlenir, sevkiyat belgelerini Belge Ajanı kontrol eder, tedarikçi kendi
              parasını alır. Her başarılı ticaret firmanın <b>Kervan Pasaportu</b>'na yazılır. Bu sicil hiçbir platforma
              kilitli değildir.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              {address ? (
                <button className="btn btn-primary" onClick={onNew}>Yeni sipariş başlat</button>
              ) : (
                <button className="btn btn-primary" onClick={onConnect}>Freighter'ı bağla ve başla</button>
              )}
            </div>
          </div>
          <ol className="space-y-3 text-sm">
            {[
              ["Proforma → şartlar", "AI proformadan escrow şablonunu çıkarır"],
              ["İtibar → peşin oranı", "Satıcının sicili ilk ödemenin payını belirler"],
              ["Belgeler → onay", "Fatura, çeki listesi, konşimento çapraz kontrol edilir"],
              ["Ödeme → yerel para", "USDC, tedarikçinin bankasına yerel para olarak gider"],
              ["Ticaret → sicil", "Sonuç Soroban'daki Pasaport'a yazılır"],
            ].map(([a, b], i) => (
              <li key={a} className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-clay-100 text-xs font-bold text-clay-600">
                  {i + 1}
                </span>
                <div>
                  <p className="font-semibold">{a}</p>
                  <p className="text-ink-500">{b}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
        <div className="flex flex-wrap gap-2 border-t border-sand-200 bg-sand-50 px-6 py-3 text-xs">
          <Chip ok={config.trustlessWorkReady} label="Trustless Work escrow" />
          <Chip ok={config.passportReady} label="Pasaport kontratı (Soroban)" />
          <Chip ok={config.aiReady} label="Claude belge okuma" optional />
          <Chip ok label="Gaian + Fystack (simülasyon)" />
        </div>
      </section>

      {address && <WalletPanel address={address} networkPassphrase={config.networkPassphrase} />}

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-[family-name:var(--font-display)] text-xl">Siparişler</h2>
          {address && deals.length > 0 && <button className="btn btn-ghost" onClick={onNew}>+ Yeni</button>}
        </div>
        {deals.length === 0 ? (
          <p className="text-sm text-ink-500">Henüz sipariş yok.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {deals.map((d) => {
              const done = d.milestones.filter((m) => m.released).length;
              return (
                <li key={d.id}>
                  <button className="card w-full p-4 text-left hover:border-clay-500" onClick={() => onOpen(d.id)}>
                    <p className="font-semibold">{d.order.proformaNo}</p>
                    <p className="text-sm text-ink-700">
                      {d.order.seller} → {d.order.buyer}
                    </p>
                    <p className="mt-1 text-xs text-ink-500">
                      {usd(d.order.total)} · {done}/2 aşama ödendi
                      {d.passport ? " · Pasaport'a yazıldı" : ""}
                    </p>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <PassportLookup ready={config.passportReady} defaultAddress={address} />
    </div>
  );
}

function PassportLookup({ ready, defaultAddress }: { ready: boolean; defaultAddress: string | null }) {
  const [addr, setAddr] = useState("");
  const [view, setView] = useState<PassportView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function lookup(a: string) {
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
      <h2 className="font-[family-name:var(--font-display)] text-xl">Pasaport sorgula</h2>
      <p className="mt-1 text-sm text-ink-700">
        Herhangi bir firmanın ticari sicilini okuyun. Alıcılar, pazaryerleri veya kredi verenler bu veriyi doğrudan
        zincirden okuyabilir.
      </p>
      <form
        className="mt-3 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          lookup(addr);
        }}
      >
        <input
          className="input mono max-w-xl flex-1"
          placeholder="G... adresi"
          value={addr}
          onChange={(e) => setAddr(e.target.value)}
          aria-label="Stellar adresi"
        />
        <button className="btn btn-dark" disabled={!ready || busy || !addr}>Sorgula</button>
        {defaultAddress && (
          <button
            type="button"
            className="btn btn-ghost"
            disabled={!ready || busy}
            onClick={() => {
              setAddr(defaultAddress);
              lookup(defaultAddress);
            }}
          >
            Kendi Pasaportum
          </button>
        )}
      </form>
      {!ready && <p className="mt-2 text-xs text-ink-500">Pasaport kontratı ayarlanınca etkinleşir.</p>}
      {error && <p className="mt-2 text-sm text-alert-600">{error}</p>}
      {view && <div className="mt-3 max-w-xl"><PassportCard view={view} /></div>}
    </section>
  );
}

function Chip({ ok, label, optional }: { ok: boolean; label: string; optional?: boolean }) {
  return (
    <span
      className={`rounded-full border px-2.5 py-1 ${
        ok ? "border-oasis-600/30 bg-oasis-100 text-oasis-600" : "border-sand-300 bg-white text-ink-500"
      }`}
    >
      {ok ? "●" : "○"} {label}
      {!ok && (optional ? " (isteğe bağlı)" : " (ayarlanmadı)")}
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
