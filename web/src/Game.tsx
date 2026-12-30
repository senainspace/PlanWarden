import { useEffect, useRef, useState } from "react";
import * as api from "./api";
import { PlanMap, ruleIcons } from "./PlanMap";
import { Warden } from "./Warden";

const maxMistakes = 3; // the same number as in game.go

export function Game() {
  const [levels, setLevels] = useState<api.Level[]>([]);
  const [current, setCurrent] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");

  const load = () => api.getLevels().then(setLevels, (e: Error) => setError(e.message));
  useEffect(() => { load(); }, []);

  const start = (index: number | null) => {
    setCurrent(index);
    setAttempt(attempt + 1); // the same level can start again
    load(); // the stars may have changed
    window.scrollTo(0, 0);
  };

  if (error) return <p className="error" role="alert">{error}</p>;
  if (current !== null) {
    const next = current + 1 < levels.length ? current + 1 : null;
    return <Round key={attempt} number={current + 1} level={levels[current]} onList={() => start(null)} onAgain={() => start(current)} onNext={next === null ? undefined : () => start(next)} />;
  }

  const stars = levels.reduce((sum, l) => sum + l.stars, 0);
  const points = levels.reduce((sum, l) => sum + l.points, 0);
  return (
    <>
      <section className="hero">
        <div>
          <h1>Repair the plan <em>before it goes live</em></h1>
          <p className="lead">Read the settings, and drag the right piece onto each unsafe resource. Some plans are already safe, so do not trust every piece.</p>
          <p className="stats"><span><b>{stars}</b> of {levels.length * 3} stars</span><span><b>{points}</b> points</span></p>
        </div>
        <Warden worried={stars < levels.length * 3} />
      </section>
      <ul className="levels">
        {levels.map((l, i) => (
          <li key={l.id}>
            <button className={l.played ? "card level done" : "card level"} onClick={() => start(i)}>
              <span className="number">{i + 1}</span>
              <span className="name">{l.title}</span>
              <span className="about">{l.story}</span>
              <span className="foot"><Stars count={l.stars} /><span className="soft">{l.resources} {l.resources === 1 ? "resource" : "resources"}</span></span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

const Stars = ({ count }: { count: number }) => (
  <span className="stars" role="img" aria-label={`${count} of 3 stars`}><b>{"★".repeat(count)}</b>{"★".repeat(3 - count)}</span>
);

interface RoundProps {
  number: number;
  level: api.Level;
  onList: () => void;
  onAgain: () => void;
  onNext?: () => void;
}

interface Drag {
  rule: string;
  x: number;
  y: number;
  over: string | null; // the resource under the piece
}

const addressAt = (x: number, y: number) =>
  document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-address]")?.dataset.address ?? null;

function Round({ number, level, onList, onAgain, onNext }: RoundProps) {
  const [items, setItems] = useState<api.LevelItem[]>([]);
  const [pieces, setPieces] = useState<api.Piece[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null); // the rule of the piece in hand, without dragging
  const [drag, setDrag] = useState<Drag | null>(null);
  const [round, setRound] = useState<api.Round>({ moves: [], hints: 0 });
  const [answers, setAnswers] = useState<api.Answer[]>([]); // one for every move
  const [hint, setHint] = useState<api.Move | null>(null);
  const [score, setScore] = useState<api.Score | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dragged = useRef(false); // a drag also ends with a click, which must not pick the piece

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    run(async () => {
      const loaded = await api.getLevel(level.id);
      setItems(loaded.items);
      setPieces(loaded.pieces);
      setSelected(loaded.items[0].address);
    });
  }, []);

  const finish = async (done: api.Round) => {
    setScore(await api.finishLevel(level.id, done));
    setSelected(null);
    setPicked(null);
    window.scrollTo(0, 0);
  };

  const place = (rule: string, address: string) => {
    setPicked(null);
    setSelected(address);
    if (busy || score || answers.some((a, i) => a.correct && round.moves[i].rule === rule && round.moves[i].address === address)) return;
    run(async () => {
      const answer = await api.sendMove(level.id, { address, rule });
      const done = { ...round, moves: [...round.moves, { address, rule }] };
      setRound(done);
      setAnswers([...answers, answer]);
      setHint(null);
      if ([...answers, answer].filter((a) => !a.correct).length === maxMistakes) await finish(done);
    });
  };

  const askHint = () =>
    run(async () => {
      const move = await api.getHint(level.id, round);
      setRound({ ...round, hints: round.hints + 1 });
      setHint(move);
      if (move.address) setSelected(move.address);
    });

  const startDrag = (rule: string, e: React.PointerEvent<HTMLButtonElement>) => {
    dragged.current = false;
    if (e.button !== 0 || score) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ rule, x: e.clientX, y: e.clientY, over: null });
  };
  const moveDrag = (e: React.PointerEvent) => {
    if (!drag) return;
    if (!dragged.current && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
    dragged.current = true;
    setDrag({ ...drag, x: e.clientX, y: e.clientY, over: addressAt(e.clientX, e.clientY) });
  };
  const endDrag = (e: React.PointerEvent) => {
    const address = addressAt(e.clientX, e.clientY);
    if (drag && dragged.current && address) place(drag.rule, address);
    setDrag(null);
  };

  const mistakes = answers.filter((a) => !a.correct).length;
  const fixed = answers.length - mistakes;
  const fixedOn = (address: string) => answers.filter((a, i) => a.correct && round.moves[i].address === address);
  const repaired = items.map((i) => i.address).filter((a) => fixedOn(a).length > 0);
  const half = repaired.filter((a) => fixedOn(a).length < fixedOn(a)[0].problems);
  // When the plan goes live, everything that is not broken gets its light.
  const lit = score ? items.map((i) => i.address).filter((a) => !score.missed.some((f) => f.address === a)) : repaired.filter((a) => !half.includes(a));
  const won = score !== null && score.missed.length === 0 && score.mistakes < maxMistakes;

  const item = items.find((i) => i.address === selected);
  const last = answers.length - 1;
  const missed = score?.missed.filter((f) => f.address === selected) ?? [];
  const inHand = drag && dragged.current ? pieces.find((p) => p.rule === drag.rule) : undefined;

  return (
    <div className="round">
      <section className="hero">
        <div>
          <button className="link" onClick={onList}>All levels</button>
          <h1>{number}. {level.title}</h1>
          <p className="lead">{level.story}</p>
        </div>
        {!score && (
          <div className="stats">
            <span>Repaired <b>{fixed}</b></span>
            <span>Mistakes <b>{mistakes}</b> of {maxMistakes}</span>
            <span>Hints <b>{round.hints}</b></span>
            <button className="button main" disabled={busy || items.length === 0} onClick={() => run(() => finish(round))}>Apply the plan</button>
          </div>
        )}
      </section>
      {error && <p className="error" role="alert">{error}</p>}
      {score && <Result score={score} won={won} onList={onList} onAgain={onAgain} onNext={onNext} />}

      <div className="play">
        <PlanMap
          items={items}
          findings={score?.missed ?? []}
          selected={selected}
          onSelect={(address) => (picked && address ? place(picked, address) : picked && selected ? place(picked, selected) : setSelected(address))}
          game
          lit={lit}
          half={half}
          target={drag?.over ?? hint?.address}
        />
        <div className="side">
          {!score && (
            <section aria-label="Pieces">
              <div className="title-row">
                <h2>Pieces</h2>
                <button className="link" disabled={busy} onClick={askHint}>Hint (−50)</button>
              </div>
              <div className="pieces">
                {pieces.map((p) => (
                  <button
                    key={p.rule}
                    className={hint?.rule === p.rule ? "piece target" : "piece"}
                    data-rule={p.rule}
                    aria-pressed={picked === p.rule}
                    onPointerDown={(e) => startDrag(p.rule, e)}
                    onPointerMove={moveDrag}
                    onPointerUp={endDrag}
                    onPointerCancel={() => setDrag(null)}
                    onClick={() => !dragged.current && setPicked(picked === p.rule ? null : p.rule)}
                  >
                    <Icon rule={p.rule} />
                    {p.name}
                  </button>
                ))}
              </div>
              <p className="soft small">
                {picked ? "Now choose the resource that needs this piece." : "Drag a piece onto a resource. You can use a piece more than once."}
              </p>
            </section>
          )}
          <section className="inspector" aria-live="polite">
            {!score && hint && !hint.address && <p className="verdict clean">Nothing is broken any more. Apply the plan.</p>}
            {last >= 0 && round.moves[last].address === selected && !score && <Verdict answer={answers[last]} left={half.includes(selected)} />}
            {missed.map((f) => <Card key={f.policyId + f.reason} finding={f} title={f.policy} />)}
            {!item && <p className="soft">{score && score.missed.length > 0 ? "Choose a red resource to see what was wrong." : "Choose a resource to read its settings."}</p>}
            {item && (
              <>
                <h2>{item.address}</h2>
                <pre tabIndex={0}><code>{item.settings ? settingLines(item.settings).join("\n") : "This resource will be deleted."}</code></pre>
              </>
            )}
          </section>
        </div>
      </div>
      {drag && inHand && (
        <div className="piece ghost" style={{ left: drag.x, top: drag.y }} aria-hidden="true"><Icon rule={inHand.rule} />{inHand.name}</div>
      )}
    </div>
  );
}

const Icon = ({ rule }: { rule: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d={ruleIcons[rule] ?? "M5 5h14v14H5z"} /></svg>
);

// Verdict tells the player what the last piece did.
function Verdict({ answer, left }: { answer: api.Answer; left: boolean }) {
  if (!answer.correct) return <p className="verdict HIGH"><b>This piece does not belong here.</b> Read the settings again.</p>;
  return (
    <>
      {answer.findings.map((f) => <Card key={f.reason} finding={f} title="Repaired" good />)}
      {left && <p className="verdict MEDIUM"><b>Something else is wrong with this resource.</b></p>}
    </>
  );
}

const Card = ({ finding, title, good }: { finding: api.Finding; title: string; good?: boolean }) => (
  <div className={`verdict ${good ? "clean" : finding.severity}`}>
    <b>{title}</b>
    <p>{good && `${finding.policy}: `}{finding.reason}.</p>
    <p>{finding.fix}</p>
  </div>
);

function Result({ score, won, onList, onAgain, onNext }: { score: api.Score; won: boolean } & Pick<RoundProps, "onList" | "onAgain" | "onNext">) {
  const left = score.total - score.fixed;
  const text =
    score.mistakes === maxMistakes ? "Three wrong pieces. The release was stopped."
    : score.total === 0 ? (score.mistakes === 0 ? "Right, this plan was safe from the start." : "This plan was safe from the start.")
    : left === 0 ? "Everything is repaired, and the plan is live."
    : `The plan went live with ${left} of ${score.total} problems. They are red on the map.`;
  return (
    <div className="score" role="status">
      <Warden worried={!won} />
      <div>
        <Stars count={score.stars} />
        <p><b>{score.points} points.</b> {text}</p>
        <p className="samples">
          {score.stars < 3 && <button className={won ? "button" : "button main"} onClick={onAgain}>Try again</button>}
          {onNext && <button className={won ? "button main" : "button"} onClick={onNext}>Next level</button>}
          <button className="button" onClick={onList}>Back to all levels</button>
        </p>
      </div>
    </div>
  );
}

// settingLines writes the settings like Terraform code. Empty settings are left out.
function settingLines(settings: Record<string, unknown>, indent = ""): string[] {
  return Object.entries(settings).flatMap(([name, value]) => {
    const parsed = parseJson(value);
    if (parsed === null || parsed === "" || (Array.isArray(parsed) && parsed.length === 0)) return [];
    const blocks = Array.isArray(parsed) ? parsed : [parsed];
    if (typeof blocks[0] === "object") {
      return blocks.flatMap((b) => [`${indent}${name} {`, ...settingLines(b, indent + "  "), `${indent}}`]);
    }
    return [`${indent}${name} = ${JSON.stringify(parsed)}`];
  });
}

// IAM policies are JSON text inside the settings.
function parseJson(value: unknown): unknown {
  if (typeof value !== "string" || !value.startsWith("{")) return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}
