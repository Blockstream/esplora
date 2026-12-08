const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const render = require("snabbdom-to-html");
const { Subject } = require("../client/node_modules/rxjs/Subject");

process.env.MENU_ACTIVE = "Bitcoin";

const { Observable: O } = require("../client/src/rxjs");
const { buildApiDocs, buildLlmsFiles, checkLlmsLinks } = require("../scripts/build-api-docs");
const { buildDocsSearchIndex, docsPages, searchDocs } = require("../client/src/lib/api-docs-search");
const docsView = require("../client/src/views/docs").default;
const { renderStatus } = require("../client/src/run-server");
const makeRouteDriver = require("../client/src/driver/route");
const main = require("../client/src/app").default;
const t = require("../client/src/l10n").default.en;

const renderBrowserDocs = state => {
  const saved = process.browser;
  process.browser = true;
  try {
    return render(docsView(state));
  } finally {
    if (saved === undefined) delete process.browser; else process.browser = saved;
  }
};

const source = `# Reference

## Overview

### Getting started

#### Introduction {#introduction}

<!-- keywords: tiers pricing -->

Read the [authentication guide](#authentication).

#### Authentication {#authentication}

Use a token.

## REST API {#proto-rest}

### Transactions

#### GET /tx/:txid {#rest-tx}

**Get Transaction** · Free and Enterprise

Returns the transaction.

Fields: \`txid\`, \`fee\`

| Param | In | Type | Description |
|---|---|---|---|
| \`txid\` | path | hex (64) | Transaction id. |

> Liquid adds \`discount_vsize\`.

Example (cURL, Free):
\`\`\`bash
curl "https://blockstream.info/api/tx/abc123"
\`\`\`

Example (cURL, Enterprise):
\`\`\`bash
curl -H "Authorization: Bearer $ACCESS_TOKEN" "https://enterprise.blockstream.info/api/tx/abc123"
\`\`\`

Example response (200, application/json):
\`\`\`json
{"txid": "abc123"}
\`\`\`

Response (error) (400, text/plain):
\`\`\`
bad request
\`\`\`

## QuickSync (Waterfalls) {#proto-quicksync}

### Wallet scan

#### GET /api/waterfalls/v2/waterfalls {#wf-v2}

**Scan Wallet (v2)**

Returns wallet history.

## Libraries & References

### Libraries

#### Libraries {#libraries}

Code Example:
\`\`\`rust
fn main() {}
\`\`\`

Code Example:
\`\`\`python
print("hi")
\`\`\`
`;

const withSource = (markdown, translations, fn, llms = "") => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "api-docs-"));
  const i18n = path.join(dir, "i18n");
  fs.writeFileSync(path.join(dir, "api.md"), markdown);
  fs.writeFileSync(path.join(dir, "llms.txt"), llms);
  fs.mkdirSync(i18n);
  Object.entries(translations).forEach(([locale, entries]) =>
    fs.writeFileSync(path.join(i18n, `${locale}.json`), JSON.stringify(entries)));
  try {
    return fn(path.join(dir, "api.md"), i18n);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
};

test("separates locale-independent structure from prose messages", () => {
  const { structure, messages } = withSource(source, {}, buildApiDocs);
  const page = docsPages(structure).find(({ page }) => page.id == "rest-tx").page;

  assert.equal(page.method, "GET");
  assert.equal(page.path, "/tx/:txid");
  assert.deepEqual(page.blocks.map(block => block.type), ["prose", "fields", "params", "note", "examples", "response", "response"]);
  assert.equal(page.blocks[3].liquidOnly, true);
  assert.match(page.blocks[4].items[0].html, /<span class="hljs-string">/);
  assert.equal(page.blocks[4].items[0].code, undefined);
  assert.equal(messages.en[page.blocks[6].labelMsg], "Response (error)");
  assert.equal(page.blocks[6].status, 400);
  assert.equal(structure.groups.find(group => group.id == "proto-quicksync").enterpriseOnly, true);
  assert.deepEqual(page.blocks[4].items.map(item => item.tier), ["free", "enterprise"]);
  assert.equal(page.tryPath, "/tx/:txid");
  assert.deepEqual(page.tryParams, { Bitcoin: { txid: "abc123" } });
  assert.equal(JSON.stringify(structure).includes("Returns the transaction"), false);

  assert.equal(messages.en["rest-tx.title"], "Get Transaction");
  assert.equal(messages.en["rest-tx.param.txid"], "<p>Transaction id.</p>");
  assert.equal(structure.anchors["rest-tx"], "rest-api/transactions#rest-tx");
  assert.equal(structure.anchors["proto-rest"], "rest-api/transactions");
  assert.match(messages.en["introduction.p0"], /href="docs\/overview\/getting-started#authentication"/);
  assert.equal(messages.en["introduction.keywords"], "tiers pricing");
});

test("prefills Try Code per network and skips binary endpoints", () => {
  const markdown = source.replace('Example (cURL, Enterprise):', `Example (cURL, Free):
\`\`\`bash
curl "https://blockstream.info/liquid/api/tx/def456"
\`\`\`

Example (cURL, Enterprise):
\`\`\`bash
curl -H "Authorization: Bearer $ACCESS_TOKEN" "https://enterprise.blockstream.info/testnet/api/tx/fed789"
\`\`\`

Example (cURL, Enterprise):`).replace("## QuickSync", `#### GET /tx/:txid/raw {#rest-tx-raw}

Example response (200, application/octet-stream):
\`\`\`
00
\`\`\`

## QuickSync`);
  const { structure } = withSource(markdown, {}, buildApiDocs);
  const pages = docsPages(structure);
  const page = pages.find(({ page }) => page.id == "rest-tx").page;
  const raw = pages.find(({ page }) => page.id == "rest-tx-raw").page;

  assert.deepEqual(page.tryParams, {
    Bitcoin: { txid: "abc123" },
    Liquid: { txid: "def456" },
    "Bitcoin Testnet": { txid: "fed789" },
  });
  assert.equal(raw.tryPath, undefined);
});

test("offers Try Code only where the endpoint is served and explains the Enterprise tier", () => {
  const markdown = source.replace("## QuickSync", `#### GET /asset/:asset_id {#rest-asset}

**Get Asset** · Liquid only

Returns the asset.

#### GET /tx/:txid/merkleblock-proof {#rest-tx-merkleblock-proof}

**Get Merkleblock Proof** · not on Liquid

Returns the proof.

#### GET /address-prefix/:prefix {#rest-address-prefix}

**Get Address Prefix**

<!-- try-networks: Bitcoin Signet -->

Searches addresses.

## QuickSync`);
  const { structure, messages } = withSource(markdown, {}, buildApiDocs);
  const pages = docsPages(structure).map(({ page }) => page);
  const byId = id => pages.find(page => page.id == id);

  assert.equal(byId("rest-asset").tryChain, "elements");
  assert.equal(byId("rest-tx-merkleblock-proof").tryChain, "bitcoin");
  assert.equal(byId("rest-tx").tryChain, undefined);
  assert.deepEqual(byId("rest-address-prefix").tryNetworks, ["Bitcoin Signet"]);
  assert.equal(messages.en["rest-asset.badge"], "Liquid only");

  const view = (tier, env = {}) => {
    const saved = { MENU_ACTIVE: process.env.MENU_ACTIVE, IS_ELEMENTS: process.env.IS_ELEMENTS };
    Object.assign(process.env, env);
    try {
      return renderBrowserDocs({
        t, docs: structure, docsMessages: messages.en, docsTier: tier, docsFilter: "", docsHits: null, docsTry: {},
        docsSectionPath: "rest-api/transactions", page: { pathname: "/docs/rest-api/transactions", query: {} }
      });
    } finally {
      Object.entries(saved).forEach(([ key, value ]) => value == null ? delete process.env[key] : process.env[key] = value);
    }
  };
  const tryForms = html => [ ...html.matchAll(/data-docs-?try="([^"]+)"/gi) ].map(m => m[1]);

  assert.deepEqual(tryForms(view("free")), ["rest-tx", "rest-tx-merkleblock-proof"]);
  assert.deepEqual(tryForms(view("free", { MENU_ACTIVE: "Liquid", IS_ELEMENTS: "1" })), ["rest-tx", "rest-asset"]);
  assert.deepEqual(tryForms(view("free", { MENU_ACTIVE: "Bitcoin Signet" })), ["rest-tx", "rest-tx-merkleblock-proof", "rest-address-prefix"]);
  assert.match(view("free"), /Sends a live request to this network&#39;s API/);
  assert.match(view("enterprise"), /Sends an unauthenticated request to this network&#39;s Free API/);
  assert.doesNotMatch(view("free"), /docs-endpoint-badge"><p>/);
});

test("merges translations over English and falls back per message", () => {
  const { structure, messages } = withSource(source, {
    de: { "rest-tx.title": { message: "Transaktion abrufen", source: "stale" } }
  }, buildApiDocs);

  assert.deepEqual(structure.locales, ["en", "de"]);
  assert.equal(messages.de["rest-tx.title"], "Transaktion abrufen");
  assert.equal(messages.de["rest-tx.param.txid"], messages.en["rest-tx.param.txid"]);
});

test("ranks title and path matches ahead of keyword matches", () => {
  const { structure, messages } = withSource(source, {}, buildApiDocs);
  const index = buildDocsSearchIndex(structure, messages.en);

  assert.deepEqual(searchDocs(index, "transaction"), ["rest-tx"]);
  assert.deepEqual(searchDocs(index, "pricing"), ["introduction"]);
  assert.deepEqual(searchDocs(index, "tx txid"), ["rest-tx"]);
  assert.deepEqual(searchDocs(index, "wallet"), ["wf-v2"]);
  assert.deepEqual(searchDocs(index, "nothing-matches"), []);
  assert.equal(searchDocs(index, "  "), null);
});

test("renders the selected tier, the current section only, and filters the sidebar", () => {
  const { structure, messages } = withSource(source, {}, buildApiDocs);
  const html = renderBrowserDocs({
    t, docs: structure, docsMessages: messages.en, docsTier: "enterprise", docsFilter: "pricing",
    docsHits: ["introduction"], docsActiveHit: "introduction", docsActiveId: "rest-tx", docsTry: {}, docsSectionPath: "rest-api/transactions",
    page: { pathname: "/docs", query: {} }
  });

  assert.match(html, /enterprise\.blockstream\.info\/api\/tx\/abc123/);
  assert.doesNotMatch(html, /discount_vsize/);
  assert.match(html, /data-clipboardCopy="curl -H &quot;Authorization: Bearer \$ACCESS_TOKEN&quot; &quot;https:\/\/enterprise\.blockstream\.info\/api\/tx\/abc123&quot;"/);
  assert.match(html, /<h4 class="code-block-title">Response \(error\)<\/h4>/);
  assert.doesNotMatch(html, /curl &quot;https:\/\/blockstream\.info/);
  assert.match(html, /class="docs-nav-link highlighted"[^>]*>Introduction</);
  assert.doesNotMatch(html, /docs-nav-link[^>]*>Get Transaction</);
  assert.match(html, /<h1 class="docs-section-title font-h3">Transactions<\/h1>/);
  assert.doesNotMatch(html, /Use a token/);
  assert.match(html, /class="docs-pager-prev" href="docs\/overview\/getting-started"/);
});

test("prerenders every example with its language and tier, followed by each response once", () => {
  const { structure, messages } = withSource(source, {}, buildApiDocs);
  const view = sectionPath => render(docsView({
    t, docs: structure, docsMessages: messages.en, docsSectionPath: sectionPath,
    page: { pathname: "/docs/" + sectionPath, query: {} }
  }));
  const html = view("rest-api/transactions");
  assert.match(html, /class="docs-sidebar docs-sidebar-static"><nav class="docs-nav">/);
  assert.doesNotMatch(html, /class="(?:docs-try|docs-filter|docs-tier-toggle|docs-nav-toggle|code-tabs-list)"|data-clipboardCopy=/);
  assert.match(html, /Bitcoin · Free/);
  assert.match(html, /Bitcoin · Enterprise/);
  assert.equal((html.match(/class="code-block-title">cURL</g) || []).length, 2);
  assert.equal((html.match(/class="code-block-title">Response</g) || []).length, 1);

  const libraries = view("libraries-references/libraries");
  assert.match(libraries, /class="code-block-title">Rust</);
  assert.match(libraries, /class="code-block-title">Python</);
});

test("compiles the checked-in API docs", () => {
  const { structure, messages } = buildApiDocs(path.join(__dirname, "../docs/api.md"), path.join(__dirname, "../docs/i18n"));
  const pages = docsPages(structure).map(({ page }) => page);

  assert.equal(pages.length, 85);
  assert.equal(structure.groups.flatMap(group => group.sections).length, 20);
  pages.forEach(page => assert.ok(page.titleMsg ? messages.en[page.titleMsg] : page.rpc, page.id));
});

test("lists enterprise-only sections on the Free tier but replaces their content with a notice", () => {
  const { structure, messages } = withSource(source, {}, buildApiDocs);
  const state = {
    t, docs: structure, docsMessages: messages.en, docsFilter: "", docsHits: null, docsTry: {},
    docsSectionPath: "quicksync-waterfalls/wallet-scan", page: { pathname: "/docs/quicksync-waterfalls/wallet-scan", query: {} }
  };
  const noscript = render(docsView({ ...state, docsTier: "free" }));
  const free = renderBrowserDocs({ ...state, docsTier: "free" });
  const enterprise = renderBrowserDocs({ ...state, docsTier: "enterprise" });

  assert.match(free, /available on the Enterprise tier/);
  assert.match(free, /docs-nav-group-title[^>]*>QuickSync \(Waterfalls\)<span class="docs-nav-group-badge">Enterprise only<\/span>/);
  assert.doesNotMatch(free, /docs-nav-group-title[^>]*>REST API<span/);
  assert.doesNotMatch(free, /Returns wallet history/);
  assert.match(enterprise, /Returns wallet history/);
  assert.match(enterprise, /docs-nav-group-title[^>]*>QuickSync/);
  // The pre-rendered noscript page can't switch tiers, so it shows Enterprise-only sections
  assert.match(noscript, /Returns wallet history/);
  assert.match(noscript, /docs-nav-group-title[^>]*>QuickSync/);
});

test("renders tile lists and tabbed tables from layout comments", () => {
  const markdown = source.replace("Use a token.", `<!-- tiles -->

- \`REST\` **[REST](#proto-rest)**: Serves JSON.
- \`RPC\` **Electrum**: Speaks JSON-RPC.

<!-- tabs -->

##### REST

| Network | URL |
|---|---|
| Bitcoin | \`https://blockstream.info/api\` |

##### Electrum

| Network | Host |
|---|---|
| Bitcoin | \`bitcoin-mainnet.blockstream.info:50002\` |

Use a token.`);
  const { structure, messages } = withSource(markdown, {}, buildApiDocs);
  const page = docsPages(structure).find(({ page }) => page.id == "authentication").page;
  const [tiles, tabs] = page.blocks;

  assert.deepEqual(page.blocks.map(block => block.type), ["tiles", "tabs", "prose"]);
  assert.match(messages.en[tiles.items[0].titleMsg], /<a href="docs\/rest-api\/transactions">REST<\/a>/);
  assert.equal(messages.en[tiles.items[1].msg], "<p>Speaks JSON-RPC.</p>");
  assert.deepEqual(tiles.items.map(item => [item.badge, item.method]), [["REST", "GET"], ["RPC", "RPC"]]);
  assert.deepEqual(tabs.items.map(item => messages.en[item.labelMsg]), ["REST", "Electrum"]);
  assert.match(messages.en[tabs.items[1].msg], /<table>[\s\S]*bitcoin-mainnet/);

  const html = render(docsView({
    t, docs: structure, docsMessages: messages.en, docsFilter: "", docsHits: null, docsTry: {}, docsTier: "free",
    docsSectionPath: "overview/getting-started", page: { pathname: "/docs/overview/getting-started", query: {} }
  }));
  assert.match(html, /class="docs-tile docs-tile-get"><span class="method-badge method-badge-get">REST<\/span>/);
  assert.match(html, /class="docs-tile docs-tile-rpc"><span class="method-badge method-badge-rpc">RPC<\/span>/);
  assert.equal((html.match(/type="radio"/g) || []).length, 2);
  assert.equal((html.match(/checked="true"/g) || []).length, 1);
});

test("wraps endpoints in cards and expands only the current nav section", () => {
  const { structure, messages } = withSource(source, {}, buildApiDocs);
  const html = render(docsView({
    t, docs: structure, docsMessages: messages.en, docsFilter: "", docsHits: null, docsTry: {}, docsTier: "free",
    docsSectionPath: "rest-api/transactions", page: { pathname: "/docs/rest-api/transactions", query: {} }
  }));

  assert.match(html, /id="rest-tx" class="docs-page docs-endpoint"/);
  assert.match(html, /<details class="docs-nav-section" open="true"><summary class="active">Transactions/);
  assert.match(html, /<details class="docs-nav-section"><summary>Getting started/);
  assert.doesNotMatch(html, /open="false"/);
});

test("groups consecutive library examples in different languages into tabs", () => {
  const { structure } = withSource(source, {}, buildApiDocs);
  const page = docsPages(structure).find(({ page }) => page.id == "libraries").page;

  assert.deepEqual(page.blocks.map(block => block.type), ["examples"]);
  assert.equal(page.blocks[0].untiered, true);
  assert.deepEqual(page.blocks[0].items.map(item => item.lang), ["Rust", "Python"]);
  assert.ok(page.blocks[0].items.every(item => item.html));
});

test("publishes the docs Markdown for LLMs without build annotations", () => {
  const llms = "- [Transactions](https://blockstream.info/docs/rest-api/transactions#rest-tx)";
  const { full, llms: published } = withSource(source, {}, (sourcePath, i18n) =>
    buildLlmsFiles(sourcePath, buildApiDocs(sourcePath, i18n).structure), llms);

  assert.equal(published, llms);
  assert.doesNotMatch(full, /\{#|<!-- keywords/);
  assert.match(full, /\[authentication guide\]\(overview\/getting-started#authentication\)/);
  assert.match(full, /^#### GET \/tx\/:txid$/m);
});

test("rejects llms.txt links that don't resolve to a docs page", () => {
  const build = llms => () => withSource(source, {}, (sourcePath, i18n) =>
    buildLlmsFiles(sourcePath, buildApiDocs(sourcePath, i18n).structure), llms);

  assert.throws(build("[x](https://blockstream.info/docs/rest-api/nope)"), /broken docs link/);
  assert.throws(build("[x](https://blockstream.info/docs/rest-api/transactions#introduction)"), /broken docs link/);
  assert.doesNotThrow(build("[x](https://blockstream.info/docs/llms-full.txt)"));
});

test("checked-in llms.txt links resolve", () => {
  const sourcePath = path.join(__dirname, "../docs/api.md");
  const { structure } = buildApiDocs(sourcePath);
  assert.doesNotThrow(() => buildLlmsFiles(sourcePath, structure));
  assert.doesNotThrow(() => checkLlmsLinks(fs.readFileSync(path.join(__dirname, "../www/llms.txt"), "utf8"), structure));
});

test("closes the compact sidebar drawer when docsNavOpen is false even with active filter hits", () => {
  const { structure, messages } = withSource(source, {}, buildApiDocs);
  const closed = renderBrowserDocs({
    t, docs: structure, docsMessages: messages.en, docsTier: "free", docsFilter: "tx",
    docsHits: ["rest-tx"], docsActiveHit: "rest-tx", docsNavOpen: false, docsTry: {},
    docsSectionPath: "rest-api/transactions", page: { pathname: "/docs/rest-api/transactions", query: {} }
  });
  const open = renderBrowserDocs({
    t, docs: structure, docsMessages: messages.en, docsTier: "free", docsFilter: "tx",
    docsHits: ["rest-tx"], docsActiveHit: "rest-tx", docsNavOpen: true, docsTry: {},
    docsSectionPath: "rest-api/transactions", page: { pathname: "/docs/rest-api/transactions", query: {} }
  });

  assert.doesNotMatch(closed, /class="docs-sidebar nav-open"/);
  assert.match(open, /class="docs-sidebar nav-open"/);
  assert.match(closed, /<label class="docs-try-field" for="rest-tx-try-txid">txid<\/label>/);
  assert.match(closed, /id="rest-tx-try-txid"/);
});

test("strips query strings from cURL example path params and preserves unknown markdown fragments in llms-full", () => {
  const markdown = source
    .replace('curl "https://blockstream.info/api/tx/abc123"', 'curl "https://blockstream.info/api/tx/abc123?verbose=1"')
    .replace("Use a token.", "Use a token.\n\n```md\n[example](#not-a-docs-anchor)\n```");
  const { structure } = withSource(markdown, {}, buildApiDocs);
  const page = docsPages(structure).find(({ page }) => page.id == "rest-tx").page;
  const { full } = withSource(markdown, {}, (sourcePath, i18n) =>
    buildLlmsFiles(sourcePath, buildApiDocs(sourcePath, i18n).structure));

  assert.deepEqual(page.tryParams, { Bitcoin: { txid: "abc123" } });
  assert.match(full, /\[example\]\(#not-a-docs-anchor\)/);
  assert.doesNotMatch(full, /\]\(undefined\)/);
});

const withBrowserDocsApp = (fn) => {
  const saved = {
    browser: process.browser,
    document: global.document,
    window: global.window,
  };
  const noop = () => {};
  const listeners = [];
  process.browser = true;
  global.document = {
    baseURI: "https://blockstream.info/",
    body: { setAttribute: noop },
    addEventListener: noop,
    removeEventListener: noop,
    hasFocus: () => true,
    getElementById: () => null,
    querySelector: (sel) => sel.includes("stylesheet")
      ? { getAttribute: () => "style.css", href: "style.css" }
      : null,
    querySelectorAll: () => [],
  };
  const scrollBys = [];
  const frames = new Map();
  let nextFrameId = 1;
  global.window = {
    location: { origin: "https://blockstream.info" },
    scrollTo: noop,
    scrollBy: (x, y) => scrollBys.push([x, y]),
    requestAnimationFrame: (cb) => {
      const id = nextFrameId++;
      frames.set(id, cb);
      return id;
    },
    cancelAnimationFrame: (id) => frames.delete(id),
    addEventListener: (ev, cb) => listeners.push([ev, cb]),
    removeEventListener: noop,
  };
  const flushFrames = () => {
    const pending = [ ...frames.values() ];
    frames.clear();
    pending.forEach(cb => cb());
  };

  const page$ = new Subject();
  const langInput$ = new Subject();
  const trySubmit$ = new Subject();
  const codeTabClick$ = new Subject();
  const responses = {
    "api-docs": new Subject(),
    "api-docs-messages": new Subject(),
    "docs-try": new Subject(),
  };
  const requests = [];
  const navigations = [];
  let state = null;

  const sinks = main({
    DOM: {
      select: (sel) => ({
        elements: () => O.empty(),
        events: (ev) => sel == "select[name=lang]" && ev == "input" ? langInput$
          : sel == "form[data-docs-try]" && ev == "submit" ? trySubmit$
          : sel == "[data-code-tab]" && ev == "click" ? codeTabClick$
          : O.empty(),
      }),
    },
    HTTP: {
      select: (cat) => cat ? (responses[cat] || O.empty()) : O.merge(...Object.values(responses)),
    },
    route: makeRouteDriver(() => page$)(O.empty()),
    storage: { local: { getItem: () => O.of(null) } },
    scanner: O.empty(),
    search: O.empty(),
    autocomplete: O.empty(),
    blinding: O.empty(),
  }, { pollingEnabled: false });

  const subs = [
    sinks.state.subscribe(s => { state = s; }),
    sinks.HTTP.subscribe(req => requests.push(req)),
    sinks.route.subscribe(nav => navigations.push(nav)),
  ];

  const emitResponse = (cat, req, res) => {
    const r$ = O.of({ request: req, ...res });
    r$.request = req;
    responses[cat].next(r$);
  };
  const emitError = (cat, req, err) => {
    const r$ = new O(observer => observer.error(err));
    r$.request = req;
    responses[cat].next(r$);
  };
  const visit = (pathname, hash = "") => page$.next({ pathname, hash, search: "", key: `${pathname}${hash}-${Math.random()}` });

  const cleanup = () => {
    subs.forEach(s => s.unsubscribe());
    if (saved.browser === undefined) delete process.browser; else process.browser = saved.browser;
    if (saved.document === undefined) delete global.document; else global.document = saved.document;
    if (saved.window === undefined) delete global.window; else global.window = saved.window;
  };
  try {
    const result = fn({
      visit,
      setLang: (value) => langInput$.next({ target: { value } }),
      submitTry: (pageId, tryPath, values = {}) => trySubmit$.next({
        ownerTarget: {
          dataset: { docsTry: pageId, docsTryPath: tryPath },
          elements: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { value: v }])),
        },
      }),
      clickCodeTab: (tab) => codeTabClick$.next({ ownerTarget: tab }),
      flushFrames,
      sinks,
      emitResponse,
      emitError,
      requests,
      navigations,
      scrollBys,
      getState: () => state,
    });
    if (result && typeof result.then == "function") return result.finally(cleanup);
    cleanup();
    return result;
  } catch (err) {
    cleanup();
    throw err;
  }
};

test("caches docs locales across language switches, defers off-page changes, and retries after failures", () => {
  const { structure, messages } = withSource(source, {
    de: { "rest-tx.title": { message: "Transaktion abrufen", source: "stale" } }
  }, buildApiDocs);

  withBrowserDocsApp(({ visit, setLang, emitResponse, emitError, requests, getState }) => {
    const docsReqs = () => requests.filter(r => r.category == "api-docs");
    const msgReqs = () => requests.filter(r => r.category == "api-docs-messages");

    // Re-entering /docs while api-docs.json is in flight does not send a second request
    visit("/docs");
    visit("/docs/rest-api/transactions");
    assert.equal(docsReqs().length, 1);

    // Leaving /docs before api-docs.json settles defers the catalog fetch until returning
    visit("/explorer-api");
    emitResponse("api-docs", docsReqs()[0], { body: structure });
    assert.equal(msgReqs().length, 0);

    // Returning to /docs fetches English once
    visit("/docs");
    assert.equal(msgReqs().length, 1);
    assert.equal(msgReqs()[0].locale, "en");
    emitResponse("api-docs-messages", msgReqs()[0], { body: messages.en });
    assert.equal(getState().docsMessages["rest-tx.title"], "Get Transaction");

    // Switching language off /docs does not fetch until returning to /docs
    visit("/explorer-api");
    setLang("de");
    assert.equal(msgReqs().length, 1);

    visit("/docs");
    assert.equal(msgReqs().length, 2);
    assert.equal(msgReqs()[1].locale, "de");

    // Failed locale fetch clears error and retries on next switch/re-entry without auto-retrying
    emitError("api-docs-messages", msgReqs()[1], new Error("network down"));
    assert.ok(getState().docsError);
    assert.equal(msgReqs().length, 2);

    // Switching back to cached English restores English immediately with zero requests
    setLang("en");
    assert.equal(msgReqs().length, 2);
    assert.equal(getState().docsMessages["rest-tx.title"], "Get Transaction");
    assert.equal(getState().docsError, null);

    // Switching to German retries once and renders German
    setLang("de");
    assert.equal(msgReqs().length, 3);
    assert.equal(msgReqs()[2].locale, "de");
    emitResponse("api-docs-messages", msgReqs()[2], { body: messages.de });
    assert.equal(getState().docsMessages["rest-tx.title"], "Transaktion abrufen");

    // Switching back to English again uses the cached catalog with zero extra requests
    setLang("en");
    assert.equal(msgReqs().length, 3);
    assert.equal(getState().docsMessages["rest-tx.title"], "Get Transaction");
  });
});

test("retries failed api-docs.json on next visit and cancels legacy anchor redirects after leaving /docs", () => {
  const { structure } = withSource(source, {}, buildApiDocs);

  withBrowserDocsApp(({ visit, emitResponse, emitError, requests, navigations }) => {
    const docsReqs = () => requests.filter(r => r.category == "api-docs");

    visit("/docs", "#rest-tx");
    assert.equal(docsReqs().length, 1);

    // Navigate away before api-docs.json arrives; failure does not auto-retry
    visit("/explorer-api");
    emitError("api-docs", docsReqs()[0], new Error("temporary failure"));
    assert.equal(docsReqs().length, 1);
    assert.equal(navigations.length, 0);

    // Re-entering /docs#rest-tx retries api-docs.json, then redirects once loaded
    visit("/docs", "#rest-tx");
    assert.equal(docsReqs().length, 2);
    emitResponse("api-docs", docsReqs()[1], { body: structure });
    assert.deepEqual(navigations, [{ type: "replace", pathname: "/docs/rest-api/transactions", hash: "#rest-tx" }]);
  });
});

test("cancels legacy anchor redirect when navigating away before api-docs.json loads", () => {
  const { structure } = withSource(source, {}, buildApiDocs);

  withBrowserDocsApp(({ visit, emitResponse, requests, navigations }) => {
    const docsReqs = () => requests.filter(r => r.category == "api-docs");

    visit("/docs", "#rest-tx");
    visit("/explorer-api");
    emitResponse("api-docs", docsReqs()[0], { body: structure });
    assert.deepEqual(navigations, []);
  });
});

test("formats plain-text and JSON Try Code responses accurately", () => {
  withBrowserDocsApp(({ visit, submitTry, emitResponse, emitError, requests, getState }) => {
    visit("/docs/rest-api/transactions");

    submitTry("rest-tip-height", "/blocks/tip/height");
    const req1 = requests.find(r => r.category == "docs-try");
    // Simulate Node superagent setting body: {} for text/plain
    emitResponse("docs-try", req1, { status: 200, type: "text/plain", body: {}, text: "888123" });
    assert.equal(getState().docsTry["rest-tip-height"].body, "888123");

    submitTry("rest-tx", "/tx/:txid", { txid: "deadbeef" });
    const req2 = requests.filter(r => r.category == "docs-try")[1];
    emitError("docs-try", req2, { status: 404, response: { type: "text/plain", body: {}, text: "Transaction not found" } });
    assert.equal(getState().docsTry["rest-tx"].status, 404);
    assert.equal(getState().docsTry["rest-tx"].body, "Transaction not found");

    submitTry("rest-empty", "/fee-estimates");
    const req3 = requests.filter(r => r.category == "docs-try")[2];
    emitResponse("docs-try", req3, { status: 200, type: "application/json", body: {}, text: "{}" });
    assert.equal(getState().docsTry["rest-empty"].body, "{}");
  });
});

test("parses and renders mutually exclusive (one required) parameters", () => {
  const markdown = source.replace(
    "Returns wallet history.",
    `Returns wallet history.

| Param | In | Type | Description |
|---|---|---|---|
| \`descriptor\` (one required) | query | string | Output descriptor. |
| \`addresses\` (one required) | query | string | Comma-separated addresses. |
| \`page\` (optional) | query | integer | Page number. |`
  );
  const { structure, messages } = withSource(markdown, {}, buildApiDocs);
  const page = docsPages(structure).find(({ page }) => page.id == "wf-v2").page;
  const params = page.blocks.find(b => b.type == "params").rows;

  assert.equal(params[0].oneRequired, true);
  assert.equal(params[0].optional, false);
  assert.equal(params[1].oneRequired, true);
  assert.equal(params[2].oneRequired, undefined);
  assert.equal(params[2].optional, true);

  const html = renderBrowserDocs({
    t, docs: structure, docsMessages: messages.en, docsTier: "enterprise", docsFilter: "", docsHits: null, docsTry: {},
    docsSectionPath: "quicksync-waterfalls/wallet-scan", page: { pathname: "/docs/quicksync-waterfalls/wallet-scan", query: {} }
  });
  assert.equal((html.match(/class="params-table-required">One required</g) || []).length, 2);
  assert.match(html, /class="params-table-optional">Optional</);
});

test("returns HTTP 404 from prerender status when a docs section does not exist", () => {
  const { structure } = withSource(source, {}, buildApiDocs);
  assert.equal(renderStatus({ view: "docs", docs: structure, docsSectionPath: null }), 200);
  assert.equal(renderStatus({ view: "docs", docs: structure, docsSectionPath: "rest-api/transactions" }), 200);
  assert.equal(renderStatus({ view: "docs", docs: structure, docsSectionPath: "rest-api/nonexistent" }), 404);
  assert.equal(renderStatus({ view: "notFound" }), 404);
  assert.equal(renderStatus({ view: "error", error: { status: 502 } }), 502);
});

test("keeps the clicked code tab stationary when changing language shifts layout above it", async () => {
  await withBrowserDocsApp(async ({ visit, clickCodeTab, flushFrames, sinks, scrollBys, getState }) => {
    visit("/docs/rest-api/transactions");

    // Simulate @cycle/run's microtask DOM patch: the layout shift happens after click-time microtasks
    let top = 420;
    const domSub = sinks.DOM.subscribe(() => {
      if (getState().docsCodeLang == "Python") Promise.resolve().then(() => { top = 280; });
    });
    try {
      const tab = {
        isConnected: true,
        dataset: { codeTab: "Python" },
        getBoundingClientRect: () => ({ top }),
      };
      clickCodeTab(tab);
      assert.equal(getState().docsCodeLang, "Python");
      await Promise.resolve();
      assert.equal(top, 280);
      assert.deepEqual(scrollBys, []);

      flushFrames();
      assert.deepEqual(scrollBys, [[0, -140]]);

      // Sub-pixel / zero shift does not call scrollBy
      const tab2 = {
        isConnected: true,
        dataset: { codeTab: "JavaScript" },
        getBoundingClientRect: () => ({ top: 420 }),
      };
      clickCodeTab(tab2);
      await Promise.resolve();
      flushFrames();
      assert.deepEqual(scrollBys, [[0, -140]]);

      // Disconnected tab is ignored safely
      const tab3 = {
        isConnected: false,
        dataset: { codeTab: "cURL" },
        getBoundingClientRect: () => ({ top: 100 }),
      };
      clickCodeTab(tab3);
      await Promise.resolve();
      flushFrames();
      assert.deepEqual(scrollBys, [[0, -140]]);
    } finally {
      domSub.unsubscribe();
    }
  });
});
