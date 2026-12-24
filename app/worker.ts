import { solve } from "./planner";
self.onmessage = ({ data }) => {
  self.postMessage(solve(data.model, data.grid, data.config));
};
