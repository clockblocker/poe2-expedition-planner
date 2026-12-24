// The public reference has HTML tables but no machine-readable field types.
export const source = "https://poe.ninja/docs/api";
export const agent =
  "POE2-Expedition-Planner/1.0 (+https://github.com/clockblocker/poe2-expedition-planner)";

interface Section {
  routes: string[];
  tables: Map<string, string[]>;
}

export async function extractReference(html: string) {
  const sections: Section[] = [];
  let section: Section;
  let heading = "";
  const parser = new HTMLRewriter().on("section", {
    element() {
      section = { routes: [], tables: new Map() };
      sections.push(section);
    },
  });
  // Text chunks can split at arbitrary positions, including within a field name.
  function collect(selector: string, receive: (value: string) => void) {
    let text = "";
    parser.on(selector, {
      element(element) {
        text = "";
        element.onEndTag(() => receive(text.replace(/\s+/g, " ").trim()));
      },
      text(chunk) {
        text += chunk.text;
      },
    });
  }
  collect("section code", (value) => {
    if (value.startsWith("GET /poe2/")) section.routes.push(value);
  });
  for (const tag of ["h3", "h4"])
    collect("section " + tag, (value) => {
      heading = value;
    });
  collect("section tbody td:first-child code", (value) => {
    const rows = section.tables.get(heading) ?? [];
    rows.push(value);
    section.tables.set(heading, rows);
  });
  await parser.transform(new Response(html)).text();

  function endpoint(suffix: string, query: string) {
    const paths = sections
      .flatMap((s) => s.routes.map((route) => ({ route, section: s })))
      .filter(({ route }) => route.split("?")[0].endsWith("/" + suffix));
    const match = paths[0];
    if (paths.length !== 1 || !match)
      throw Error("Expected one PoE2 endpoint for " + suffix);
    const [path, params = ""] = match.route
      .slice(4)
      .replaceAll("&amp;", "&")
      .split("?");
    if (!/^\/poe2\/api\/economy\/[a-z/]+$/.test(path) || params !== query)
      throw Error("Review changed route " + match.route);
    function rows(title: string) {
      const fields = match.section.tables.get(title);
      if (
        !fields?.length ||
        new Set(fields).size !== fields.length ||
        fields.some((name) => !/^[a-zA-Z][a-zA-Z0-9]*$/.test(name))
      )
        throw Error(
          "Review missing or invalid table " + title + " for " + path,
        );
      return fields;
    }
    return { path, rows };
  }
  const query = "league={league}&type={type}";
  const leagues = endpoint("leagues", "");
  const exchange = endpoint("exchange/current/overview", query);
  const stash = endpoint("stash/current/item/overview", query);
  return {
    source,
    leagues: {
      path: leagues.path,
      fields: leagues.rows("Response [] EconomyLeagueDto"),
    },
    exchange: {
      path: exchange.path,
      categories: exchange.rows("PoE 2"),
      core: exchange.rows("Response core CurrencyExchangeEconomyCoreDto"),
      lines: exchange.rows("Response lines[] CurrencyExchangeOverviewLineDto"),
    },
    stash: {
      path: stash.path,
      categories: stash.rows("PoE 2"),
      lines: stash.rows("Response PoE 2 lines[] Poe2ItemOverviewLineDto"),
    },
  };
}

export async function downloadReference() {
  const response = await fetch(source, {
    headers: { "User-Agent": agent },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok)
    throw Error("poe.ninja reference returned HTTP " + response.status);
  return extractReference(await response.text());
}
