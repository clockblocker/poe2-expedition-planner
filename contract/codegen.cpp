#include "rpc.hpp"
#include <iostream>
#include <rfl/rpc/effect_typescript.hpp>

int main(int argc, char **argv) {
  if (argc != 2)
    return 1;
  const auto result = rfl::rpc::effect::generate_typescript<wire::ReaderApi>(
      argv[1], {.msgpack = true});
  if (!result) {
    std::cerr << result.error().what() << '\n';
    return 1;
  }
}
