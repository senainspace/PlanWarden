import { useEffect, useState } from "react";
import { loadSample, samples, tryQuery, type Plan, type QueryResult, type Rule } from "./api";
import { highlight } from "./Sql";

interface Props {
  rules: Rule[];
  plan: Plan | null; // the last checked plan
  query: string;
  onQuery: (query: string) => void;
}

export function Editor({ rules, plan, query, onQuery }: Props) {
  const own = plan && !samples.includes(plan.name) ? plan : null;
  const [name, setName] = useState(plan?.name ?? samples[0]);
  const [result, setResult] = useState<QueryResult | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    setError("");
    try {
      setResult(await tryQuery(query, own?.name === name ? own : await loadSample(name)));
    } catch (e) {
      setResult(null);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  // Shows a result right away, and again when another plan is chosen.
  useEffect(() => { run(); }, [name]);

  return (
    <>
      <h1>Write a rule</h1>
      <p className="lead">The plan is a SQL table. Ask it a question and see the answer, before you save the query as a rule.</p>

      <div className="editor">
        <section className="panel">
          <div className="tools">
            <label>Plan
              <select value={name} onChange={(e) => setName(e.target.value)}>
                {own && <option>{own.name}</option>}
                {samples.map((s) => <option key={s}>{s}</option>)}
              </select>
            </label>
            <label>Start from
              <select value="" onChange={(e) => onQuery(rules.find((r) => r.id === e.target.value)!.query.trim())}>
                <option value="" disabled>a built-in rule</option>
                {rules.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </label>
            <button className="button main" disabled={busy} onClick={run}>Run</button>
          </div>
          {/* The coloured text lies under a text field with invisible letters. */}
          <div className="code">
            <pre aria-hidden="true">{highlight(query)}{"\n"}</pre>
            <textarea
              aria-label="SQL query"
              spellCheck={false}
              autoCapitalize="off"
              value={query}
              onChange={(e) => onQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); run(); } }}
            />
          </div>
          <div className="result" aria-live="polite">
            {error && <p className="bad">{error}</p>}
            {result && (
              <>
                <p className="soft">{result.rows.length}{result.more && "+"} {result.rows.length === 1 ? "row" : "rows"}</p>
                {result.rows.length > 0 && (
                  <div className="scroll">
                    <table>
                      <thead><tr>{result.columns.map((c, i) => <th key={i}>{c}</th>)}</tr></thead>
                      <tbody>{result.rows.map((row, i) => <tr key={i}>{row.map((v, j) => <td key={j}>{v}</td>)}</tr>)}</tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </div>
        </section>

        <aside>
          <h2>Tables</h2>
          <h3><code>resources</code></h3>
          <p className="soft">One row for each resource that will exist: <code>address</code>, <code>type</code> and <code>config</code>, the settings as JSON.</p>
          <h3><code>open_ports</code></h3>
          <p className="soft">Every port that is opened, and for whom: <code>address</code>, <code>cidr</code>, <code>from_port</code>, <code>to_port</code>.</p>
          <h3><code>internet_access</code></h3>
          <p className="soft">What the whole internet can reach: <code>address</code> and <code>access</code>.</p>
          <h2>Keep it as a rule</h2>
          <p className="soft">Return two columns, the address and the reason. Save the query in <code>policies/</code> with <code>-- name:</code>, <code>-- severity:</code> and <code>-- fix:</code> lines at the top.</p>
        </aside>
      </div>
    </>
  );
}
