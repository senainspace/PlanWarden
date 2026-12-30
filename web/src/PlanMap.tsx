import { useState } from "react";
import type { Finding, Item, Severity } from "./api";

// The first matching line decides the group of a resource.
const groups: { name: string; types: RegExp; icon: string }[] = [
  { name: "Databases", types: /^aws_(db|rds|dynamodb|elasticache|redshift)_/, icon: "M4 6c0-3 16-3 16 0v12c0 3-16 3-16 0zM4 6c0 3 16 3 16 0M4 12c0 3 16 3 16 0" },
  { name: "Storage", types: /^aws_(s3|ebs|efs)_/, icon: "M4 7h16l-2 13H6zM4 7c0-3 16-3 16 0" },
  { name: "Permissions", types: /^aws_(iam|kms|secretsmanager)_/, icon: "M8 15a4 4 0 1 1 4-4h9v4h-3v-4M12 11a4 4 0 0 1-4 4" },
  { name: "Servers", types: /^aws_(instance|lambda|ecs|eks|launch|autoscaling)/, icon: "M4 4h16v7H4zM4 13h16v7H4zM8 7.500h.01M8 16.500h.01" },
  { name: "Network", types: /^aws_(vpc|subnet|security|lb|alb|route|internet|nat|eip|cloudfront|network)/, icon: "M12 3v6M5 21v-6h14v6M12 9v6M9 3h6v6H9zM3 21h4M17 21h4" },
  { name: "Other", types: /./, icon: "M5 5h14v14H5z" },
];

const actions = { create: "new", update: "changed", replace: "replaced", delete: "deleted", keep: "" };
const words: Record<string, string> = { db: "database", lb: "load balancer", s3: "S3", vpc: "VPC", iam: "IAM", ebs: "EBS", acl: "access list" };
const most = 8; // resources shown per group before "Show all"

export const ruleIcons: Record<string, string> = {
  admin_policy: groups[2].icon,
  database_deletion: "M12 3l8 3v6c0 5-4 8-8 9c-4-1-8-4-8-9V6zM9 12l2 2l4-4",
  database_no_backup: "M4 12a8 8 0 1 1 3 6M4 20v-5h5M12 8v4l3 2",
  database_public: "M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M3 12h18M5 5l14 14",
  database_unencrypted: "M6 11h12v9H6zM9 11V7a3 3 0 0 1 6 0v4",
  disk_unencrypted: "M6 11h12v9H6zM9 11V7a3 3 0 0 1 6 0v4",
  open_admin_port: "M6 21V4h12v17M3 21h18M14 12h.01",
  open_database_port: "M6 21V4h12v17M3 21h18M14 12h.01",
  server_metadata: "M4 7h16v3a2 2 0 0 0 0 4v3H4v-3a2 2 0 0 0 0-4z",
  storage_block_off: "M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M6 6l12 12",
  storage_public: groups[1].icon,
};

export const groupOf = (item: Item) => groups.find((g) => g.types.test(item.type))!;
export const typeName = (type: string) => type.replace(/^aws_/, "").split("_").map((w) => words[w] ?? w).join(" ");
export const shortName = (item: Item) => item.address.slice(item.address.lastIndexOf(item.type + ".") + item.type.length + 1);

interface Props {
  items: Item[];
  findings: Finding[]; // sorted, the most serious first
  selected: string | null;
  onSelect: (address: string | null) => void;
  game?: boolean; // every resource can be selected, and the order gives nothing away
  lit?: string[]; // resources that are repaired
  half?: string[]; // resources that need one more fix
  target?: string | null; // the resource under the dragged fix, or the one from a hint
}

export function PlanMap({ items, findings, selected, onSelect, game = false, lit = [], half = [], target }: Props) {
  const [all, setAll] = useState(false);
  const problems = (item: Item) => findings.filter((f) => f.address === item.address);
  const byProblems = (a: Item, b: Item) => problems(b).length - problems(a).length;

  const stateOf = (item: Item) =>
    [lit.includes(item.address) && "lit", half.includes(item.address) && "half", target === item.address && "target"].filter(Boolean).join(" ");

  const open = items.filter((i) => i.access);
  const inside = groups
    .map((g) => ({ ...g, items: items.filter((i) => !i.access && groupOf(i) === g) }))
    .filter((g) => g.items.length > 0);
  if (!game) inside.forEach((g) => g.items.sort(byProblems));

  const node = (item: Item) => {
    const found = problems(item);
    const worst: Severity | undefined = found[0]?.severity;
    return (
      <button
        key={item.address}
        className={`node ${worst ?? ""} ${item.action} ${stateOf(item)}`}
        data-address={item.address}
        title={item.address}
        aria-pressed={selected === item.address}
        disabled={!game && found.length === 0}
        onClick={() => onSelect(selected === item.address ? null : item.address)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d={groupOf(item).icon} /></svg>
        <span className="node-text">
          <span className="name">{shortName(item)}</span>
          <span className="type">{typeName(item.type)}{actions[item.action] && `, ${actions[item.action]}`}</span>
        </span>
        {found.length > 0 && <span className="count" aria-label={`${found.length} problems`}>{found.length}</span>}
      </button>
    );
  };

  return (
    <section className="map" aria-label="Map of the plan">
      <div className="reach">
        <h2>Open to the internet</h2>
        {open.length === 0 ? (
          <p className="soft">PlanWarden found nothing that the internet can reach directly.</p>
        ) : (
          <div className="wires">
            <div className="internet">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M3 12h18M12 3c-6 5-6 13 0 18M12 3c6 5 6 13 0 18" /></svg>
              Internet
            </div>
            {/* Every row has the same height, so the lines can be drawn without measuring the page. */}
            <svg className="lines" viewBox={`0 0 100 ${open.length * 10}`} preserveAspectRatio="none" aria-hidden="true">
              {open.map((item, i) => {
                const from = open.length * 5;
                const to = i * 10 + 5;
                return <path key={item.address} className={`${problems(item)[0]?.severity ?? ""} ${stateOf(item)}`} d={`M0 ${from}C55 ${from} 45 ${to} 100 ${to}`} />;
              })}
            </svg>
            <ul>
              {open.map((item) => (
                <li key={item.address}>
                  <span className={`access ${problems(item)[0]?.severity ?? ""} ${stateOf(item)}`}>{item.access}</span>
                  {node(item)}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <div className="inside">
        <h2>Everything else in the plan</h2>
        <div className="groups">
          {inside.map((g) => (
            <div key={g.name}>
              <h3>{g.name}</h3>
              {(all ? g.items : g.items.slice(0, most)).map(node)}
              {!all && g.items.length > most && <button className="link" onClick={() => setAll(true)}>Show all {g.items.length}</button>}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
