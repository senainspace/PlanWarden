import { useState } from "react";

interface Props {
  busy: boolean;
  onFile: (file: File) => void;
  onSample: (name: string) => void;
}

export function Upload({ busy, onFile, onSample }: Props) {
  const [over, setOver] = useState(false);

  return (
    <section>
      <h1>Check a Terraform plan before you apply it</h1>
      <p className="lead">Finds unsafe AWS settings, such as public storage or open ports. Every rule is a SQL query you can read.</p>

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
        <strong>{busy ? "Checking…" : "Drop a plan here, or choose a file"}</strong>
        <code>terraform show -json plan.out &gt; plan.json</code>
      </label>

      <div className="samples">
        <span>No plan at hand?</span>
        <button className="button" disabled={busy} onClick={() => onSample("risky_plan.json")}>Try a risky plan</button>
        <button className="button" disabled={busy} onClick={() => onSample("safe_plan.json")}>Try a safe plan</button>
      </div>
      <p className="soft">The plan itself is not saved, because plans can contain passwords. Only the results are kept.</p>
    </section>
  );
}
