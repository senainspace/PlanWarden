import type { Rule } from "./api";
import { Tag } from "./Severity";
import { Sql } from "./Sql";

export function RulesView({ rules, onEdit }: { rules: Rule[]; onEdit: (rule: Rule) => void }) {
  return (
    <>
      <section className="hero">
        <div>
          <h1>Rules</h1>
          <p className="lead">Each rule is one .sql file. It returns a row for every resource that breaks it.</p>
        </div>
      </section>
      <ul className="panel findings">
        {rules.map((r) => (
          <li key={r.id}>
            <details>
              <summary>
                <Tag severity={r.severity} />
                <span className="name">{r.name}</span>
                <code>{r.id}.sql</code>
              </summary>
              <div className="detail">
                <Sql text={r.query} />
                <button className="link" onClick={() => onEdit(r)}>Open this rule in the editor</button>
              </div>
            </details>
          </li>
        ))}
      </ul>
    </>
  );
}
