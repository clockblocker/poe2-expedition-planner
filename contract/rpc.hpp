#pragma once
#include "types.hpp"
#include <rfl/rpc.hpp>
namespace wire {
struct ReadOptions {
  bool refresh{};
};
using ReadFrame = rfl::rpc::Procedure<"ReadFrame", ReadOptions, Frame>;
} // namespace wire