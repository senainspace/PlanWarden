import { useState } from "react";
import type { Counts, Sample } from "./api";
import { SeverityBar, SeverityCounts } from "./Severity";

const results: { label: string; matches: (c: Counts) => boolean }[] = [
  { label: "Any result", matches: () => true },
  { label: "With high problems", matches: (c) => c.high > 0 },
  { label: "Only medium or low", matches: (c) => c.high === 0 && c.medium + c.low > 0 },
  { label: "No problems", matches: (c) => c.high + c.medium + c.low === 0 },
];
const areas = ["Whole system", "Network", "Databases", "Storage", "Servers", "Permissions", "Changes", "Special cases"];
const firstShown = 9;

interface Props {
  samples: Sample[];
  busy: boolean;
  onTry: (id: string) => void;
}

export function Samples({ samples, busy, onTry }: Props) {
  const [text, setText] = useState("");
  const [area, setArea] = useState<string | null>(null);
  const [result, setResult] = useState(0);
  const [all, setAll] = useState(false);

  const words = text.toLowerCase().split(/\s+/);
  const matching = samples
    .filter((s) => words.every((w) => `${s.title} ${s.about} ${s.area}`.toLowerCase().includes(w)))
    .filter((s) => (!area || s.area === area) && results[result].matches(s))
    .sort((a, b) => areas.indexOf(a.area) - areas.indexOf(b.area));
  const filtered = text !== "" || area !== null || result !== 0;
  const shown = all || filtered ? matching : matching.slice(0, firstShown);

  const clear = () => { setText(""); setArea(null); setResult(0); };

  return (
    <section id="samples">
      <h2>Example plans</h2>
      <p className="soft">Made with Terraform. Choose one to check it.</p>
      <div className="search">
        <input type="search" placeholder="Search, for example: ssh, backup, bucket" aria-label="Search the examples" value={text} onChange={(e) => setText(e.target.value)} />
        <select aria-label="Result" value={result} onChange={(e) => setResult(Number(e.target.value))}>
          {results.map((r, i) => <option key={r.label} value={i}>{r.label}</option>)}
        </select>
      </div>
      <div className="filters" role="group" aria-label="Filter by area">
        {areas.map((a) => (
          <button key={a} aria-pressed={area === a} onClick={() => setArea(area === a ? null : a)}>{a}</button>
        ))}
      </div>

      {matching.length === 0 && samples.length > 0 && (
        <p className="none">No example matches. <button className="link" onClick={clear}>Clear the filters</button></p>
      )}
      <ul className="cards">
        {shown.map((s) => (
          <li key={s.id}>
            <button className="card" disabled={busy} onClick={() => onTry(s.id)}>
              <span className="name">{s.title}</span>
              <span className="about">{s.about}</span>
              <SeverityBar counts={s} />
              <span className="foot"><SeverityCounts counts={s} /><span className="soft">{s.area}</span></span>
            </button>
          </li>
        ))}
      </ul>
      {shown.length < matching.length && <button className="link" onClick={() => setAll(true)}>Show all {matching.length} examples</button>}
    </section>
  );
}
