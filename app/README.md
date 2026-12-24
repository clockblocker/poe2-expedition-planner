# Expedition Planner application

Start at [backend/main.ts](backend/main.ts) to follow a frame from the native reader to the overlay. The [session](backend/session.ts) owns the encounter state and decides when a route is still usable.

| Directory               | What lives here                                                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| [backend](backend/)     | The Bun frame loop, hotkeys and session. [Platform adapters](backend/platform/) handle reader RPC, settings files and Windows calls. |
| [contracts](contracts/) | Typed actions, settings, display messages and aliases for the [native frame types](../contract/types.hpp).                           |
| [market](market/)       | [Quote refresh and caching](market/quotes.ts) and [recipe valuation](market/prices.ts).                                              |
| [planner](planner/)     | Encounter preparation, route search, placement checks and the [worker lifecycle](planner/worker/).                                   |
| [overlay](overlay/)     | The [React renderer](overlay/main.tsx), projected coordinates and cached blast outlines. [Electron](../desktop/) hosts the window.   |
| [testing](testing/)     | Fixtures and in-memory files shared by the tests next to each module.                                                                |

## Following a route

1. [model.ts](planner/model.ts) turns a frame, settings and prices into targets, hazards and bonuses.
2. [search.ts](planner/worker/search.ts) starts a worker and cancels superseded searches. The [solver](planner/solver.ts) scores possible routes using the prepared model and terrain.
3. [progress.ts](planner/progress.ts) checks subsequent frames against the plan and re-evaluates the route from actual placements.
4. The session publishes a [display frame](contracts/display.ts). The overlay [projects the route](overlay/screen.ts) onto the camera view or map.

Run `bun run build` from the repository root to generate bindings and fixtures. Use `bun test app/planner` for focused planner tests or `bun run e2e` for the [full checks](../README.md#checks).
