#include "rpc.hpp"
#include <fstream>
#include <rfl/introspect.hpp>
#include <rfl/type_name.hpp>
using namespace wire;
template <class T> std::string schema() {
  if constexpr (std::same_as<T, std::string>)
    return "S.String";
  else if constexpr (std::same_as<T, std::vector<std::byte>>)
    return "S.Uint8Array";
  else if constexpr (std::same_as<T, bool>)
    return "S.Boolean";
  else if constexpr (std::integral<T>)
    return "S.Int";
  else if constexpr (std::floating_point<T>)
    return "S.Finite";
  else if constexpr (requires { typename T::value_type; })
    return "S.Array(" + schema<typename T::value_type>() + ")";
  else {
    auto name = std::string(rfl::type_name<T>());
    return name.substr(name.rfind(':') + 1);
  }
}
template <class T> void emit(std::ostream &out) {
  auto name = schema<T>();
  out << "export const " << name << " = S.Struct({\n";
  rfl::for_each_field<T>([&](auto field) {
    out << "  " << field.name << ": "
        << schema<typename decltype(field)::ValueType>() << ",\n";
  });
  out << "})\nexport type " << name << " = typeof " << name << ".Type\n";
}
int main(int argc, char **argv) {
  if (argc != 2)
    return 1;
  std::ofstream out(argv[1]);
  out << "// Generated from contract/types.hpp. Do not edit.\nimport { Schema "
         "as S } from 'effect'\n";
  emit<ReadOptions>(out);
  emit<Point>(out);
  emit<Target>(out);
  emit<Relic>(out);
  emit<Station>(out);
  emit<View>(out);
  emit<Frame>(out);
  using Call = wire::ReadFrame;
  out << "import { Rpc, RpcGroup } from 'effect/rpc'\nexport const ReaderApi = "
         "RpcGroup.make(Rpc.make('"
      << rfl::rpc::ProcedureTraits<Call>::name()
      << "', { payload: " << schema<Call::Payload>()
      << ", success: " << schema<Call::Success>() << " }))\n";
  return !out.good();
}