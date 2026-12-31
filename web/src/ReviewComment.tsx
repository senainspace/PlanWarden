import type { Finding } from "./api";
import { Tag } from "./Severity";

interface Props {
  stop: boolean;
  findings: Finding[];
  fixed: Finding[];
}

// ReviewComment shows the same text that review.go writes on GitHub.
export function ReviewComment({ stop, findings, fixed }: Props) {
  const added = findings.filter((f) => f.status === "new");
  const old = findings.filter((f) => f.status === "old");
  return (
    <div className="comment-box">
      <div className="author"><img src="/cloud.svg" alt="" width="32" height="32" /><b>PlanWarden</b> checked this change</div>
      <div>
        <div className="title">{stop ? "Do not merge this yet" : added.length > 0 ? "Look at this before you merge" : "Nothing unsafe is added"}</div>
        <div className="soft"><b>{added.length} new</b>, {fixed.length} fixed, {old.length} already there</div>
      </div>
      {added.length > 0 && <div><h3>New in this change</h3><FindingList findings={added} /></div>}
      {fixed.length > 0 && <div><h3>Fixed by this change</h3><FindingList findings={fixed} /></div>}
      {old.length > 0 && <details><summary>Already there ({old.length})</summary><FindingList findings={old} /></details>}
    </div>
  );
}

export function FindingList({ findings }: { findings: Finding[] }) {
  return (
    <ul className={findings[0]?.status === "fixed" ? "short fixed" : "short"}>
      {findings.map((f) => (
        <li key={f.policyId + f.address + f.reason}>
          <Tag severity={f.severity} />
          <span className="name">{f.policy}</span>
          <p>
            <code>{f.address}</code><br />{f.status === "fixed" ? `Before: ${f.reason}` : f.fix}
          </p>
        </li>
      ))}
    </ul>
  );
}
