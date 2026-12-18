"use client";

import { useCallback, useEffect, useState } from "react";
import { addUsdcTrustline, getWalletStatus, short, swapXlmToUsdc, type WalletStatus } from "@/lib/client/api";

/** Bağlı cüzdanın testnet hazırlığı: XLM, USDC trustline ve USDC bakiyesi. */
export function WalletPanel({ address, networkPassphrase }: { address: string; networkPassphrase: string }) {
  const [status, setStatus] = useState<WalletStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setError(null);
    try {
      setStatus(await getWalletStatus(address));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [address]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function trustline() {
    setBusy("USDC trustline açılıyor: cüzdanda imzalayın…");
    setError(null);
    try {
      await addUsdcTrustline(address, networkPassphrase);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function swap() {
    setBusy("Testnet borsasında XLM -> 20 USDC takası: cüzdanda imzalayın…");
    setError(null);
    try {
      await swapXlmToUsdc(address, networkPassphrase);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const steps = [
    { done: !!status?.exists, label: "Hesap testnet'te aktif (XLM)" },
    { done: !!status?.hasUsdcTrustline, label: "USDC trustline açık" },
    { done: (status?.usdc ?? 0) > 0, label: "Test USDC bakiyesi var" },
  ];
  const ready = steps.every((s) => s.done);

  return (
    <section className="card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-ink-500">Cüzdan hazırlığı</p>
          <p className="mono text-sm" title={address}>{short(address)}</p>
        </div>
        <button className="btn btn-ghost" onClick={refresh} disabled={!!busy}>Yenile</button>
      </div>

      {status && (
        <p className="mt-2 text-sm text-ink-700">
          {status.xlm.toLocaleString("tr-TR")} XLM · {status.usdc.toLocaleString("tr-TR")} USDC
        </p>
      )}

      <ul className="mt-3 space-y-1.5 text-sm">
        {steps.map((s) => (
          <li key={s.label} className="flex gap-2">
            <span className={s.done ? "text-oasis-600" : "text-ink-300"}>{s.done ? "✓" : "○"}</span>
            <span className={s.done ? "" : "text-ink-500"}>{s.label}</span>
          </li>
        ))}
      </ul>

      {!ready && status && (
        <div className="mt-3 flex flex-wrap gap-2">
          {!status.exists && (
            <a
              className="btn btn-dark"
              href={`https://friendbot.stellar.org/?addr=${address}`}
              target="_blank"
              rel="noreferrer"
            >
              Friendbot ile XLM al ↗
            </a>
          )}
          {status.exists && !status.hasUsdcTrustline && (
            <button className="btn btn-primary" onClick={trustline} disabled={!!busy}>
              USDC trustline ekle
            </button>
          )}
          {status.hasUsdcTrustline && status.usdc === 0 && (
            <button className="btn btn-primary" onClick={swap} disabled={!!busy}>
              XLM → 20 USDC çevir (testnet borsası)
            </button>
          )}
        </div>
      )}
      {status?.hasUsdcTrustline && status.usdc === 0 && (
        <p className="mt-2 text-xs text-ink-500">
          Takas Stellar testnet'in kendi borsasında yapılır; birkaç test XLM'i karşılığında 20 test USDC gelir.
        </p>
      )}
      {ready && <p className="mt-3 text-sm font-semibold text-oasis-600">Cüzdan hazır, sipariş başlatabilirsiniz.</p>}

      {busy && <p className="mt-2 text-sm text-ink-500" role="status">{busy}</p>}
      {error && <p className="mt-2 text-sm text-alert-600" role="alert">{error}</p>}
    </section>
  );
}
