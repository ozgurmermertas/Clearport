"use client";

import type { PassportView } from "@/lib/client/api";
import { short } from "@/lib/client/api";
import { useI18n, type I18nKey } from "@/lib/i18n";

const TIER_STYLE: Record<number, string> = {
  0: "bg-sand-100 text-ink-700 border-sand-300",
  1: "bg-[#f3e3d3] text-[#8a4b23] border-[#dcb48f]",
  2: "bg-[#eceff3] text-[#4b5566] border-[#c3cad6]",
  3: "bg-[#fbf0cf] text-[#7a5a0c] border-[#e3c46b]",
};

export function TierBadge({ tier }: { tier: number }) {
  const { t } = useI18n();
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${TIER_STYLE[tier] ?? TIER_STYLE[0]}`}>
      {t(`tier.${Math.min(Math.max(tier, 0), 3)}` as I18nKey)}
    </span>
  );
}

function Gauge({ score }: { score: number }) {
  const pct = Math.min(score, 1000) / 1000;
  const r = 46;
  const c = Math.PI * r;
  return (
    <svg viewBox="0 0 120 70" className="w-40" role="img" aria-label={`${score} / 1000`}>
      <path d="M 14 62 A 46 46 0 0 1 106 62" fill="none" stroke="var(--color-sand-200)" strokeWidth="10" strokeLinecap="round" />
      <path
        d="M 14 62 A 46 46 0 0 1 106 62"
        fill="none"
        stroke="var(--color-clay-600)"
        strokeWidth="10"
        strokeLinecap="round"
        strokeDasharray={`${c * pct} ${c}`}
      />
      <text x="60" y="58" textAnchor="middle" className="fill-ink-900" style={{ font: "700 22px var(--font-display)" }}>
        {score}
      </text>
    </svg>
  );
}

export function PassportCard({
  view,
  title,
  previousScore,
}: {
  view: PassportView;
  title?: string;
  previousScore?: number;
}) {
  const { t, lang } = useI18n();
  const pct = (n: number) => (lang === "en" ? `${n}%` : `%${n}`);
  const p = view.profile;
  const onTimeRate = p.trades ? Math.round((p.onTime / p.trades) * 100) : 0;
  const delta = previousScore !== undefined ? view.score - previousScore : 0;
  return (
    <div className="card p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-ink-500">{title ?? t("pp.card")}</p>
          <p className="mono mt-1 text-sm text-ink-700" title={view.address}>
            {short(view.address)}
          </p>
          <div className="mt-2 flex items-center gap-2">
            <TierBadge tier={view.tier} />
            {delta > 0 && <span className="text-xs font-semibold text-oasis-600">{t("pp.points", { n: delta })}</span>}
          </div>
        </div>
        <Gauge score={view.score} />
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <Stat label={t("pp.trades")} value={p.trades} />
        <Stat label={t("pp.onTime")} value={p.trades ? pct(onTimeRate) : "—"} />
        <Stat label={t("pp.disputes")} value={p.disputes} />
        <Stat label={t("pp.upfront")} value={pct(Math.max(view.upfrontBps, 1000) / 100)} />
      </dl>
      {p.trades === 0 && <p className="mt-3 text-xs text-ink-500">{t("pp.noRecord")}</p>}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-lg bg-sand-50 px-3 py-2">
      <dt className="text-xs text-ink-500">{label}</dt>
      <dd className="mt-0.5 font-semibold">{value}</dd>
    </div>
  );
}
