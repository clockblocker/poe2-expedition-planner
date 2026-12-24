#include "types.hpp"
#include <rfl/msgpack/native.hpp>
namespace expedition {
std::vector<char> encode(const wire::Frame &frame) {
  auto buf = rfl::msgpack::native::write(frame);
  auto start = reinterpret_cast<const char *>(buf.data());
  return {start, start + buf.size()};
}
} // namespace expedition