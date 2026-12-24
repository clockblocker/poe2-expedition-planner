import { Equal } from "effect";
import type { Point } from "../contracts/frame";
import type { Model } from "./model";
import { d2, empty, evaluate, type Grid, type Route } from "./solver";

export function invalidatesRoute(previous: Model, next: Model) {
  return (
    (!next.started && (previous.started || next.count !== previous.count)) ||
    next.radius !== previous.radius ||
    next.range !== previous.range ||
    !Equal.equals(previous.start, next.start) ||
    !Equal.equals(previous.hazards, next.hazards) ||
    !Equal.equals(previous.buffs, next.buffs) ||
    !Equal.equals(previous.targets, next.targets) ||
    !Equal.equals(previous.rewards, next.rewards)
  );
}

const placementTolerance = 5;

// Entity traversal order need not match placement order. Match only a prefix,
// consuming each explosive once, and recheck reach and score from actual points.
export function followRoute(
  model: Model,
  grid: Grid,
  route: Route,
  placed: readonly Point[],
): Route {
  if (
    !placed.length ||
    placed.length > route.path.length ||
    (model.count >= 0 && route.path.length - placed.length > model.count)
  )
    return empty();
  const unused = [...placed];
  const path = [...route.path];
  for (let i = 0; i < placed.length; i++) {
    let closest = 0;
    for (let j = 1; j < unused.length; j++)
      if (d2(path[i], unused[j]) < d2(path[i], unused[closest])) closest = j;
    if (d2(path[i], unused[closest]) > placementTolerance ** 2) return empty();
    path[i] = unused.splice(closest, 1)[0];
  }
  const checked = evaluate(
    { ...model, started: false, count: path.length },
    grid,
    path,
  );
  return checked.path.length ? { ...checked, path } : empty();
}
