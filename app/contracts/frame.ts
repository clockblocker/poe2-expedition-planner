import type { ReadFrameSuccess } from "../../build/wire";

// Keep app names independent of the generator's internal schema identifiers.
export type Frame = typeof ReadFrameSuccess.Type;
export type Point = Frame["detonator"];
export type View = Frame["view"];
export type Station = Frame["stations"][number];
export type Chest = Frame["chests"][number];
export type Drop = Frame["drops"][number];
