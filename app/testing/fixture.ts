import { Schema } from "effect";
import { decode } from "msgpackr";
import { ReadFrameSuccess } from "../../build/wire";

export const frame = Schema.decodeUnknownSync(ReadFrameSuccess)(
  decode(await Bun.file("build/fixture.bin").bytes()),
);
export const p = (x: number, y = 100) => ({ x, y, z: 0 });
