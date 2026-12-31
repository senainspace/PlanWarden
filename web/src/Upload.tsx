import { useState } from "react";
import type { Finding } from "./api";
import { ReviewComment } from "./ReviewComment";

interface Props {
  busy: boolean;
  onFile: (file: File) => void;
  onSample: (id: string) => void;
  onReview: () => void;
}

// The picture on the start page: a comment on a pull request.
const example = { policyId: "", fix: "Set publicly_accessible = false." };
const added: Finding = { ...example, policy: "Database is reachable from the internet", severity: "HIGH", address: "aws_db_instance.reports", reason: "publicly_accessible is true", status: "new" };
const fixed: Finding = { ...example, policy: "Admin port is open to the whole internet", severity: "HIGH", address: "aws_security_group.web", reason: "SSH (port 22) accepts connections from the whole internet", status: "fixed" };

export function Upload({ busy, onFile, onSample, onReview }: Props) {
  const [over, setOver] = useState(false);

  return (
    <>
      <section className="hero start">
        <div>
          <h1>See the risk <em>before you apply</em></h1>
          <p className="lead">
            PlanWarden reads a Terraform plan and finds unsafe AWS settings with rules written
            in SQL. On GitHub, it checks every pull request and stops the unsafe ones.
          </p>
          <p className="samples">
            <button className="button main" disabled={busy} onClick={() => onSample("shop-risky")}>Try a risky plan</button>
            <button className="button" onClick={onReview}>See a pull request check</button>
          </p>
        </div>
        <div className="example">
          <ReviewComment stop findings={[added]} fixed={[fixed]} />
        </div>
      </section>

      <section>
        <label
          className={over ? "drop over" : "drop"}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            const file = e.dataTransfer.files[0];
            if (file && !busy) onFile(file);
          }}
        >
          <input
            type="file"
            accept=".json,application/json"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onFile(file);
              e.target.value = ""; // so the same file can be chosen again
            }}
          />
          <strong>{busy ? "Checking…" : "Drop your own plan here, or choose a file"}</strong>
          <code>terraform plan -out plan.out{"\n"}terraform show -json plan.out &gt; plan.json</code>
        </label>
        <p className="soft small">Plans can contain passwords, so the file is not saved. Only the results are.</p>
      </section>
    </>
  );
}
