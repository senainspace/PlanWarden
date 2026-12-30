const pattern = /(--.*)|('[^']*')|\b(SELECT|DISTINCT|FROM|LEFT|JOIN|ON|WHERE|AND|OR|NOT|IN|IS|NULL|LIKE|AS|BETWEEN|CASE|WHEN|THEN|ELSE|END|UNION|ALL|GROUP|ORDER|BY|LIMIT|WITH)\b/gi;

// highlight gives a query simple colours.
export function highlight(query: string) {
  const parts: React.ReactNode[] = [];
  let end = 0;
  for (const m of query.matchAll(pattern)) {
    parts.push(query.slice(end, m.index));
    const kind = m[1] ? "comment" : m[2] ? "string" : "keyword";
    parts.push(<span key={m.index} className={kind}>{m[0]}</span>);
    end = m.index + m[0].length;
  }
  parts.push(query.slice(end));
  return parts;
}

// Sql shows a rule. The name, severity, fix and code lines are left out,
// because the page already shows them.
export function Sql({ text }: { text: string }) {
  const query = text.replace(/^-- (name|severity|fix|code):.*\n/gm, "").trim();
  return <pre tabIndex={0}><code>{highlight(query)}</code></pre>;
}
