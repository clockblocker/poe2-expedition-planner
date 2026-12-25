import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import { project, scene, type Scene } from "./screen";
import type { OverlayBridge } from "../contracts/display";
import type { Point } from "../contracts/frame";
declare global {
  interface Window {
    expedition: OverlayBridge;
  }
}
const ex = (v: number) =>
  v > 0
    ? v.toLocaleString("en-US", { maximumFractionDigits: 2 }) + " ex"
    : "Unpriced";
const gold = "#ffd47a",
  teal = "#6ae3c1",
  red = "#ff7966";
function Marks({ d, planned, placed, map }: Scene & { map: boolean }) {
  const w = d.bounds.width,
    h = d.bounds.height;
  const at = (p: Point) => project(p, d.view, d.unit, w, h, map);
  const nodes = [d.start, ...d.route.path].map(at);
  const circles = (list: Scene["planned"], color: string) =>
    list.map((edges, i) => {
      let path = "";
      for (const { a, b } of edges) {
        const u = at(a),
          v = at(b);
        if (u && v) path += "M" + u.x + "," + u.y + "L" + v.x + "," + v.y;
      }
      return (
        <path
          key={i}
          d={path}
          stroke={color}
          fill="none"
          strokeWidth="2"
          opacity=".84"
        />
      );
    });
  return (
    <g className="marks">
      {circles(planned, gold)}
      {circles(placed, teal)}
      {nodes.map((p, i) => {
        const prev = nodes[i - 1];
        return (
          p &&
          prev && (
            <line
              key={i}
              x1={prev.x}
              y1={prev.y}
              x2={p.x}
              y2={p.y}
              stroke={gold}
              strokeDasharray="7 5"
              strokeWidth="2.5"
            />
          )
        );
      })}
      {nodes.map((p, i) => {
        if (!p) return null;
        const matched = i > 0 && i <= d.placed.length;
        const color = matched ? teal : gold;
        return (
          <g
            key={i}
            data-step={i || undefined}
            transform={`translate(${p.x} ${p.y})`}
          >
            {i === 0 ? (
              <>
                <path
                  d="M0 -12L12 0L0 12L-12 0Z"
                  fill="#11181a"
                  stroke={gold}
                  strokeWidth="2"
                />
                <circle r="4" fill={gold} />
                <text y="32" fill={gold}>
                  Detonator
                </text>
              </>
            ) : (
              <>
                <circle
                  r="14"
                  fill="#12191b"
                  stroke={color}
                  strokeWidth="2.3"
                />
                <text y="5" fill={color}>
                  {matched ? "✓" : i}
                </text>
              </>
            )}
          </g>
        );
      })}
      {d.hazards.map(({ p, reason }, i) => {
        const atp = at(p);
        return (
          atp && (
            <g key={i} transform={`translate(${atp.x} ${atp.y})`}>
              <path d="M-8 -8L8 8M-8 8L8 -8" stroke={red} strokeWidth="4" />
              <text fill={red} y="28">
                {reason}
              </text>
            </g>
          )
        );
      })}
      {d.rewards.map(({ p, offers }, i) => {
        const pt = at(p);
        return (
          pt && (
            <g key={i} transform={`translate(${pt.x} ${pt.y - 34})`}>
              <text fill={teal}>
                {i + 1} · {ex(offers[0]?.ex ?? 0)}
              </text>
            </g>
          )
        );
      })}
    </g>
  );
}
function Overlay(props: Scene) {
  const { d } = props;
  const { width: w, height: h } = d.bounds;
  const ranked = d.rewards
    .map((r, i) => ({ ...r, id: i + 1 }))
    .sort((a, b) => (b.offers[0]?.ex || 0) - (a.offers[0]?.ex || 0));
  return (
    <div className={d.demo ? "preview" : "live"}>
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
        {d.demo && (
          <>
            <defs>
              <pattern
                id="grid"
                width="72"
                height="48"
                patternUnits="userSpaceOnUse"
              >
                <path
                  d="M0 24L36 0L72 24L36 48Z"
                  fill="none"
                  stroke="#719a99"
                  opacity=".14"
                />
              </pattern>
            </defs>
            <rect width={w} height={h} fill="url(#grid)" />
          </>
        )}
        {d.view.camera.length === 16 && <Marks {...props} map={false} />}
        {d.view.map_open && <Marks {...props} map />}
      </svg>
      <aside>
        <header>
          <span>◆</span> EXPEDITION {d.demo && <em>REPLAY</em>}
        </header>
        <section>
          <strong>{d.status}</strong>
          <div className="value">{d.route.ex > 0 ? ex(d.route.ex) : "—"}</div>
          <small>
            {d.rareChest.ready
              ? "Monoliths + est. rare currency chests"
              : "Best available rewards on route"}
          </small>
          <div className="stats">
            {[
              ["Explosives", d.remaining < 0 ? "?" : d.remaining],
              ["Radius", Math.round(d.radius)],
              ["Range", Math.round(d.range)],
            ].map(([label, n]) => (
              <div key={label}>
                <b>{n}</b>
                {label}
              </div>
            ))}
          </div>
          {!d.demo && (
            <small className="samples">
              {d.rareChest.ready
                ? `Rare currency chest EV: ${ex(d.rareChest.ex)} (n=${d.rareChest.samples})`
                : `Rare currency chests: ${d.rareChest.samples}/${d.rareChest.minSamples}` +
                  (d.rareChest.samples > 0
                    ? ` · ${ex(d.rareChest.ex)} avg`
                    : "")}
            </small>
          )}
        </section>
        {ranked.length > 0 && (
          <section>
            <h2>Monolith rewards</h2>
            {ranked.slice(0, 4).map((r) => (
              <article key={r.id}>
                <div className="line">
                  <i>{r.id}</i>
                  <span>
                    {r.offers[0]?.name || "Unknown"}
                    {r.offers[0]?.count > 1 ? " ×" + r.offers[0].count : ""}
                  </span>
                  <b>{ex(r.offers[0]?.ex ?? 0)}</b>
                </div>
                <small>{r.offers[0]?.runes.join(" › ")}</small>
              </article>
            ))}
            <small>{d.market}</small>
          </section>
        )}
        <footer>
          <kbd>F5</kbd> Plan <kbd>F6</kbd> Clear <kbd>F9</kbd> Exit
        </footer>
      </aside>
    </div>
  );
}
function App() {
  const [frame, setFrame] = useState<Scene>();
  useEffect(
    () => window.expedition.listen((d) => setFrame((prev) => scene(prev, d))),
    [],
  );
  useEffect(() => window.expedition.ready(), [frame]);
  return frame ? <Overlay {...frame} /> : null;
}
createRoot(document.getElementById("root")!).render(<App />);
