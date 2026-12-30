import { useState } from "react";
import type { CheckSummary } from "./api";
import { SeverityBar, SeverityCounts } from "./Severity";

interface Props {
  checks: CheckSummary[];
  onOpen: (id: number) => void;
  onDelete: (id: number) => void;
}

const time = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function History({ checks, onOpen, onDelete }: Props) {
  const [all, setAll] = useState(false);
  if (checks.length === 0) return null;
  return (
    <section>
      <h2>Previous checks</h2>
      <ul className="panel history">
        {(all ? checks : checks.slice(0, 5)).map((c) => (
          <li key={c.id}>
            <button className="open" onClick={() => onOpen(c.id)}>
              <span className="name">{c.plan}</span>
              <span className="soft">{time.format(new Date(c.createdAt))}</span>
              <SeverityBar counts={c} />
              <SeverityCounts counts={c} />
            </button>
            <button className="delete" aria-label={`Delete the check of ${c.plan}`} title="Delete" onClick={() => onDelete(c.id)}>×</button>
          </li>
        ))}
      </ul>
      {!all && checks.length > 5 && <button className="link" onClick={() => setAll(true)}>Show all {checks.length}</button>}
    </section>
  );
}
