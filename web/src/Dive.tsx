import { useEffect, useImperativeHandle, useRef, type Ref } from "react";
import type { LevelItem } from "./api";
import { groupOf, shortName, typeName } from "./PlanMap";
import { createWorld, type World, type WorldState } from "./world";

export type Scene = Pick<World, "pick" | "dropBlock">;

interface Props {
  ref: Ref<Scene>;
  seed: string;
  items: LevelItem[];
  state: WorldState;
  onSelect: (address: string) => void;
  onError: () => void; // this browser cannot draw it
}

// Dive connects React to the scene. The names of the devices are normal buttons above the canvas.
export default function Dive({ ref, seed, items, state, onSelect, onError }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef<(HTMLButtonElement | null)[]>([]);
  const world = useRef<World | null>(null);
  const select = useRef(onSelect);
  select.current = onSelect;

  useEffect(() => {
    try {
      labels.current.length = items.length;
      const devices = items.map((i) => ({ address: i.address, group: groupOf(i).name, open: i.access !== "" }));
      world.current = createWorld(canvas.current!, labels.current as HTMLElement[], devices, seed, (a) => select.current(a));
    } catch (e) {
      console.warn("no scene:", e);
      onError();
    }
    return () => world.current?.dispose();
  }, []);

  useEffect(() => world.current?.update(state), [state]);
  useImperativeHandle(ref, () => ({
    pick: (x, y) => world.current?.pick(x, y) ?? null,
    dropBlock: (...args) => world.current?.dropBlock(...args),
  }), []);

  return (
    <div className="scene">
      <canvas ref={canvas} aria-hidden="true" />
      {items.map((item, i) => {
        const mark = state.missed.includes(item.address) ? "bad" : state.lit.includes(item.address) ? "lit" : state.half.includes(item.address) ? "half" : "";
        return (
          <button
            key={item.address}
            ref={(e) => { labels.current[i] = e; }}
            className={`device ${mark} ${state.target === item.address ? "target" : ""}`}
            data-address={item.address}
            aria-pressed={state.selected === item.address}
            onClick={() => onSelect(item.address)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={groupOf(item).icon} /></svg>
            <span><b>{shortName(item)}</b>{typeName(item.type)}</span>
          </button>
        );
      })}
    </div>
  );
}
