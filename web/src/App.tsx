import { useEffect, useState } from "react";
import * as api from "./api";
import { History } from "./History";
import { ReportView } from "./ReportView";
import { RulesView } from "./RulesView";
import { Upload } from "./Upload";

export function App() {
  const [page, setPage] = useState<"check" | "rules">("check");
  const [rules, setRules] = useState<api.Rule[]>([]);
  const [checks, setChecks] = useState<api.CheckSummary[]>([]);
  const [report, setReport] = useState<api.Report | null>(null);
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
      setChecks(await api.getChecks());
    });
  }, []);

  const check = (start: () => Promise<api.Report>) =>
    run(async () => {
      setReport(await start());
      setChecks(await api.getChecks());
    });

  const open = (id: number) => run(async () => setReport(await api.getCheck(id)));

  const remove = (id: number) =>
    run(async () => {
      await api.deleteCheck(id);
      if (report?.id === id) setReport(null);
      setChecks(await api.getChecks());
    });

  return (
    <>
      <header className="top">
        <button className="brand" onClick={() => { setPage("check"); setReport(null); }}>
          <img src="/icon.svg" alt="" width="28" height="28" />
          PlanWarden
        </button>
        <nav>
          <button aria-current={page === "check" ? "page" : undefined} onClick={() => setPage("check")}>Check</button>
          <button aria-current={page === "rules" ? "page" : undefined} onClick={() => setPage("rules")}>
            Rules <span className="soft">{rules.length || ""}</span>
          </button>
        </nav>
      </header>

      {error && <p className="error" role="alert">{error}</p>}

      {page === "rules" ? (
        <RulesView rules={rules} />
      ) : (
        <div className="columns">
          <main>
            {report ? (
              <ReportView key={report.id} report={report} rules={rules} onNew={() => setReport(null)} />
            ) : (
              <Upload busy={busy} onFile={(f) => check(() => api.checkPlan(f.name, f))} onSample={(n) => check(() => api.checkSample(n))} />
            )}
          </main>
          <History checks={checks} current={report?.id} onOpen={open} onDelete={remove} />
        </div>
      )}
    </>
  );
}
