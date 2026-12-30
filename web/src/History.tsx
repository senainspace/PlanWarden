import type { CheckSummary } from "./api";

interface Props {
  checks: CheckSummary[];
  current?: number;
  onOpen: (id: number) => void;
  onDelete: (id: number) => void;
}

const time = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function History({ checks, current, onOpen, onDelete }: Props) {
  return (
    <aside>
      <h2>Previous checks</h2>
      {checks.length === 0 && <p className="soft">Your checks will be listed here.</p>}
      <ul>
        {checks.map((c) => {
          const total = c.high + c.medium + c.low;
          return (
            <li key={c.id}>
              <button className="open" aria-current={c.id === current ? "true" : undefined} onClick={() => onOpen(c.id)}>
                <span className="name">{c.plan}</span>
                <span className="soft">{time.format(new Date(c.createdAt))}</span>
                <span className="counts">
                  {total === 0 && <span className="ok">No problems</span>}
                  {c.high > 0 && <span><i className="dot HIGH" />{c.high} high</span>}
                  {c.medium > 0 && <span><i className="dot MEDIUM" />{c.medium} medium</span>}
                  {c.low > 0 && <span><i className="dot LOW" />{c.low} low</span>}
                </span>
              </button>
              <button className="delete" aria-label={`Delete the check of ${c.plan}`} title="Delete" onClick={() => onDelete(c.id)}>×</button>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
