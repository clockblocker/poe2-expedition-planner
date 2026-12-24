#pragma once
#include "types.hpp"
#include <algorithm>
#include <chrono>
#include <cmath>
#include <map>
#include <memory>
#include <optional>

namespace expedition {
using namespace wire;
using Clock = std::chrono::steady_clock;
constexpr float unit = wire::world_per_cell;
inline std::string lower(std::string s) {
  for (auto &c : s)
    if (c >= 'A' && c <= 'Z')
      c += 'a' - 'A';
  return s;
}
class Reader {
  struct Impl;
  std::unique_ptr<Impl> impl;

public:
  Reader();
  ~Reader();
  bool read(Frame &);
  void view(Frame &);
};
std::vector<char> encode(const Frame &);
} // namespace expedition