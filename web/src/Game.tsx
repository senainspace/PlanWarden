import { useEffect, useMemo, useRef, useState } from "react";
import * as api from "./api";
import { clues } from "./clues";
import Dive, { type Scene } from "./Dive";
import { PlanMap, ruleIcons, shortName, typeName } from "./PlanMap";
import { playEnd, playRight, playWrong, setSound, soundIsOn, startPad, stopPad } from "./sound";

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
    <div className="play">
      <section className="hero">
        <div>
          <h1>Bring the light back</h1>
          <p className="lead">The devices of these systems fell asleep, because something in them is unsafe. Find the block that is missing, put it under the right device, and watch it wake up.</p>
          <p className="stats"><span><b>{stars}</b> of {levels.length * 3} stars</span><span><b>{points}</b> points</span></p>
        </div>
      </section>
      <ul className="levels">
        {levels.map((l, i) => (
          <li key={l.id}>
            <button className={`level s${l.stars}`} onClick={() => { startPad(); start(i); }}>
              <span className="number">{i + 1}</span>
              <span className="name">{l.title}</span>
              <span className="about">{l.story}</span>
              <span className="foot"><Stars count={l.stars} /><span>{l.resources} {l.resources === 1 ? "device" : "devices"}</span></span>
            </button>
          </li>
        ))}
      </ul>
    </div>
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
  over: string | null; // the resource under the fix
}

// The server calls the fix of one rule a piece. The player sees it as a building block.
const blockColors = ["#ffd24a", "#7de0ff", "#ff9d7a", "#9df08a", "#d9a5ff", "#ff9ac8", "#8fb4ff", "#ffe9a8", "#7ff0d0"];
function Round({ number, level, onList, onAgain, onNext }: RoundProps) {
  const [items, setItems] = useState<api.LevelItem[]>([]);
  const [pieces, setPieces] = useState<api.Piece[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [round, setRound] = useState<api.Round>({ moves: [], hints: 0 });
  const [answers, setAnswers] = useState<api.Answer[]>([]); // one for every move
  const [hint, setHint] = useState<api.Move | null>(null);
  const [score, setScore] = useState<api.Score | null>(null);
  const [flat, setFlat] = useState(false); // the map instead of the scene
  const [sound, changeSound] = useState(soundIsOn);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dragged = useRef(false); // a drag also ends with a click, which must not place the block again
  const scene = useRef<Scene>(null);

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
    });
    return stopPad;
  }, []);

  const finish = async (done: api.Round) => {
    const result = await api.finishLevel(level.id, done);
    setScore(result);
    setSelected(null);
    if (result.missed.length === 0) playEnd();
  };

  const blockOf = (rule: string) => {
    const at = pieces.findIndex((p) => p.rule === rule);
    return { name: pieces[at].name, color: blockColors[at % blockColors.length] };
  };

  const place = (rule: string, address: string | null, from?: { x: number; y: number }) => {
    if (!address || busy || score) return;
    setSelected(address);
    if (answers.some((a, i) => a.correct && round.moves[i].rule === rule && round.moves[i].address === address)) return;
    run(async () => {
      const answer = await api.sendMove(level.id, { address, rule });
      const done = { ...round, moves: [...round.moves, { address, rule }] };
      const button = document.querySelector(`.spark[data-rule="${rule}"]`)?.getBoundingClientRect();
      scene.current?.dropBlock(address, blockOf(rule), answer.correct, from ?? { x: (button?.left ?? 0) + 60, y: button?.top ?? 0 });
      (answer.correct ? playRight : playWrong)();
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const piece = pieces[Number(e.key) - 1];
      if (piece && !e.ctrlKey && !e.metaKey && !e.altKey) place(piece.rule, selected);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });

  const addressAt = (x: number, y: number) =>
    document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-address]")?.dataset.address ?? scene.current?.pick(x, y) ?? null;
  const startDrag = (rule: string, e: React.PointerEvent<HTMLButtonElement>) => {
    dragged.current = false;
    if (e.button !== 0) return;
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
    if (drag && dragged.current) place(drag.rule, addressAt(e.clientX, e.clientY), { x: e.clientX, y: e.clientY });
    setDrag(null);
  };

  const mistakes = answers.filter((a) => !a.correct).length;
  const won = score !== null && score.missed.length === 0 && score.mistakes < maxMistakes;
  const over = drag?.over ?? hint?.address ?? null;
  const state = useMemo(() => {
    const fixedOn = (address: string) => answers.filter((a, i) => a.correct && round.moves[i].address === address);
    const missed = score?.missed.map((f) => f.address) ?? [];
    const repaired = items.map((i) => i.address).filter((a) => fixedOn(a).length > 0);
    const half = repaired.filter((a) => fixedOn(a).length < fixedOn(a)[0].problems);
    // When the plan goes live, everything that is not broken gets its light.
    const lit = score ? items.map((i) => i.address).filter((a) => !missed.includes(a)) : repaired.filter((a) => !half.includes(a));
    const blocks: Record<string, ReturnType<typeof blockOf>[]> = {};
    answers.forEach((a, i) => { if (a.correct) (blocks[round.moves[i].address] ??= []).push(blockOf(round.moves[i].rule)); });
    return { blocks, lit, half: score ? [] : half, missed, selected, target: over, end: !score ? "" as const : won ? "won" as const : "lost" as const };
  }, [items, answers, score, selected, over]);

  const item = items.find((i) => i.address === selected);
  const last = answers.length - 1;
  const inHand = drag && dragged.current ? pieces.find((p) => p.rule === drag.rule) : undefined;
  const go = (by: number) => {
    const at = items.findIndex((i) => i.address === selected);
    setSelected(items[(at + by + items.length) % items.length].address);
  };

  return (
    <div className="dive">
      {items.length > 0 && !flat && (
        <Dive ref={scene} seed={level.id} items={items} state={state} onSelect={setSelected} onError={() => setFlat(true)} />
      )}
      {flat && (
        <div className="flat round">
          <PlanMap items={items} findings={score?.missed ?? []} selected={selected} onSelect={setSelected} game lit={state.lit} half={state.half} target={over} />
        </div>
      )}

      <header className="bar-top">
        <div>
          <button className="link" onClick={onList}>All levels</button>
          <h1>{number}. {level.title}</h1>
          <p>{level.story}</p>
        </div>
        <div className="tools-top">
          <button className="glass small" aria-pressed={sound} onClick={() => { setSound(!sound); changeSound(!sound); }}>Sound {sound ? "on" : "off"}</button>
          <button className="glass small" onClick={() => setFlat(!flat)}>{flat ? "Cloud view" : "Map view"}</button>
          {!score && <button className="glass small" disabled={busy} onClick={askHint}>Hint, −50 points</button>}
          {!score && <span className="lives" role="img" aria-label={`${mistakes} of ${maxMistakes} mistakes`}>{[0, 1, 2].map((i) => <i key={i} className={i < maxMistakes - mistakes ? "" : "off"} />)}</span>}
          {!score && <button className="go" disabled={busy || items.length === 0} onClick={() => run(() => finish(round))}>Apply the plan</button>}
        </div>
      </header>

      {error && <p className="error" role="alert">{error}</p>}
      {score && <Result score={score} won={won} onList={onList} onAgain={onAgain} onNext={onNext} />}

      {(item || (hint && !hint.address)) && (
        <section className="card-side glass" aria-live="polite">
          {!score && hint && !hint.address && <p className="verdict clean">Nothing is broken any more. Apply the plan.</p>}
          {!score && last >= 0 && round.moves[last].address === selected && <Verdict answer={answers[last]} left={state.half.includes(selected!)} />}
          {score?.missed.filter((f) => f.address === selected).map((f) => <Card key={f.policyId + f.reason} finding={f} title={f.policy} />)}
          {item && <Reading item={item} />}
          {!score && items.length > 1 && (
            <p className="step"><button className="link" onClick={() => go(-1)}>Previous</button><button className="link" onClick={() => go(1)}>Next device</button></p>
          )}
        </section>
      )}

      {!score && (
        <section className="dock" aria-label="Fixes">
          <p>{!selected ? (flat ? "Choose a resource to read it." : <>Choose a device to read it<span className="wide">. You can also fly with W A S D</span>.</>) : answers.length === 0 ? "Is something wrong here? Drop a block on this device, or click it." : ""}</p>
          <div className="sparks">
            {pieces.map((p, i) => (
              <button
                key={p.rule}
                style={{ "--block": blockOf(p.rule).color } as React.CSSProperties}
                className={hint?.rule === p.rule ? "spark target" : "spark"}
                data-rule={p.rule}
                title={p.fix}
                onPointerDown={(e) => startDrag(p.rule, e)}
                onPointerMove={moveDrag}
                onPointerUp={endDrag}
                onPointerCancel={() => setDrag(null)}
                onClick={() => !dragged.current && place(p.rule, selected)}
              >
                <Icon rule={p.rule} />
                {p.name}
                {i < 9 && <kbd>{i + 1}</kbd>}
              </button>
            ))}
          </div>
        </section>
      )}
      {drag && inHand && <div className="spark ghost" style={{ left: drag.x, top: drag.y, "--block": blockOf(inHand.rule).color } as React.CSSProperties} aria-hidden="true"><Icon rule={inHand.rule} />{inHand.name}</div>}
    </div>
  );
}

const Icon = ({ rule }: { rule: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d={ruleIcons[rule] ?? "M5 5h14v14H5z"} /></svg>
);

// Reading shows a resource in plain words first, and as code for those who want it.
function Reading({ item }: { item: api.LevelItem }) {
  const found = clues(item);
  return (
    <>
      <h2>{shortName(item)}</h2>
      <p className="kind">{typeName(item.type)}{item.access && `, open to the internet: ${item.access}`}</p>
      <ul className="clues">
        {found.map((c, i) => <li key={i}>{c.meaning}<code>{c.setting}</code></li>)}
        {found.length === 0 && <li>It only connects or names other things.</li>}
      </ul>
      {item.settings && (
        <details key={item.address}>
          <summary>All settings</summary>
          <pre tabIndex={0}><code>{settingLines(item.settings).join("\n")}</code></pre>
        </details>
      )}
    </>
  );
}

// Verdict tells the player what the last fix did.
function Verdict({ answer, left }: { answer: api.Answer; left: boolean }) {
  if (!answer.correct) return <p className="verdict HIGH"><b>This fix does not help here.</b> Read the device again.</p>;
  return (
    <>
      {answer.findings.map((f) => <Card key={f.reason} finding={f} title="It works again" good />)}
      {left && <p className="verdict MEDIUM"><b>Something else is wrong with this device.</b></p>}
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
    score.mistakes === maxMistakes ? "Three wrong blocks. The release was stopped."
    : score.total === 0 ? (score.mistakes === 0 ? "Right, this system was safe from the start." : "This system was safe from the start.")
    : left === 0 ? "The whole system has its light back."
    : `The plan went live with ${left} of ${score.total} problems. Fly to the red devices to see them.`;
  return (
    <div className="ending glass" role="status">
      <Stars count={score.stars} />
      <p><b>{score.points} points.</b> {text}</p>
      <p className="samples">
        {score.stars < 3 && <button className={won ? "glass" : "go"} onClick={onAgain}>Try again</button>}
        {onNext && <button className={won ? "go" : "glass"} onClick={onNext}>Next level</button>}
        <button className="glass" onClick={onList}>All levels</button>
      </p>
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
