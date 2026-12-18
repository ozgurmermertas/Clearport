"use client";

import type { PayoutResult } from "@/lib/client/api";
import { short } from "@/lib/client/api";

export function PayoutView({ payout }: { payout: PayoutResult }) {
  const g = payout.gaian;
  return (
    <div className="rounded-xl border border-sand-200 bg-sand-50 p-4 text-sm">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-clay-600">
        Simülasyon: Gaian'ın Stellar testnet'i olmadığı için bu adım taklit ediliyor
      </p>

      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <div className="rounded-lg border border-sand-200 bg-white p-3">
          <p className="font-semibold">1. Fystack kural motoru</p>
          <p className="text-xs text-ink-500">{payout.fystack.wallet}</p>
          <ul className="mt-2 space-y-1">
            {payout.fystack.policies.map((p) => (
              <li key={p.rule} className="flex gap-2">
                <span className={p.pass ? "text-oasis-600" : "text-alert-600"}>{p.pass ? "✓" : "✕"}</span>
                <span>{p.rule}</span>
              </li>
            ))}
          </ul>
          <ul className="mt-2 space-y-0.5 text-xs text-ink-500">
            {payout.fystack.signers.map((s) => (
              <li key={s} className="mono">{s}</li>
            ))}
          </ul>
        </div>

        {g ? (
          <div className="rounded-lg border border-sand-200 bg-white p-3">
            <p className="font-semibold">2. Gaian ile yerel paraya çevirme</p>
            <dl className="mt-2 grid grid-cols-2 gap-y-1 text-xs">
              <dt className="text-ink-500">Takas adresi</dt>
              <dd className="mono">{short(g.settlementWallet)}</dd>
              <dt className="text-ink-500">Gönderilen</dt>
              <dd>{g.amountUsdc} USDC</dd>
              <dt className="text-ink-500">Ücret</dt>
              <dd>{g.feeUsdc} USDC</dd>
              <dt className="text-ink-500">Kur</dt>
              <dd>
                1 USDC = {g.rate.toLocaleString("tr-TR")} {g.fiatCurrency}*
              </dd>
              <dt className="text-ink-500">Tedarikçiye yatan</dt>
              <dd className="font-semibold">
                {g.fiatAmount.toLocaleString("tr-TR")} {g.fiatCurrency}
              </dd>
            </dl>
            <p className="mt-2 text-[11px] text-ink-500">* {g.rateNote}</p>
          </div>
        ) : (
          <div className="rounded-lg border border-alert-600/30 bg-alert-100 p-3 text-alert-600">
            Kural motoru işlemi durdurdu, Gaian'a gönderim yapılmadı.
          </div>
        )}
      </div>

      {g && (
        <ol className="mt-3 space-y-1.5">
          {g.timeline.map((t) => (
            <li key={t.text} className="flex gap-2">
              <span className="mono text-xs text-ink-500">{new Date(t.at).toLocaleTimeString("tr-TR")}</span>
              <span>{t.text}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
