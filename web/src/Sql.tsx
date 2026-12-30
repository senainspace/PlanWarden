const pattern = /(--.*)|('[^']*')|\b(SELECT|DISTINCT|FROM|JOIN|ON|WHERE|AND|OR|NOT|IN|AS|BETWEEN|CASE|WHEN|THEN|ELSE|END|UNION|ALL|GROUP|BY)\b/g;

// Sql shows a query with simple colours. The name, severity and fix lines are left out,
// because the page already shows them.
export function Sql({ text }: { text: string }) {
  const query = text.replace(/^-- (name|severity|fix):.*\n/gm, "").trim();
  const parts: React.ReactNode[] = [];
  let end = 0;
  for (const m of query.matchAll(pattern)) {
    parts.push(query.slice(end, m.index));
    const kind = m[1] ? "comment" : m[2] ? "string" : "keyword";
    parts.push(<span key={m.index} className={kind}>{m[0]}</span>);
    end = m.index + m[0].length;
  }
  parts.push(query.slice(end));
  return <pre tabIndex={0}><code>{parts}</code></pre>;
}
