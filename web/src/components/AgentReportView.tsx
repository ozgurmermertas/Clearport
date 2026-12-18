"use client";

import type { AgentReport } from "@/lib/agent/types";
import { useI18n } from "@/lib/i18n";

const VERDICT_CLS: Record<AgentReport["verdict"], string> = {
  approve: "bg-oasis-100 text-oasis-600 border-oasis-600/30",
  review: "bg-[#fbf0cf] text-[#7a5a0c] border-[#e3c46b]",
  stop: "bg-alert-100 text-alert-600 border-alert-600/30",
};

const DOT: Record<string, string> = {
  critical: "bg-alert-600",
  warning: "bg-gold-500",
  ok: "bg-oasis-600",
};

export function AgentReportView({ report }: { report: AgentReport }) {
  const { t, docLabel } = useI18n();
  return (
    <div className="rounded-xl border border-sand-200 bg-sand-50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold">{t("agent.title")}</span>
          <span className="rounded-full border border-sand-200 bg-white px-2 py-0.5 text-[11px] text-ink-500">
            {report.engine === "claude" ? t("agent.claude") : t("agent.rules")}
          </span>
        </div>
        <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${VERDICT_CLS[report.verdict]}`}>
          {t(`agent.v.${report.verdict}`)}
        </span>
      </div>
      <p className="mt-2 text-sm text-ink-700">{report.verdictText}</p>

      <ul className="mt-3 space-y-2">
        {report.findings.map((f, i) => (
          <li key={i} className="flex gap-2.5 rounded-lg border border-sand-200 bg-white p-2.5 text-sm">
            <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${DOT[f.severity]}`} aria-hidden />
            <div>
              <p className="font-semibold">{f.title}</p>
              <p className="text-ink-700">{f.detail}</p>
            </div>
          </li>
        ))}
      </ul>

      <details className="mt-3 text-xs text-ink-500">
        <summary className="cursor-pointer select-none">{t("agent.docs")}</summary>
        <ul className="mt-2 space-y-1">
          {report.docs.map((d) => (
            <li key={d.sha256} className="flex flex-wrap gap-x-2">
              <span className="font-medium text-ink-700">{docLabel(d.fields.docType)}</span>
              <span>{d.fileName}</span>
              <span className="mono break-all">{d.sha256.slice(0, 16)}…</span>
            </li>
          ))}
        </ul>
        <p className="mt-2">
          {t("agent.setHash")} <span className="mono break-all">{report.docsHash}</span>
        </p>
      </details>
    </div>
  );
}
