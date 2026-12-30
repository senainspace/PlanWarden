import type { Severity } from "./api";

export interface Counts {
  high: number;
  medium: number;
  low: number;
}

export const levels: { key: Severity; label: string; count: (c: Counts) => number }[] = [
  { key: "HIGH", label: "High", count: (c) => c.high },
  { key: "MEDIUM", label: "Medium", count: (c) => c.medium },
  { key: "LOW", label: "Low", count: (c) => c.low },
];

export const Tag = ({ severity }: { severity: Severity }) => (
  <span className={`tag ${severity}`}>{levels.find((l) => l.key === severity)?.label}</span>
);

export function SeverityBar({ counts }: { counts: Counts }) {
  const used = levels.filter((l) => l.count(counts) > 0);
  return (
    <span className="bar" aria-hidden="true">
      {used.length === 0 && <span className="fill clean" />}
      {used.map((l) => <span key={l.key} className={`fill ${l.key}`} style={{ flexGrow: l.count(counts) }} />)}
    </span>
  );
}

export function SeverityCounts({ counts }: { counts: Counts }) {
  const used = levels.filter((l) => l.count(counts) > 0);
  if (used.length === 0) return <span className="ok">No problems</span>;
  return <span>{used.map((l) => `${l.count(counts)} ${l.label.toLowerCase()}`).join(", ")}</span>;
}
