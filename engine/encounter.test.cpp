#include "encounter.hpp"
#include <iostream>
#include <limits>
#include <source_location>
#include <stdexcept>

using namespace expedition;
using namespace wire;

// The native build runs tests in Release, where assert is disabled.
void check(bool ok,
           std::source_location where = std::source_location::current()) {
  if (!ok) {
    std::cerr << where.file_name() << ':' << where.line() << " check failed\n";
    throw std::runtime_error("encounter regression");
  }
}

int main() {
  Encounter encounter;
  check(!encounter.active());
  encounter.found = true;
  encounter.targets[7] = {{1, 2, 3}, "boss"};
  encounter.relics[3] = {{4, 5, 6}, {}};
  encounter.rewards[1] = {};
  Frame first;
  encounter.publish(first, 3);
  check(first.active && !first.started && first.remaining == 3);
  check(first.targets.size() == 1 && first.stations.size() == 1);
  check(first.relics.size() == 1 && first.relics.front().mods.empty());

  Frame second;
  encounter.rewards.erase(1);
  encounter.publish(second, 2);
  check(second.started && second.stations.empty() &&
        second.targets.size() == 1);
  check(first.stations.size() == 1);

  Frame placed;
  placed.placed.push_back({1, 2, 3});
  encounter.publish(placed, -1);
  check(placed.started);
  encounter.done = true;
  check(!encounter.active());
  encounter = {};
  encounter.found = true;
  Frame newArea;
  encounter.publish(newArea, 1);
  check(!newArea.started && newArea.targets.empty() && newArea.relics.empty());

  check(matchesTerrain(1, 1, 12, 12 * 23));
  check(matchesTerrain(2, 1, 23, 23 * 23));
  check(!matchesTerrain(1, 1, 11, 11 * 23));
  check(!matchesTerrain(1, 1, 12, 12 * 23 - 1));
  check(!matchesTerrain(4097, 1, 12, 12 * 23));
  check(validGridSize(64 * 1024 * 1024, 1024));
  check(!validGridSize(64 * 1024 * 1024 + 1024, 1024));
  check(!validGridSize(65537, 1));
  check(!validGridSize(3, 2) && !validGridSize(3, 0) && !validGridSize(3, -1));

  View view;
  view.player = {world_per_cell, world_per_cell * 2, 42};
  check(!normalizeView(view));
  view.camera.resize(16);
  check(normalizeView(view));
  check(view.player.x == 1 && view.player.y == 2 && view.player.z == 42);
  view.camera[8] = std::numeric_limits<float>::quiet_NaN();
  check(!normalizeView(view));
  view.camera[8] = 0;
  view.player.z = std::numeric_limits<float>::infinity();
  check(!normalizeView(view));
}
