import type { Rule } from "./api";
import { Sql } from "./Sql";

export function RulesView({ rules }: { rules: Rule[] }) {
  return (
    <main className="rules">
      <h1>Rules</h1>
      <p className="lead">Each rule is one .sql file. It returns a row for every resource that breaks it.</p>
      <ul className="findings">
        {rules.map((r) => (
          <li key={r.id}>
            <span className={`tag ${r.severity}`}>{r.severity.toLowerCase()}</span>
            <div>
              <h2>{r.name}</h2>
              <p className="soft">{r.fix}</p>
              <details><summary>{r.id}.sql</summary><Sql text={r.query} /></details>
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}
