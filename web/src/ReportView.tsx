import { useRef, useState } from "react";
import type { Report, Rule, Severity } from "./api";
import { PlanMap } from "./PlanMap";
import { levels, Tag } from "./Severity";
import { Sql } from "./Sql";
import { Warden } from "./Warden";

interface Props {
  report: Report;
  rules: Rule[];
  onNew: () => void;
  onEdit: (rule: Rule) => void;
}

export function ReportView({ report, rules, onNew, onEdit }: Props) {
  const [only, setOnly] = useState<Severity | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const list = useRef<HTMLElement>(null);

  // The list can be below the visible part of the page, so it is scrolled into view.
  const select = (next: string | null) => {
    setAddress(next);
    setOnly(null);
    if (next) list.current?.scrollIntoView({ behavior: "smooth" });
  };

  const total = report.findings.length;
  const shown = report.findings.filter((f) => (!only || f.severity === only) && (!address || f.address === address));

  const title = report.high > 0 ? "Do not apply this plan yet" : total > 0 ? "Look at this before you apply" : "No problems found";

  return (
    <>
      <section className="hero">
        <div>
          <h1>{title}</h1>
          <p className="lead">
            {total > 0 && <><b>{total} {total === 1 ? "problem" : "problems"}</b> in </>}
            {report.plan}, {report.resources} resources checked with {report.policies} rules
          </p>
          <p className="samples"><button className="button" onClick={onNew}>Check another plan</button></p>
        </div>
        <Warden worried={total > 0} />
      </section>

      {report.items.length > 0 && <PlanMap items={report.items} findings={report.findings} selected={address} onSelect={select} />}

      {total === 0 ? (
        <p className="clean">None of the rules matched. This does not prove that the plan is safe, only that these {report.policies} rules found nothing.</p>
      ) : (
        <section ref={list} className="problems">
          <div className="title-row">
            <h2>What to fix</h2>
            <div className="filters" role="group" aria-label="Filter by severity">
              {address && <button aria-pressed="true" onClick={() => setAddress(null)}><code>{address}</code> ×</button>}
              {levels.map((l) => (
                <button key={l.key} aria-pressed={only === l.key} disabled={l.count(report) === 0} onClick={() => setOnly(only === l.key ? null : l.key)}>
                  <span className={`dot ${l.key}`} />{l.label} <b>{l.count(report)}</b>
                </button>
              ))}
            </div>
          </div>
          {shown.length === 0 && <p className="soft">No problem matches both filters.</p>}
          <ul className="panel findings">
            {shown.map((f) => {
              const rule = rules.find((r) => r.id === f.policyId);
              return (
                <li key={f.policyId + f.address}>
                  {/* The key makes the row open or close again when the selected resource changes. */}
                  <details key={address} open={address !== null}>
                    <summary>
                      <Tag severity={f.severity} />
                      <span className="name">{f.policy}</span>
                      <code>{f.address}</code>
                    </summary>
                    <div className="detail">
                      <dl>
                        <dt>Now</dt><dd>{f.reason}</dd>
                        <dt>Fix</dt><dd>{rule?.code ? <Code text={rule.code} /> : f.fix}</dd>
                        {rule && <><dt>Found by</dt><dd><Sql text={rule.query} /><button className="link" onClick={() => onEdit(rule)}>Open this rule in the editor</button></dd></>}
                      </dl>
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}

function Code({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard.writeText(text).then(() => setCopied(true), () => setCopied(false));
  return (
    <span className="fix">
      <code>{text}</code>
      <button className="link" onClick={copy}>{copied ? "Copied" : "Copy"}</button>
    </span>
  );
}
