"use client";

import { useCallback, useEffect, useState } from "react";
import { getDemoStatus, setupDemo, short, type DemoAccount, type DemoStatus } from "@/lib/client/api";
import { useI18n } from "@/lib/i18n";

export const isDemoReady = (s: DemoStatus | null) =>
  !!s && s.buyer.exists && s.buyer.hasUsdcTrustline && s.buyer.usdc >= 7 && s.seller.exists && s.seller.hasUsdcTrustline;

/** Hızlı demo modunun iki test hesabı (alıcı ve satıcı) ve tek tıkla kurulumu. */
export function DemoPanel({ onStatus }: { onStatus?: (s: DemoStatus | null) => void }) {
  const { t, locale } = useI18n();
  const [status, setStatus] = useState<DemoStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setError(null);
    try {
      const s = await getDemoStatus();
      setStatus(s);
      onStatus?.(s);
    } catch (e) {
      setError((e as Error).message);
      onStatus?.(null);
    }
  }, [onStatus]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function prepare() {
    setBusy(true);
    setError(null);
    try {
      await setupDemo();
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const ready = isDemoReady(status);

  return (
    <section className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-ink-500">{t("demo.title")}</p>
          <p className="mt-1 max-w-xl text-sm text-ink-700">{t("demo.desc")}</p>
        </div>
        <button className="btn btn-ghost" onClick={refresh} disabled={busy}>{t("demo.refresh")}</button>
      </div>

      {status && (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Account label={t("demo.buyer")} a={status.buyer} locale={locale} />
          <Account label={t("demo.seller")} a={status.seller} locale={locale} />
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-3">
        {ready ? (
          <p className="text-sm font-semibold text-oasis-600">{t("demo.ready")}</p>
        ) : (
          <button className="btn btn-primary" onClick={prepare} disabled={busy}>{t("demo.prepare")}</button>
        )}
      </div>
      {busy && <p className="mt-2 text-sm text-ink-500" role="status">{t("demo.preparing")}</p>}
      {error && <p className="mt-2 text-sm text-alert-600" role="alert">{error}</p>}
    </section>
  );
}

function Account({ label, a, locale }: { label: string; a: DemoAccount; locale: string }) {
  return (
    <div className="rounded-lg bg-sand-50 px-3 py-2 text-sm">
      <p className="text-xs text-ink-500">{label}</p>
      <p className="mono" title={a.address}>{short(a.address)}</p>
      <p className="text-xs text-ink-700">
        {a.exists ? `${a.xlm.toLocaleString(locale)} XLM · ${a.usdc.toLocaleString(locale)} USDC` : "—"}
      </p>
    </div>
  );
}
