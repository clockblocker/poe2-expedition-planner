#pragma once
#include <cstddef>
#include <cstdint>
#include <string>
#include <vector>
namespace wire {
// Positions use terrain grid cells for XY and game world units for height.
inline constexpr float world_per_cell = 250.f / 23.f;
struct Point {
  float x{}, y{}, z{};
};
struct Target {
  Point p;
  std::string marker;
};
struct Relic {
  Point p;
  std::vector<std::string> mods;
};
struct Station {
  Point p;
  std::string rune;
  int index{-1}, slot{-1}, holes{};
  bool unique{};
};
struct Chest {
  uint32_t id{};
  Point p;
  std::string kind;
  int rarity{};
  bool opened{};
};
struct Drop {
  uint32_t id{};
  Point p;
  std::string name;
  int count{1};
};
struct View {
  std::vector<float> camera;
  Point player;
  bool map_open{};
  float shift_x{}, shift_y{}, zoom{};
};
// A full encounter update replaces all entity lists. An empty terrain payload
// reuses the last grid from this area. View-only frames never replace lists.
struct Frame {
  int version{1};
  uint32_t pid{}, area{};
  bool updated{}, active{}, started{};
  View view;
  std::string league;
  int level{}, remaining{-1};
  float radius{}, range{}, world_scale{world_per_cell};
  Point detonator;
  std::vector<Point> placed;
  std::vector<Target> targets;
  std::vector<Relic> relics;
  std::vector<Station> stations;
  std::vector<Chest> chests;
  std::vector<Drop> drops;
  int pitch{};
  std::vector<std::byte> terrain;
};
} // namespace wire