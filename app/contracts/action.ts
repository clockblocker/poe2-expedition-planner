import { Schema } from "effect";

export const Action = Schema.Literals(["quit", "clear", "plan", "reload"]);
export type Action = typeof Action.Type;
export const isAction = Schema.is(Action);
