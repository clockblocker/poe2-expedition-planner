#include <algorithm>
#include <cstdint>
#include <iostream>
#include <map>
#include <optional>
#include <rfl/Description.hpp>
#include <rfl/NoExtraFields.hpp>
#include <rfl/Pattern.hpp>
#include <rfl/Present.hpp>
#include <rfl/Size.hpp>
#include <rfl/Validator.hpp>
#include <rfl/comparisons.hpp>
#include <rfl/effect.hpp>
#include <rfl/json/load.hpp>
#include <set>
#include <string>
#include <vector>

using rfl::Description;
using std::string;
using std::uint32_t;
using std::vector;

using Positive = rfl::Validator<uint32_t, rfl::Minimum<1>>;
using Level = rfl::Validator<uint32_t, rfl::Minimum<1>, rfl::Maximum<100>>;
using Digest = rfl::Pattern<"[a-f0-9]{64}", "SHA-256">;
template <class T>
using NonEmpty = rfl::Validator<T, rfl::Size<rfl::Minimum<1>>>;

struct RuneName {
  using ReflectionType = string;
  string value;
  const string &reflection() const { return value; }
};
struct RecipeId {
  using ReflectionType = string;
  string value;
  const string &reflection() const { return value; }
};

struct Reward {
  Description<"Zero-based BaseItemTypes row in this game build.", uint32_t> idx;
  Description<
      "Item metadata path. Prefer this over the row number across patches.",
      NonEmpty<string>>
      id;
  Description<"English item name used to look up market prices.",
              NonEmpty<string>>
      name;
};
struct RuneWeight {
  Description<"Zero-based row of the highlighted rune in Expedition2Runes.",
              uint32_t>
      rune;
  Description<
      "One-based highlighted slot. A station's zero-based slot is pos - 1.",
      Positive>
      pos;
  Description<"Rune count of the shorter recipe.", Positive> size;
  Description<"Minimum area level for this partial recipe.", Level> minLevel;
  Description<"Maximum area level recorded by the game.", Level> maxLevel;
};
struct Recipe {
  Description<"Zero-based Expedition2Recipes row. May change between builds.",
              uint32_t>
      row;
  Description<"Game recipe identifier. Use RecipeId.enums for autocompletion.",
              RecipeId>
      id;
  Description<"Required rune slots. Both rune arrays have exactly this length.",
              Positive>
      size;
  Description<"Ordered zero-based references into the catalog's rune table.",
              NonEmpty<vector<uint32_t>>>
      runeIdx;
  Description<"English rune names in placement order, including duplicates.",
              NonEmpty<vector<RuneName>>>
      runes;
  Description<
      "Concrete reward, or null when the game supplies only a description.",
      rfl::Present<std::optional<Reward>>>
      reward;
  Description<"Number of items granted by this recipe.", Positive> rewardCount;
  Description<"Game text for random outcomes. May contain markup.", string>
      description;
  Description<"Zero-based ExpeditionCategory row.", uint32_t> category;
  Description<"Inclusive minimum area level.", Level> minLevel;
  Description<"Inclusive maximum area level.", Level> maxLevel;
};
struct Tables {
  Digest Expedition2Runes, Expedition2Recipes, Expedition2RunesWeights,
      BaseItemTypes;
};
struct Source {
  Description<"Catalog format version.",
              rfl::Validator<uint32_t, rfl::EqualTo<1>>>
      format;
  Description<"Steam build ID when available.",
              rfl::Present<std::optional<NonEmpty<string>>>>
      steamBuild;
  Description<"SHA-256 of each uncompressed English .datc64 table.", Tables>
      tables;
};
struct Catalog {
  Description<"Version and source table fingerprints for this extraction.",
              Source>
      source;
  Description<"Maps zero-based game row numbers to rune names.",
              NonEmpty<std::map<string, RuneName>>>
      runes;
  Description<"All recipes in game table order.", NonEmpty<vector<Recipe>>>
      recipes;
  Description<"Partial recipe rules. Multiple rows can share a rune and slot.",
              NonEmpty<vector<RuneWeight>>>
      runeWeights;
};

template <> struct rfl::Metadata<Recipe> {
  static constexpr std::string_view description =
      "Ordered rune sequence and reward for one runeshape monolith recipe.";
};
template <> struct rfl::Metadata<Catalog> {
  static constexpr std::string_view description =
      "English Expedition recipes from one PoE2 build.";
};

static string member_key(string id) {
  const auto pos = id.find("Slot");
  if (pos == id.find_first_not_of("0123456789") && pos != string::npos)
    id = "Slot" + id.substr(0, pos) + id.substr(pos + 4);
  std::erase_if(id, [](char c) { return c == '(' || c == ')'; });
  return id;
}

static rfl::Result<rfl::effect::StringEnums> members(const Catalog &catalog) {
  rfl::effect::StringEnums enums;
  auto &ids = enums["RecipeId"];
  std::map<string, size_t> counts;
  for (const auto &r : catalog.recipes->value()) {
    string sequence;
    std::set<string> seen;
    for (const auto &name : r.runes->value()) {
      if (!sequence.empty())
        sequence += " → ";
      sequence += name.value;
      if (seen.insert(name.value).second)
        ++counts[name.value];
    }
    const auto &reward = r.reward()();
    const auto &label = reward ? reward->name->value() : r.description();
    const auto &id = r.id().value;
    ids.push_back({member_key(id), id,
                   std::to_string(r.rewardCount->value()) + " × " + label +
                       " · " + sequence + " · area levels " +
                       std::to_string(r.minLevel->value()) + "–" +
                       std::to_string(r.maxLevel->value()) + " · row " +
                       std::to_string(r.row()) + "."});
  }
  auto &runes = enums["RuneName"];
  const auto &rows = catalog.runes->value();
  for (size_t i = 0; i < rows.size(); ++i) {
    const auto row = std::to_string(i);
    const auto it = rows.find(row);
    if (it == rows.end())
      return rfl::error("Missing rune row " + row);
    const auto &name = it->second.value;
    runes.push_back({name, name,
                     "Expedition2Runes row " + row + ". Appears in " +
                         std::to_string(counts[name]) + " recipes."});
  }
  return enums;
}

int main(int argc, char **argv) {
  if (argc != 3) {
    std::cerr << "Usage: cataloggen <catalog.json> <output.ts>\n";
    return 1;
  }
  const auto catalog = rfl::json::load<Catalog, rfl::NoExtraFields>(argv[1]);
  if (!catalog) {
    std::cerr << catalog.error().what() << '\n';
    return 1;
  }
  const auto enums = members(*catalog);
  if (!enums) {
    std::cerr << enums.error().what() << '\n';
    return 1;
  }
  const auto result =
      rfl::effect::generate_typescript<Catalog>(argv[2], *enums);
  if (!result) {
    std::cerr << result.error().what() << '\n';
    return 1;
  }
}
