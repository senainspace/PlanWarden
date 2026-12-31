import { useEffect, useState } from "react";
import { loadSample, reviewPlan, sampleName, type Plan, type Review, type Sample, type Severity } from "./api";
import { Copy } from "./Copy";
import { ReviewComment } from "./ReviewComment";

interface Props {
  samples: Sample[];
  plan: Plan | null; // the last checked plan
}

const gates: { key: Severity; label: string }[] = [
  { key: "HIGH", label: "High" },
  { key: "MEDIUM", label: "Medium and high" },
  { key: "LOW", label: "Any" },
];

const workflow = (failOn: Severity) => `name: plan
on: pull_request
permissions:
  contents: read
  pull-requests: write
jobs:
  review:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: hashicorp/setup-terraform@v3
        with:
          terraform_wrapper: false
      # Add the login for your cloud account here.
      - run: |
          terraform init
          terraform plan -out plan.out
          terraform show -json plan.out > plan.json
      - uses: senainspace/PlanWarden@main
        with:
          plan: plan.json
          fail-on: ${failOn}
`;

export function PullRequests({ samples, plan }: Props) {
  // "" stands for the user's own file, everything else is the id of a sample.
  const own = plan && !samples.some((s) => sampleName(s.id) === plan.name) ? plan : null;
  const [choice, setChoice] = useState(own ? "" : "shop-new-feature");
  const [failOn, setFailOn] = useState<Severity>("HIGH");
  const [review, setReview] = useState<Review | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true; // false once another plan is chosen, so that a slow answer is ignored
    (async () => {
      try {
        const next = await reviewPlan(choice === "" && own ? own : await loadSample(choice), failOn);
        if (current) { setReview(next); setError(""); }
      } catch (e) {
        if (current) { setReview(null); setError(e instanceof Error ? e.message : String(e)); }
      }
    })();
    return () => { current = false; };
  }, [choice, failOn]);

  const changes = samples.filter((s) => s.area === "Changes");
  const others = samples.filter((s) => s.area !== "Changes");
  const text = workflow(failOn);

  return (
    <>
      <section className="hero">
        <div>
          <h1>Check every pull request</h1>
          <p className="lead">
            PlanWarden compares the cloud before and after a change. It writes the result as a comment
            on GitHub, and a new problem stops the merge. Old problems never block anyone.
          </p>
        </div>
      </section>

      <section>
        <div className="choices">
          <label>Change
            <select value={choice} onChange={(e) => setChoice(e.target.value)}>
              {own && <option value="">{own.name}</option>}
              <optgroup label="Changes to a running system">{changes.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</optgroup>
              <optgroup label="New systems">{others.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</optgroup>
            </select>
          </label>
          <fieldset>
            <legend>New problems that stop the merge</legend>
            <div className="filters">
              {gates.map((g) => <button key={g.key} aria-pressed={failOn === g.key} onClick={() => setFailOn(g.key)}>{g.label}</button>)}
            </div>
          </fieldset>
        </div>

        {error && <p className="error" role="alert">{error}</p>}
        {review && (
          <div aria-live="polite">
            <div className="panel"><ReviewComment stop={review.stop} findings={review.report.findings} fixed={review.report.fixed} /></div>
            <div className={review.stop ? "panel merge stop" : "panel merge"}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d={review.stop ? "M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M9 9l6 6M15 9l-6 6" : "M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M8 12.500l3 3l5-6"} /></svg>
              <b>{review.stop ? "The check failed, so the change cannot be merged" : "The check passed, so the change can be merged"}</b>
              <span className="soft">{review.stop ? "It runs again when the author pushes a fix, and updates the same comment." : "The comment stays on the pull request for the reviewer."}</span>
            </div>
          </div>
        )}
      </section>

      <section className="setup">
        <div>
          <h2>Add it to your repository</h2>
          <ol>
            <li>Save this file as <code>.github/workflows/plan.yml</code>.</li>
            <li>Add the login for your cloud account, so that Terraform can make the plan.</li>
            <li>In the branch rules on GitHub, make the <code>review</code> check required.</li>
          </ol>
        </div>
        <div>
          <div className="title-row"><h3>plan.yml</h3><Copy text={text} /></div>
          <pre tabIndex={0}><code>{text}</code></pre>
        </div>
      </section>
    </>
  );
}
