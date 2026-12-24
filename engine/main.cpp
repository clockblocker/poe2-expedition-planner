#include "core.hpp"
#include "rpc.hpp"
#include <fstream>
#include <rfl/rpc/effect_msgpack.hpp>
#include <rfl/rpc/msgpack.hpp>
#include <windows.h>

using namespace expedition;

Frame fixture() {
  Frame f;
  f.updated = f.active = true;
  f.area = 42;
  f.remaining = 3;
  f.level = 82;
  f.detonator = {100, 100};
  f.radius = 22;
  f.range = 85;
  f.league = "Fixture";
  f.targets = {{{150, 100}, "EliteMarker"}, {{210, 120}, "ChestCurrency"}};
  f.relics = {{{145, 100}, {"ExpeditionRelicUpsideLogbookQuantity"}},
              {{140, 165}, {"ExpeditionRelicDownsideCannotBeLeechedFrom"}}};
  f.stations = {{{290, 130}, "", -1, -1, 10, true}};
  f.pitch = 200;
  f.terrain.assign(200 * 320, std::byte{0xff});
  f.view = {{}, {180, 115}, true, 0, 0, 1.8f};
  return f;
}
int main(int argc, char **argv) {
  if (argc == 3 && std::string_view(argv[1]) == "--fixture") {
    auto data = encode(fixture());
    std::ofstream out(argv[2], std::ios::binary);
    out.write(data.data(), data.size());
    return !out.good();
  }
  bool demo = argc == 2 && std::string_view(argv[1]) == "--demo";
  HANDLE pipe = GetStdHandle(STD_OUTPUT_HANDLE);
  if (GetFileType(pipe) != FILE_TYPE_PIPE)
    return 2;
  Reader reader;
  Frame header;
  bool sentDemo = false;
  rfl::rpc::MsgPackRouter<> router;
  router.add<ReadFrame>(
      [&](const wire::ReadOptions &request) -> ReadFrame::OutcomeType {
        Frame f;
        if (request.refresh) {
          if (demo) {
            f = fixture();
            if (sentDemo) {
              f.terrain.clear();
              f.pitch = 0;
            }
            sentDemo = true;
          } else if (!reader.read(f))
            f = {};
          f.updated = true;
          header.pid = f.pid;
          header.area = f.area;
          header.active = f.active;
        } else
          f = header;
        if (demo)
          f.view = {{}, {180, 115}, true, 0, 0, 1.8f};
        else if (f.active)
          reader.view(f);
        return f;
      });
  if (!router.has_all<wire::ReaderApi>())
    return 3;
  rfl::rpc::effect::msgpack::StreamDecoder decoder;
  std::byte bytes[4096];
  DWORD n;
  while (ReadFile(GetStdHandle(STD_INPUT_HANDLE), bytes, sizeof bytes, &n,
                  nullptr) &&
         n) {
    bool sent = true;
    auto result = decoder.feed_and_dispatch(
        std::span<const std::byte>(bytes, n), router, [&](const auto &reply) {
          DWORD written{};
          if (!WriteFile(pipe, reply.data(), DWORD(reply.size()), &written,
                         nullptr) ||
              written != reply.size())
            sent = false;
        });
    if (!sent || !result)
      return 4;
  }
}
