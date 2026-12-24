#pragma once
#include "types.hpp"
#include <algorithm>
#include <cmath>
#include <map>

namespace expedition {
// Keep discoveries until the area changes. The visible entities can be only
// a subset of the encounter, while placed explosives belong to one frame.
struct Encounter {
  std::map<uint32_t, wire::Target> targets;
  std::map<uint32_t, wire::Relic> relics;
  std::map<uint32_t, wire::Station> rewards;
  bool found{}, done{};
  wire::Point detonator;
  static constexpr float defaultRadius = 30, defaultRange = 87;
  float radius = defaultRadius, range = defaultRange;

  bool active() const { return found && !done; }

  void publish(wire::Frame &frame, int remaining) {
    frame.active = active();
    if (!frame.active)
      return;
    frame.detonator = detonator;
    frame.remaining = remaining;
    if (remaining >= 0)
      maxCount = std::max(maxCount, remaining + int(frame.placed.size()));
    frame.started =
        !frame.placed.empty() || (remaining >= 0 && remaining < maxCount);
    frame.radius = radius;
    frame.range = range;
    for (const auto &[_, v] : targets)
      frame.targets.push_back(v);
    for (const auto &[_, v] : relics)
      frame.relics.push_back(v);
    for (const auto &[_, v] : rewards)
      frame.stations.push_back(v);
  }

private:
  int maxCount{};
};

inline bool validGridSize(size_t bytes, int pitch) {
  constexpr size_t maxBytes = 64 * 1024 * 1024;
  if (!bytes || bytes > maxBytes || pitch <= 0 || pitch > 65536)
    return false;
  const auto stride = static_cast<size_t>(pitch);
  return bytes % stride == 0 && bytes / stride <= 65536;
}

// The terrain packs two four-bit cells per byte, rounding up each row.
inline bool matchesTerrain(size_t width, size_t height, int pitch,
                           size_t bytes) {
  constexpr size_t cellsPerTile = 23;
  if (!width || !height || width > 4096 || height > 4096 || pitch <= 0)
    return false;
  const auto stride = (width * cellsPerTile + 1) / 2;
  return static_cast<size_t>(pitch) == stride &&
         bytes == stride * height * cellsPerTile;
}

inline bool normalizeView(wire::View &v) {
  if (!std::isfinite(v.player.x) || !std::isfinite(v.player.y) ||
      !std::isfinite(v.player.z) || v.camera.size() != 16 ||
      !std::ranges::all_of(v.camera, [](float n) { return std::isfinite(n); }))
    return false;
  v.player.x /= wire::world_per_cell;
  v.player.y /= wire::world_per_cell;
  return true;
}
} // namespace expedition
