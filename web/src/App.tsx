import { useEffect, useState } from "react";
import * as api from "./api";
import { Editor } from "./Editor";
import { History } from "./History";
import { PullRequests } from "./PullRequests";
import { ReportView } from "./ReportView";
import { RulesView } from "./RulesView";
import { Samples } from "./Samples";
import { Upload } from "./Upload";

type Page = "check" | "pulls" | "editor" | "rules";

const pages: { key: Page; label: string }[] = [
  { key: "check", label: "Check" },
  { key: "pulls", label: "Pull requests" },
  { key: "editor", label: "Write a rule" },
  { key: "rules", label: "Rules" },
];

const firstQuery = `-- Which databases will the plan create, and are they public?
SELECT address,
       json_extract(config, '$.engine') AS engine,
       json_extract(config, '$.publicly_accessible') AS public
FROM resources
WHERE type = 'aws_db_instance';`;

export function App() {
  const [page, setPage] = useState<Page>("check");
  const [rules, setRules] = useState<api.Rule[]>([]);
  const [samples, setSamples] = useState<api.Sample[]>([]);
  const [checks, setChecks] = useState<api.CheckSummary[]>([]);
  const [report, setReport] = useState<api.Report | null>(null);
  const [plan, setPlan] = useState<api.Plan | null>(null); // the last checked plan, for the editor
  const [query, setQuery] = useState(firstQuery);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // run does one server call, and shows its error if it fails.
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    run(async () => {
      setRules(await api.getRules());
      setSamples(await api.getSamples());
      setChecks(await api.getChecks());
    });
  }, []);

  const go = (next: Page) => {
    setPage(next);
    setError("");
    window.scrollTo(0, 0);
  };

  const check = (load: () => Promise<api.Plan>) =>
    run(async () => {
      const next = await load();
      setReport(await api.checkPlan(next));
      setPlan(next);
      setChecks(await api.getChecks());
      window.scrollTo(0, 0);
    });

  const open = (id: number) =>
    run(async () => {
      setReport(await api.getCheck(id));
      window.scrollTo(0, 0);
    });

  const remove = (id: number) =>
    run(async () => {
      await api.deleteCheck(id);
      setChecks(await api.getChecks());
    });

  const edit = (rule: api.Rule) => {
    setQuery(rule.query.trim());
    go("editor");
  };

  return (
    <>
      <header className="top">
        <button className="brand" onClick={() => { go("check"); setReport(null); }}>
          <img src="/cloud.svg" alt="" width="40" height="40" />
          PlanWarden
        </button>
        <nav>
          {pages.map((p) => (
            <button key={p.key} aria-current={page === p.key ? "page" : undefined} onClick={() => go(p.key)}>{p.label}</button>
          ))}
        </nav>
      </header>

      <main>
        {error && <p className="error" role="alert">{error}</p>}
        {page === "pulls" && samples.length > 0 && <PullRequests samples={samples} plan={plan} />}
        {page === "rules" && <RulesView rules={rules} onEdit={edit} />}
        {page === "editor" && <Editor rules={rules} samples={samples} plan={plan} query={query} onQuery={setQuery} />}
        {page === "check" && report && (
          <ReportView key={report.id} report={report} rules={rules} onNew={() => setReport(null)} onEdit={edit} />
        )}
        {page === "check" && !report && (
          <>
            <Upload
              busy={busy}
              onFile={(f) => check(async () => ({ name: f.name, text: await f.text() }))}
              onSample={(id) => check(() => api.loadSample(id))}
              onReview={() => go("pulls")}
            />
            <Samples samples={samples} busy={busy} onTry={(id) => check(() => api.loadSample(id))} />
            <History checks={checks} onOpen={open} onDelete={remove} />
          </>
        )}
      </main>
    </>
  );
}
