import { useState } from "react";
import type { Report, Rule, Severity } from "./api";
import { Sql } from "./Sql";

const levels: { key: Severity; label: string; count: (r: Report) => number }[] = [
  { key: "HIGH", label: "High", count: (r) => r.high },
  { key: "MEDIUM", label: "Medium", count: (r) => r.medium },
  { key: "LOW", label: "Low", count: (r) => r.low },
];

export function ReportView({ report, rules, onNew }: { report: Report; rules: Rule[]; onNew: () => void }) {
  const [only, setOnly] = useState<Severity | null>(null);
  const total = report.findings.length;
  const shown = report.findings.filter((f) => !only || f.severity === only);

  return (
    <section>
      <div className="title-row">
        <div>
          <h1>{total === 0 ? "No problems found" : `${total} ${total === 1 ? "problem" : "problems"} found`}</h1>
          <p className="lead">{report.plan}: {report.resources} resources checked with {report.policies} rules</p>
        </div>
        <button className="button" onClick={onNew}>Check another plan</button>
      </div>

      {total === 0 ? (
        <p className="clean">None of the rules matched. This does not prove that the plan is safe, only that these {report.policies} rules found nothing.</p>
      ) : (
        <>
          <div className="bar" aria-hidden="true">
            {levels.map((l) => l.count(report) > 0 && <span key={l.key} className={`fill ${l.key}`} style={{ flexGrow: l.count(report) }} />)}
          </div>
          <div className="filters" role="group" aria-label="Filter by severity">
            {levels.map((l) => (
              <button key={l.key} aria-pressed={only === l.key} disabled={l.count(report) === 0} onClick={() => setOnly(only === l.key ? null : l.key)}>
                <span className={`dot ${l.key}`} />{l.label} <b>{l.count(report)}</b>
              </button>
            ))}
          </div>
          <ul className="findings">
            {shown.map((f) => {
              const rule = rules.find((r) => r.id === f.policyId);
              return (
                <li key={f.policyId + f.address}>
                  <span className={`tag ${f.severity}`}>{f.severity.toLowerCase()}</span>
                  <div>
                    <h2>{f.policy}</h2>
                    <p><code className="address">{f.address}</code></p>
                    <p className="soft">{f.reason}</p>
                    <p><b>Fix:</b> {f.fix}</p>
                    {rule && <details><summary>Show the SQL rule</summary><Sql text={rule.query} /></details>}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
