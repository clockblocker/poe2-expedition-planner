#include "core.hpp"
#include "encounter.hpp"
#include <charconv>
#include <cstring>
#include <regex>
#include <unordered_set>
#include <windows.h>

#include <tlhelp32.h>

namespace expedition {
using Addr = uintptr_t;
struct Span {
  Addr first, last;
};
struct Node {
  Addr left, parent, right;
  uint8_t color, nil;
  uint8_t pad[6];
  uint32_t id, pad2;
  Addr entity;
};
static_assert(sizeof(Node) == 48);
static bool valid(Addr p) { return p >= 65536 && p < 0x800000000000; }
struct Reader::Impl {
  HANDLE process{};
  DWORD pid{};
  Addr slot{}, igs{}, area{}, player{}, render{}, root{};
  uint32_t seq{};
  Encounter encounter;
  std::map<Addr, int> maps;
  std::map<Addr, std::pair<uint32_t, std::string>> metadata;
  struct CachedDrop {
    bool currency{};
    Drop drop;
  };
  std::map<uint32_t, CachedDrop> dropped;
  bool has_chests{};
  bool sent_grid{};
  Addr awake_offset = 0x750;
  Clock::time_point retry{};
  ~Impl() {
    if (process)
      CloseHandle(process);
  }
  bool copy(Addr p, void *out, size_t n) const {
    SIZE_T got = 0;
    return valid(p) && ReadProcessMemory(process, (void *)p, out, n, &got) &&
           got == n;
  }
  template <class T> T get(Addr p, T fallback = {}) const {
    T v{};
    return copy(p, &v, sizeof v) ? v : fallback;
  }
  Addr ptr(Addr p) const {
    auto v = get<Addr>(p);
    return valid(v) ? v : 0;
  }
  std::string wide(Addr p, int n = 64) const {
    if (n < 1 || n > 1024)
      return {};
    const auto length = static_cast<size_t>(n);
    std::wstring s(length, 0);
    if (!copy(p, s.data(), length * sizeof(wchar_t)))
      return {};
    std::string out(length * 4, 0);
    const int written =
        WideCharToMultiByte(CP_UTF8, 0, s.data(), int(wcslen(s.c_str())),
                            out.data(), int(out.size()), nullptr, nullptr);
    out.resize(static_cast<size_t>(written));
    return out;
  }
  std::string text(Addr p) const {
    int n = get<int>(p + 16);
    return wide(n < 8 ? p : ptr(p), n);
  }
  std::string meta(Addr entity) const { return text(ptr(entity + 8) + 8); }
  std::vector<Addr> list(Addr p, size_t limit = 256) const {
    auto [a, b] = get<Span>(p);
    if (!valid(a) || b <= a || b - a > limit * 8 || (b - a) % 8)
      return {};
    std::vector<Addr> v((b - a) / 8);
    if (!copy(a, v.data(), b - a))
      return {};
    return v;
  }
  Addr component(Addr e, const char *name) const {
    auto comps = list(e + 16);
    auto [a, b] = get<Span>(ptr(ptr(e + 8) + 0x28) + 0x28);
    if (comps.empty() || !valid(a) || b <= a || b - a > 4096 || (b - a) % 16)
      return 0;
    for (; a < b; a += 16) {
      auto ix = get<unsigned>(a + 8, ~0u);
      char label[33]{};
      if (ix < comps.size() && copy(ptr(a), label, 32) &&
          strcmp(label, name) == 0 && valid(comps[ix]))
        return comps[ix];
    }
    return 0;
  }
  bool resolve(Addr candidate) {
    Addr gs = ptr(candidate);
    if (!gs)
      return false;
    for (int i = -1; i < 13; ++i) {
      auto state = i < 0 ? ptr(ptr(gs + 16))
                         : ptr(gs + 0x50 + 16 * static_cast<Addr>(i));
      Addr a = ptr(state + 0x290);
      if (!a)
        continue;
      for (auto pl : list(a + 0x5d0, 4))
        if (valid(pl) && meta(pl).starts_with("Metadata/Characters/")) {
          slot = candidate;
          igs = state;
          auto sequence = get<uint32_t>(a + 0x8e0);
          if (a != area || sequence != seq || pl != player) {
            area = a;
            seq = sequence;
            player = pl;
            render = 0;
            cachedPanel = 0;
            retry = {};
            awake_offset = 0x750;
            encounter = {};
            metadata.clear();
            dropped.clear();
            has_chests = false;
            sent_grid = false;
            maps.clear();
          }
          if (!render)
            render = component(pl, "Render");
          auto ui = ptr(igs + 0x308);
          if (ui != root) {
            maps.clear();
            cachedPanel = 0;
            root = ui;
          }
          return render != 0;
        }
    }
    return false;
  }
  bool attach() {
    auto snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    PROCESSENTRY32W pe{};
    pe.dwSize = sizeof pe;
    for (bool ok = Process32FirstW(snapshot, &pe); ok;
         ok = Process32NextW(snapshot, &pe)) {
      for (auto name :
           {L"PathOfExile.exe", L"PathOfExileSteam.exe", L"PathOfExile_x64.exe",
            L"PathOfExile_KG.exe", L"PathOfExileEGS.exe"}) {
        if (_wcsicmp(name, pe.szExeFile))
          continue;
        process = OpenProcess(
            PROCESS_VM_READ | PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE,
            FALSE, pe.th32ProcessID);
        if (process) {
          pid = pe.th32ProcessID;
          break;
        }
      }
      if (process)
        break;
    }
    CloseHandle(snapshot);
    return process;
  }
  bool locate() {
    auto snap = CreateToolhelp32Snapshot(TH32CS_SNAPMODULE, pid);
    MODULEENTRY32W m{};
    m.dwSize = sizeof m;
    bool ok = Module32FirstW(snap, &m);
    CloseHandle(snap);
    if (!ok)
      return false;
    auto base = Addr(m.modBaseAddr);
    std::vector<Addr> candidates;
    std::vector<unsigned char> data(65536 + 31);
    // GameStates reference from the original client layout. Validate every
    // candidate against the local player.
    for (size_t offset = 0; offset < m.modBaseSize; offset += 65536) {
      size_t n = std::min(data.size(), m.modBaseSize - offset);
      if (!copy(base + offset, data.data(), n))
        continue;
      for (size_t i = 0; i + 7 <= n && i < 65536; ++i) {
        auto x = data.data() + i;
        if (x[0] != 0x48 || x[1] != 0x39 || x[2] != 0x2d)
          continue;
        int disp;
        memcpy(&disp, x + 3, 4);
        Addr addr = base + offset + i + 7 + static_cast<Addr>(disp);
        if (addr < base || addr >= base + m.modBaseSize)
          continue;
        if (i + 31 <= n && x[7] == 15 && x[8] == 0x85 && x[13] == 0xb9 &&
            x[18] == 0xe8 && x[23] == 0x48 && resolve(addr))
          return true;
        candidates.push_back(addr);
      }
    }
    for (auto p : candidates)
      if (resolve(p))
        return true;
    return false;
  }
  // Validate the area layout against the local player before interpreting an
  // entity tree.
  bool containsPlayer(Addr offset) const {
    const auto id = get<uint32_t>(player + 0x88);
    const auto head = ptr(area + offset);
    auto size = get<unsigned>(area + offset + 8);
    if (!head || !size || size > 100000 || get<uint8_t>(head + 0x19) != 1)
      return false;
    auto p = ptr(head + 8);
    for (int i = 0; i < 64 && p && p != head; ++i) {
      auto node = get<Node>(p);
      if (node.nil)
        return false;
      if (node.id == id)
        return node.entity == player;
      p = id < node.id ? node.left : node.right;
    }
    return false;
  }
  bool terrainLayout(Addr t) const {
    auto w = get<Addr>(t + 0x18), h = get<Addr>(t + 0x20);
    auto [a, b] = get<Span>(t + 0xd0);
    return valid(a) && valid(b) && b > a &&
           matchesTerrain(w, h, get<int>(t + 0x130), b - a) &&
           ptr(t + 0xe0) >= b;
  }
  void read_grid(Frame &f) {
    if (sent_grid)
      return;
    auto t = area + 0x940;
    if (!terrainLayout(t)) {
      Addr candidate = 0;
      for (Addr offset = 0x700; offset <= 0x1400; offset += 8)
        if (terrainLayout(area + offset)) {
          if (candidate)
            return;
          candidate = area + offset;
        }
      if (!candidate)
        return;
      t = candidate;
    }
    auto [a, b] = get<Span>(t + 0xd0);
    int pitch = get<int>(t + 0x130);
    if (!valid(a) || b <= a || !validGridSize(b - a, pitch))
      return;
    f.terrain.resize(b - a);
    if (copy(a, f.terrain.data(), b - a)) {
      sent_grid = true;
      f.pitch = pitch;
    } else
      f.terrain.clear();
  }
  Addr child(Addr p, std::initializer_list<size_t> indices) const {
    for (size_t i : indices) {
      auto v = list(p + 16, 4096);
      if (i >= v.size() || !valid(v[i]))
        return 0;
      p = v[i];
    }
    return p;
  }
  bool visible(Addr p) const { return (get<unsigned>(p + 0x168) & 0x800) != 0; }
  Addr cachedPanel{};
  int fromPanel(Addr panel) const {
    if (!panel || ptr(panel + 8) != panel ||
        !lower(text(child(panel, {1, 0, 0}) + 0x358))
             .contains("place explosives"))
      return -1;
    auto c = child(panel, {1, 1, 0, 0, 0});
    if (!c)
      return -1;
    auto cur = c;
    for (int k = 0; k < 16 && cur; k++) {
      if (!visible(cur))
        return -1;
      auto parent = ptr(cur + 0xb8);
      if (parent == cur)
        break;
      cur = parent;
    }
    auto s = text(c + 0x358);
    int n = -1;
    auto [end, ec] = std::from_chars(s.data(), s.data() + s.size(), n);
    return ec == std::errc{} && end == s.data() + s.size() && n >= 0 && n <= 99
               ? n
               : -1;
  }
  int count() {
    if (auto n = fromPanel(cachedPanel); n >= 0)
      return n;
    for (auto hud : list(root + 16)) {
      if (!visible(hud))
        continue;
      auto panel = child(hud, {10, 17});
      if (auto n = fromPanel(panel); n >= 0) {
        cachedPanel = panel;
        return n;
      }
    }
    // Some HUD layouts move the panel within the same branch.
    for (auto i : {103u, 102u}) {
      auto hud = child(root, {i});
      if (!visible(hud))
        continue;
      int result = -1;
      walk(hud, 600, [&](Addr el) {
        if (result >= 0 ||
            !lower(text(el + 0x358)).contains("place explosives"))
          return;
        auto panel = ptr(ptr(ptr(el + 0xb8) + 0xb8) + 0xb8);
        if ((result = fromPanel(panel)) >= 0)
          cachedPanel = panel;
      });
      if (result >= 0)
        return result;
    }
    return -1;
  }
  template <class Fn> void walk(Addr start, size_t limit, Fn visit) const {
    std::vector<Addr> q{start};
    std::unordered_set<Addr> seen;
    for (size_t i = 0; i < q.size() && i < limit; ++i) {
      auto p = q[i];
      if (!valid(p) || !seen.insert(p).second)
        continue;
      visit(p);
      for (auto c : list(p + 16, 8192))
        if (q.size() < limit)
          q.push_back(c);
    }
  }
  void ui() {
    if (!root)
      return;
    std::erase_if(maps, [&](const auto &entry) {
      return get<float>(entry.first + 0x35c) != -20;
    });
    if (maps.empty())
      walk(root, 30000, [&](Addr el) {
        if (get<float>(el + 0x35c) == -20 && get<float>(el + 0x358) == 0 &&
            get<float>(el + 0x394) > .05f)
          maps[el] = 0;
      });
    std::unordered_set<std::string> seen;
    int rad = 0, rng = 0;
    static const std::regex expr(
        R"((\d{1,3})% increased .*?explosive (radius|placement range))");
    walk(child(root, {6}), 800, [&](Addr el) {
      auto s = lower(text(el + 0x358));
      std::smatch m;
      if (s.contains("explosive") && seen.insert(s).second &&
          std::regex_search(s, m, expr))
        (m[2] == "radius" ? rad : rng) += std::stoi(m[1]);
    });
    encounter.radius =
        Encounter::defaultRadius * float(100 + std::min(rad, 500)) / 100.f;
    encounter.range =
        Encounter::defaultRange * float(100 + std::min(rng, 500)) / 100.f;
  }
  std::vector<std::string> mods(Addr e) const {
    auto [a, b] = get<Span>(component(e, "ObjectMagicProperties") + 0x168);
    if (!valid(a) || b <= a || b - a > 3200 || (b - a) % 32)
      return {};
    std::vector<std::string> result;
    for (; a < b; a += 32) {
      auto id = wide(ptr(ptr(a + 8)), 64);
      if (id.empty())
        return {};
      result.push_back(id);
    }
    return result;
  }
  std::optional<Station> reward(Addr e, Point p) {
    for (auto node : list(component(e, "StateMachine") + 0x20)) {
      auto sub = ptr(node);
      if (!sub)
        continue;
      auto station = sub - 0xa0;
      if (ptr(station + 16) != e)
        continue;
      int holes = get<int>(station + 0x38);
      if (holes < 1 || holes > 16)
        continue;
      Addr ref{};
      if (!copy(station + 0x28, &ref, 8))
        continue;
      int pos = get<int>(station + 0x3c, -1), idx = -1;
      std::string name;
      if (ref) {
        name = wide(ptr(ref));
        {
          auto [a, b] = get<Span>(ptr(ptr(station + 0x30) + 0x28));
          auto stride = (b - a) / 34;
          if (valid(a) && ref >= a && ref < b && stride >= 48 &&
              stride <= 384 && (b - a) % 34 == 0 && (ref - a) % stride == 0)
            idx = int((ref - a) / stride);
        }
      }
      return Station{p, name, idx, pos, holes, !ref};
    }
    return {};
  }
  bool position(Addr e, Point &p) const {
    if (auto renderPtr = component(e, "Render");
        renderPtr && copy(renderPtr + 0x138, &p, sizeof p) &&
        p.x > 0 && p.x < 2000000 && p.y > 0 && p.y < 2000000 &&
        std::isfinite(p.z)) {
      p.x /= unit;
      p.y /= unit;
      return true;
    }
    if (auto posPtr = component(e, "Positioned")) {
      float world[2]{};
      if (copy(posPtr + 0x4b4, world, sizeof world) && world[0] > 0 &&
          world[0] < 2000000 && world[1] > 0 && world[1] < 2000000) {
        p = {world[0] / unit, world[1] / unit, 0};
        return true;
      }
      int32_t grid[2]{};
      if (copy(posPtr + 0x44c, grid, sizeof grid) && grid[0] > 0 &&
          grid[0] < 200000 && grid[1] > 0 && grid[1] < 200000) {
        p = {float(grid[0]), float(grid[1]), 0};
        return true;
      }
    }
    return false;
  }
  bool read_drop(Addr e, uint32_t id, Drop &out) {
    if (auto it = dropped.find(id); it != dropped.end()) {
      if (!it->second.currency)
        return false;
      out = it->second.drop;
      return true;
    }
    auto wi = component(e, "WorldItem");
    Addr inner = wi ? ptr(wi + 0x28) : 0;
    if (!inner)
      return false;
    auto innerMeta = meta(inner);
    if (!innerMeta.starts_with("Metadata/Items/Currency/") ||
        innerMeta == "Metadata/Items/Currency/GoldCoin") {
      dropped[id] = {false, {}};
      return false;
    }
    auto base = component(inner, "Base");
    auto name = base ? wide(ptr(ptr(base + 0x10) + 0x30), 64) : std::string{};
    if (name.empty())
      return false;
    Point p;
    if (!position(e, p))
      return false;
    int count = 1;
    if (auto stack = component(inner, "Stack"))
      count = std::clamp(get<int>(stack + 0x18, 1), 1, 100000);
    out = {id, p, std::move(name), count};
    dropped[id] = {true, out};
    return true;
  }
  void entity(Addr e, uint32_t id, Frame &f,
              std::vector<std::pair<Addr, uint32_t>> &worldItems) {
    auto &entry = metadata[e];
    if (entry.first != id || entry.second.empty())
      entry = {id, meta(e)};
    const auto &s = entry.second;
    if (s == "Metadata/MiscellaneousObjects/WorldItem") {
      worldItems.emplace_back(e, id);
      return;
    }
    if (!s.contains("Expedition"))
      return;
    Point p;
    if (!position(e, p))
      return;
    if ((s.contains("/LeaguesExpedition/") ||
         s.contains("/LeagueExpedition")) &&
        !s.ends_with("/GenericShatterable")) {
      if (auto ch = component(e, "Chest")) {
        has_chests = true;
        auto omp = component(e, "ObjectMagicProperties");
        int rarity = omp ? get<int>(omp + 0x144) : 0;
        bool opened = get<uint8_t>(ch + 0x168) != 0;
        auto slash = s.rfind('/');
        std::string kind = slash == std::string::npos ? s : s.substr(slash + 1);
        f.chests.push_back({id, p, std::move(kind), rarity, opened});
        return;
      }
    }
    auto complete = [&] {
      return get<int>(component(e, "MinimapIcon") + 16) != 0;
    };
    if (s.ends_with("/ExpeditionDetonator")) {
      encounter.found = true;
      encounter.detonator = p;
      encounter.done |= complete();
    } else if (s.ends_with("/ExpeditionExplosive"))
      f.placed.push_back(p);
    else if (s.ends_with("/ExpeditionRelic")) {
      auto m = mods(e);
      encounter.relics[id] = {p, std::move(m)};
    } else if (s.contains("Expedition2Encounter")) {
      if (complete()) {
        encounter.rewards.erase(id);
        return;
      }
      if (auto station = reward(e, p))
        encounter.rewards[id] = *station;
    } else if (!encounter.targets.contains(id)) {
      std::string k;
      if (s.ends_with("/ExpeditionMarker")) {
        auto mm = component(e, "MinimapIcon");
        auto icon = mm ? wide(ptr(ptr(mm + 0x20)), 64) : std::string{};
        k = icon == "RewardChestCurrencyRare"
                ? icon
                : meta(ptr(component(e, "Animated") + 0x288));
      } else if (s.contains("ExpeditionSubareaEntrance") ||
                 s.contains("ExpeditionChamber"))
        k = "cave";
      else if (s.contains("ExpeditionBossDispenser"))
        k = "boss";
      if (!k.empty())
        encounter.targets[id] = {p, k};
    }
  }
  bool update(Frame &f) {
    if (process && WaitForSingleObject(process, 0) != WAIT_TIMEOUT) {
      CloseHandle(process);
      process = nullptr;
      pid = 0;
      slot = area = 0;
    }
    if (!process && !attach())
      return false;
    if (!(slot ? resolve(slot) : locate()))
      return false;
    f.pid = pid;
    f.area = seq + 1;
    f.level = get<uint8_t>(area + 0xcc);
    f.league = text(ptr(area + 0x5c8) + 0x22e0);
    if (!containsPlayer(awake_offset)) {
      Addr candidate = 0;
      for (Addr offset = 0x400; offset <= 0x1200; offset += 8)
        if (containsPlayer(offset)) {
          if (candidate)
            return false;
          candidate = offset;
        }
      if (!candidate)
        return false;
      awake_offset = candidate;
    }
    auto head = ptr(area + awake_offset);
    auto size = get<uint32_t>(area + awake_offset + 8);
    if (!head || !size || size > 100000)
      return false;
    std::vector<Addr> stack{ptr(head + 8)};
    std::unordered_set<Addr> seen;
    std::vector<std::pair<Addr, uint32_t>> worldItems;
    bool playerSeen = false;
    while (!stack.empty() && seen.size() < 100000) {
      auto p = stack.back();
      stack.pop_back();
      if (!valid(p) || p == head || !seen.insert(p).second)
        continue;
      auto n = get<Node>(p);
      if (n.nil)
        continue;
      stack.push_back(n.left);
      stack.push_back(n.right);
      if (n.entity == player)
        playerSeen = true;
      if (valid(n.entity) && n.id < 0x40000000)
        entity(n.entity, n.id, f, worldItems);
    }
    if (!playerSeen || ptr(igs + 0x290) != area ||
        get<uint32_t>(area + 0x8e0) != seq)
      return false;
    if (has_chests || encounter.found) {
      for (auto [e, id] : worldItems) {
        Drop d;
        if (read_drop(e, id, d))
          f.drops.push_back(std::move(d));
      }
    }
    if (!encounter.active())
      return true;
    read_grid(f);
    if (Clock::now() > retry) {
      ui();
      retry = Clock::now() + std::chrono::seconds(2);
    }
    encounter.publish(f, count());
    return true;
  }
};
Reader::Reader() : impl(std::make_unique<Impl>()) {}
Reader::~Reader() = default;
bool Reader::read(Frame &f) {
  if (impl->update(f))
    return true;
  impl->sent_grid = false;
  return false;
}
void Reader::view(Frame &f) {
  auto &r = *impl;
  auto &v = f.view;
  v = {};
  if (!f.active || r.ptr(r.igs + 0x290) != r.area ||
      r.get<uint32_t>(r.area + 0x8e0) != r.seq) {
    f.active = false;
    return;
  }
  v.camera.resize(16);
  if (!r.copy(r.ptr(r.igs + 0x328) + 0x190, v.camera.data(), 64) ||
      !r.copy(r.render + 0x138, &v.player, sizeof(Point))) {
    v = {};
    f.active = false;
    return;
  }
  if (!normalizeView(v)) {
    v = {};
    f.active = false;
    return;
  }
  int visible = 0;
  bool toggled = false;
  for (auto &[p, state] : r.maps) {
    if (r.get<float>(p + 0x35c) != -20)
      continue;
    bool show = r.visible(p);
    state |= show ? 1 : 2;
    if (!show)
      continue;
    auto z = r.get<float>(p + 0x394);
    if (!(z > .05 && z < 8))
      continue;
    ++visible;
    if (toggled)
      continue;
    toggled = state == 3;
    v.zoom = z;
    v.shift_x = r.get<float>(p + 0x350);
    v.shift_y = r.get<float>(p + 0x354);
  }
  if (!std::isfinite(v.shift_x) || !std::isfinite(v.shift_y)) {
    v.shift_x = v.shift_y = 0;
    return;
  }
  v.map_open = toggled || visible >= 2;
}
} // namespace expedition
