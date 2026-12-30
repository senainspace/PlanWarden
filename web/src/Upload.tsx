import { useState } from "react";

interface Props {
  busy: boolean;
  onFile: (file: File) => void;
  onSample: (id: string) => void;
}

export function Upload({ busy, onFile, onSample }: Props) {
  const [over, setOver] = useState(false);

  return (
    <section className="start">
      <div>
        <h1>See what your Terraform plan opens to the internet</h1>
        <p className="lead">
          PlanWarden reads a plan before you apply it. It draws what the internet can reach, and finds
          unsafe AWS settings with rules written in SQL.
        </p>
        <p className="samples">
          <button className="button main" disabled={busy} onClick={() => onSample("shop-risky")}>Try a risky plan</button>
          <button className="button" onClick={() => document.getElementById("samples")?.scrollIntoView({ behavior: "smooth" })}>Browse the examples</button>
        </p>
      </div>

      <div>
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
      </div>
    </section>
  );
}
