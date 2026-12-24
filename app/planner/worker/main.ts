import { solve } from "../solver";
import type { SearchInput } from "./search";

self.onmessage = ({ data }: MessageEvent<SearchInput>) => {
  self.postMessage(solve(data.model, data.grid, data.config));
};
