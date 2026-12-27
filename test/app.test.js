const test = require("node:test");
const assert = require("node:assert/strict");
const render = require("snabbdom-to-html");
const { Subject } = require("../client/node_modules/rxjs/Subject");
const {
  TestScheduler,
} = require("../client/node_modules/rxjs/testing");

process.env.IS_ELEMENTS = "1";
process.env.MENU_ACTIVE = "Liquid";
process.env.SHOW_HIGH_VALUE_ASSETS = "1";
process.env.CANONICAL_URL = "https://blockstream.info/liquid/";

const { Observable: O } = require("../client/src/rxjs");
const {
  blockGridTransactionSelectEvent,
  highValueAssetDefinitions,
  pollIntervalsMs,
} = require("../client/src/const");
const {
  pollWhileActive,
  pollWhileViewing,
  schedulePollsWhileActive,
  tickWhileFocused,
} = require("../client/src/util");
const { formatTime } = require("../client/src/views/util");
const makeRouteDriver = require("../client/src/driver/route");
const {
  default: main,
  dashboardNewBlocks,
  parseTipHeight,
  scheduleBlockTemplatePolls,
  scheduleDashboardBlockTemplatePolls,
  subsequentTipHeights,
  tipDrivenBlockListRefreshes,
  trackPendingBlockTemplateEvent,
} = require("../client/src/app");

const empty$ = O.empty();

const makeRoute = () => {
  const location = {
    hash: "",
    key: "home",
    pathname: "/",
    query: {},
  };
  const home$ = O.of(location);
  const route = (pattern) =>
    pattern === undefined || pattern === "/" ? home$ : empty$;

  route.all$ = home$;
  return route;
};

const makeBlockRoute = (hash) => {
  const location = {
    hash: "",
    key: "block",
    params: { hash },
    pathname: `/block/${hash}`,
    query: {},
  };
  const location$ = O.of(location);
  const route = (pattern) =>
    pattern === undefined || pattern === "/block/:hash"
      ? location$
      : empty$;

  route.all$ = location$;
  return route;
};

const makeTxRoute = (txid) => {
  const location = {
    hash: "",
    key: "tx",
    params: { txid },
    pathname: `/tx/${txid}`,
    query: {},
  };
  const location$ = O.of(location);
  const route = (pattern) =>
    pattern === undefined || pattern === "/tx/:txid"
      ? location$
      : empty$;

  route.all$ = location$;
  return route;
};

const makeApiRoute = () => {
  const location = {
    hash: "",
    key: "api",
    pathname: "/explorer-api",
    query: {},
  };
  const location$ = O.of(location);
  const route = (pattern) =>
    pattern === undefined || pattern === "/explorer-api"
      ? location$
      : empty$;

  route.all$ = location$;
  return route;
};

const makeSources = ({
  autocomplete$ = empty$,
  searchInput$ = empty$,
  searchFocus$ = empty$,
  searchKeydown$ = empty$,
  searchBlur$ = empty$,
  blockGridEvent$ = empty$,
  toggleTxClick$ = empty$,
  pendingDetailsClick$ = empty$,
  responseStreams = {},
  route = makeRoute(),
  selectedCategories = [],
} = {}) => ({
  DOM: {
    select: (selector) => ({
      elements: () => empty$,
      events: (eventName) =>
        selector === "[data-toggle-tx]" && eventName === "click"
          ? toggleTxClick$
          : selector === ".block-grid__canvas" &&
        eventName === blockGridTransactionSelectEvent
          ? blockGridEvent$
          : selector === "[data-toggle-pending-block-details]" && eventName === "click"
          ? pendingDetailsClick$
          : selector === ".search-bar-input" && eventName === "input"
          ? searchInput$
          : selector === ".search-bar-input" && eventName === "focus"
          ? searchFocus$
          : selector === ".search-bar-input" && eventName === "keydown"
          ? searchKeydown$
          : selector === ".search" && eventName === "focusout"
          ? searchBlur$
          : empty$,
    }),
  },
  HTTP: {
    select: (category) => {
      selectedCategories.push(category);
      return responseStreams[category] || empty$;
    },
  },
  autocomplete: autocomplete$,
  blinding: empty$,
  route,
  scanner: empty$,
  search: empty$,
  storage: {
    local: {
      getItem: () => O.of(null),
    },
  },
});

const pollingOptions = (scheduler, hasFocus = () => true) => ({
  pollingEnabled: true,
  pollingScheduler: scheduler,
  hasFocus,
});

const requestFrames = (requests, category) => requests
  .filter((request) => request.category === category)
  .map((request) => request.frame);

const findVNode = (vnode, predicate) => {
  if (!vnode) return null;
  if (predicate(vnode)) return vnode;

  for (const child of vnode.children || []) {
    const match = findVNode(child, predicate);
    if (match) return match;
  }

  return null;
};

const transactionStatusBadge = (vnode) => findVNode(
  vnode,
  (child) => child.data && child.data.class && child.data.class["status-badge"],
);

const makeTx = (txid, status = { confirmed: false }) => ({
  txid,
  version: 2,
  locktime: 0,
  size: 100,
  weight: 400,
  fee: 100,
  vin: [{ is_coinbase: true, sequence: 0xffffffff }],
  vout: [{
    asset: "asset-id",
    scriptpubkey: "",
    scriptpubkey_asm: "",
    scriptpubkey_type: "fee",
    value: 100,
  }],
  status,
});

const highValueAssetRequestCount = (requests, frame) => requests.filter(
  (request) =>
    request.frame === frame &&
    request.category.startsWith("high-value-asset-"),
).length;

test("requests and consumes block templates on an Elements dashboard", () => {
  const selectedCategories = [];
  const sources = makeSources({ selectedCategories });
  const requests = [];

  main(sources).HTTP
    .filter(({ category }) => category === "block-template")
    .subscribe((request) => requests.push(request));

  assert.ok(selectedCategories.includes("block-template"));
  assert.deepEqual(requests, [
    {
      bg: true,
      category: "block-template",
      method: "GET",
      url: "/api/block-template",
    },
  ]);
});

test("delays a new-tip poll and resets the regular template cadence", () => {
  const scheduler = new TestScheduler((actual, expected) =>
    assert.deepEqual(actual, expected));
  const start$ = new Subject();
  const newBlock$ = new Subject();
  const polls = [];

  scheduler.maxFrames = 57_000;
  scheduleBlockTemplatePolls(start$, newBlock$, scheduler)
    .subscribe((pollIndex) => polls.push([scheduler.frame, pollIndex]));
  scheduler.schedule(() => start$.next(), 0);
  scheduler.schedule(() => newBlock$.next(), 12_000);
  scheduler.flush();

  assert.deepEqual(polls, [
    [0, 0],
    [27_000, 0],
    [57_000, 1],
  ]);
});

test("starts template polling when a delayed Liquid dashboard becomes ready", () => {
  const scheduler = new TestScheduler((actual, expected) =>
    assert.deepEqual(actual, expected));
  const view$ = new Subject();
  const newBlock$ = new Subject();
  const polls = [];

  scheduler.maxFrames = 1_000;
  scheduleDashboardBlockTemplatePolls(view$, newBlock$, scheduler)
    .subscribe((pollIndex) => polls.push([scheduler.frame, pollIndex]));
  scheduler.schedule(() => view$.next("loading"), 0);
  scheduler.schedule(() => view$.next("dashBoard"), 250);
  scheduler.flush();

  assert.deepEqual(polls, [[250, 0]]);
});

test("restarts template polling when the dashboard is reopened", () => {
  const scheduler = new TestScheduler((actual, expected) =>
    assert.deepEqual(actual, expected));
  const view$ = new Subject();
  const newBlock$ = new Subject();
  const polls = [];

  scheduler.maxFrames = 1_000;
  scheduleDashboardBlockTemplatePolls(view$, newBlock$, scheduler)
    .subscribe((pollIndex) => polls.push([scheduler.frame, pollIndex]));
  scheduler.schedule(() => view$.next("dashBoard"), 0);
  scheduler.schedule(() => view$.next("tx"), 250);
  scheduler.schedule(() => view$.next("dashBoard"), 500);
  scheduler.flush();

  assert.deepEqual(polls, [
    [0, 0],
    [500, 0],
  ]);
});

test("view polls wait one interval and reset when the active view changes", () => {
  const scheduler = new TestScheduler((actual, expected) =>
    assert.deepEqual(actual, expected));
  const activeKey$ = new Subject();
  const polls = [];

  scheduler.maxFrames = 140_000;
  schedulePollsWhileActive(
    pollIntervalsMs.standard,
    activeKey$,
    scheduler,
  ).subscribe(() => polls.push(scheduler.frame));
  scheduler.schedule(() => activeKey$.next("dashBoard"), 0);
  scheduler.schedule(() => activeKey$.next("dashBoard"), 10_000);
  scheduler.schedule(() => activeKey$.next("recentTxs"), 70_000);
  scheduler.flush();

  assert.deepEqual(polls, [60_000, 130_000]);
});

test("view polls pause while unfocused and restart after leaving the view", () => {
  const scheduler = new TestScheduler((actual, expected) =>
    assert.deepEqual(actual, expected));
  const activeKey$ = new Subject();
  const polls = [];
  let focused = true;

  scheduler.maxFrames = 270_000;
  pollWhileActive(
    pollIntervalsMs.standard,
    activeKey$,
    scheduler,
    () => focused,
    true,
  ).subscribe(() => polls.push(scheduler.frame));
  scheduler.schedule(() => activeKey$.next("dashBoard"), 0);
  scheduler.schedule(() => { focused = false; }, 50_000);
  scheduler.schedule(() => { focused = true; }, 70_000);
  scheduler.schedule(() => activeKey$.next(null), 130_000);
  scheduler.schedule(() => activeKey$.next("dashBoard"), 200_000);
  scheduler.flush();

  assert.deepEqual(polls, [120_000, 260_000]);
});

test("global polling does not catch up immediately when focus returns", () => {
  const scheduler = new TestScheduler((actual, expected) =>
    assert.deepEqual(actual, expected));
  const polls = [];
  let focused = true;

  scheduler.maxFrames = 65_000;
  tickWhileFocused(
    pollIntervalsMs.fast,
    scheduler,
    () => focused,
    true,
  ).subscribe(() => polls.push(scheduler.frame));
  scheduler.schedule(() => { focused = false; }, 10_000);
  scheduler.schedule(() => { focused = true; }, 35_000);
  scheduler.flush();

  assert.deepEqual(polls, [0, 60_000]);
});

test("view polls remain stopped on unrelated views", () => {
  const scheduler = new TestScheduler((actual, expected) =>
    assert.deepEqual(actual, expected));
  const view$ = new Subject();
  const polls = [];

  scheduler.maxFrames = 140_000;
  pollWhileViewing(
    pollIntervalsMs.standard,
    "dashBoard",
    view$,
    scheduler,
    () => true,
    true,
  ).subscribe(() => polls.push(scheduler.frame));
  scheduler.schedule(() => view$.next("dashBoard"), 0);
  scheduler.schedule(() => view$.next("tx"), 20_000);
  scheduler.schedule(() => view$.next("dashBoard"), 70_000);
  scheduler.flush();

  assert.deepEqual(polls, [130_000]);
});

test("uses the configured dashboard request cadences without immediate duplicates", () => {
  const scheduler = new TestScheduler((actual, expected) =>
    assert.deepEqual(actual, expected));
  const requests = [];
  const expectedFrames = (interval) => {
    const frames = [];
    for (let frame = 0; frame <= pollIntervalsMs.slow; frame += interval) {
      frames.push(frame);
    }
    return frames;
  };

  scheduler.maxFrames = pollIntervalsMs.slow;
  main(makeSources(), pollingOptions(scheduler)).HTTP
    .subscribe((request) => requests.push({ ...request, frame: scheduler.frame }));
  scheduler.flush();

  const fastFrames = expectedFrames(pollIntervalsMs.fast);
  const standardFrames = expectedFrames(pollIntervalsMs.standard);
  const slowFrames = expectedFrames(pollIntervalsMs.slow);

  assert.deepEqual(requestFrames(requests, "tip-height"), fastFrames);
  assert.deepEqual(requestFrames(requests, "block-template"), fastFrames);
  assert.deepEqual(requestFrames(requests, "recent"), fastFrames);
  assert.deepEqual(requestFrames(requests, "mempool"), standardFrames);
  assert.deepEqual(requestFrames(requests, "fee-est"), standardFrames);
  assert.deepEqual(requestFrames(requests, "blocks"), slowFrames);
  assert.deepEqual(
    requestFrames(requests, "bitcoin-market-chart"),
    slowFrames,
  );

  const highValueAssetRequests = requests.filter((request) =>
    request.category.startsWith("high-value-asset-"));
  assert.deepEqual(
    [...new Set(highValueAssetRequests.map((request) => request.frame))],
    slowFrames,
  );
  assert.equal(
    highValueAssetRequests.length,
    slowFrames.length * highValueAssetDefinitions.length * 2,
  );
  for (const frame of slowFrames) {
    assert.equal(
      highValueAssetRequestCount(requests, frame),
      highValueAssetDefinitions.length * 2,
    );
  }
});

test("does not run the block-list reorg safety poll on unrelated routes", () => {
  const scheduler = new TestScheduler((actual, expected) =>
    assert.deepEqual(actual, expected));
  const requests = [];

  scheduler.maxFrames = pollIntervalsMs.slow;
  main(
    makeSources({ route: makeApiRoute() }),
    pollingOptions(scheduler),
  ).HTTP.subscribe((request) => requests.push({
    ...request,
    frame: scheduler.frame,
  }));
  scheduler.flush();

  assert.deepEqual(requestFrames(requests, "blocks"), []);
});

test("emits only actual tip-height changes after the initial baseline", () => {
  const tipHeight$ = new Subject();
  const heights = [];

  subsequentTipHeights(tipHeight$).subscribe((height) => heights.push(height));
  [ 100, 100, 101, 101, 99 ].forEach((height) => tipHeight$.next(height));

  assert.deepEqual(heights, [ 101, 99 ]);
});

test("accepts only non-negative safe integer tip heights", () => {
  assert.equal(parseTipHeight("0"), 0);
  assert.equal(parseTipHeight(" 101\n"), 101);
  assert.equal(parseTipHeight(42), 42);

  [
    "",
    "   ",
    "1.5",
    "-1",
    "not-a-height",
    -1,
    1.5,
    Number.MAX_SAFE_INTEGER + 1,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    null,
    undefined,
  ].forEach((value) => assert.equal(parseTipHeight(value), null));
});

test("gates tip-driven block refreshes to views that show the block list", () => {
  const tipHeight$ = new Subject();
  const view$ = new Subject();
  const heights = [];

  tipDrivenBlockListRefreshes(tipHeight$, view$)
    .subscribe((height) => heights.push(height));
  view$.next("dashBoard");
  tipHeight$.next(101);
  view$.next("apiLanding");
  tipHeight$.next(102);
  view$.next("recentBlocks");
  tipHeight$.next(103);

  assert.deepEqual(heights, [101, 103]);
});

test("refreshes the dashboard block list when the tip height changes", () => {
  const tipHeightResponses = new Subject();
  const requests = [];
  const sources = makeSources({
    responseStreams: { "tip-height": tipHeightResponses },
  });

  main(sources).HTTP.subscribe((request) => requests.push(request));
  tipHeightResponses.next(O.of({ text: "not-a-height" }));
  tipHeightResponses.next(O.of({ text: "100" }));
  tipHeightResponses.next(O.of({ text: "" }));
  tipHeightResponses.next(O.of({ text: "100" }));
  tipHeightResponses.next(O.of({ text: "101" }));

  assert.equal(
    requests.filter((request) => request.category === "blocks").length,
    2,
  );
});

const txPageTxid = "a".repeat(64);
const txPageBlockHash = "b".repeat(64);
const txPagePreviousBlockHash = "c".repeat(64);
const txPageBlockTimestamp = 1_700_000_000;

const setupTxPage = () => {
  const scheduler = new TestScheduler((actual, expected) =>
    assert.deepEqual(actual, expected));
  const responses = {
    tx: new Subject(),
    "tx-status": new Subject(),
    "tx-block": new Subject(),
    "tip-height": new Subject(),
  };
  const requests = [];
  const vnodes = [];
  let focused = true;
  const sinks = main(makeSources({
    responseStreams: responses,
    route: makeTxRoute(txPageTxid),
  }), {
    ...pollingOptions(scheduler),
    hasFocus: () => focused,
  });

  sinks.HTTP.subscribe((request) => requests.push(request));
  sinks.DOM.subscribe((vnode) => vnodes.push(vnode));
  responses.tx.next(O.of({ body: makeTx(txPageTxid) }));

  const page = {
    scheduler,
    requests,
    latestVNode: () => vnodes[vnodes.length - 1],
    setFocused: (value) => { focused = value; },
    observeTip: (height) =>
      responses["tip-height"].next(O.of({ text: String(height) })),
    statusRequests: () =>
      requests.filter((request) => request.category === "tx-status"),
    confirm: () => {
      page.observeTip(100);
      page.observeTip(101);
      responses["tx-status"].next(O.of({
        body: {
          confirmed: true,
          block_hash: txPageBlockHash,
          block_height: 101,
        },
        request: page.statusRequests()[0],
      }));
    },
    loadBlock: () => responses["tx-block"].next(O.of({
      body: {
        id: txPageBlockHash,
        height: 101,
        previousblockhash: txPagePreviousBlockHash,
        timestamp: txPageBlockTimestamp,
        tx_count: 1,
        size: 1_000,
        weight: 4_000,
        version: 1,
        nonce: 2,
        merkle_root: "d".repeat(64),
      },
    })),
  };
  return page;
};

const statusBadgeKeys = (vnode) => transactionStatusBadge(vnode).children
  .filter(Boolean)
  .map((child) => child.key);

const countOccurrences = (text, search) => text.split(search).length - 1;

test("a zero-fee transaction finishes loading its ETA when estimates arrive", () => {
  const responses = {
    tx: new Subject(),
    mempool: new Subject(),
    "fee-est": new Subject(),
  };
  const sinks = main(makeSources({
    responseStreams: responses,
    route: makeTxRoute(txPageTxid),
  }), pollingOptions(new TestScheduler(() => {})));
  let html;
  sinks.DOM.subscribe(vnode => { html = render(vnode); });

  const tx = makeTx(txPageTxid);
  tx.fee = 0;
  tx.vin = [{ txid: "b".repeat(64), vout: 0, sequence: 0xffffffff }];
  tx.vout[0].value = 0;
  responses.tx.next(O.of({ body: tx }));
  responses.mempool.next(O.of({ body: { fee_histogram: [[2, 150000]] } }));
  assert.match(html, /Loading\.\.\./);

  responses["fee-est"].next(O.of({ body: { 2: 1, 6: 0.5 } }));
  assert.match(html, /0\.00 sat\/vB/);
  assert.match(html, /Unknown/);
  assert.match(html, /0\.15 vMB from tip/);
});

test("requests transaction status once per new tip, even after losing focus", () => {
  const page = setupTxPage();

  page.observeTip(100);
  page.observeTip(100);
  assert.equal(page.statusRequests().length, 0);

  page.setFocused(false);
  page.observeTip(101);
  page.setFocused(true);
  page.observeTip(101);
  assert.deepEqual(page.statusRequests(), [{
    bg: true,
    category: "tx-status",
    method: "GET",
    txid: txPageTxid,
    url: `/api/tx/${txPageTxid}/status`,
  }]);

  page.scheduler.maxFrames = pollIntervalsMs.standard;
  page.scheduler.flush();
  assert.equal(requestFrames(page.requests, "mempool").length, 2);
  assert.equal(requestFrames(page.requests, "fee-est").length, 2);
});

test("shows a confirmed transaction and its block after a confirming status", () => {
  const page = setupTxPage();

  const unconfirmedHtml = render(page.latestVNode());
  assert.match(unconfirmedHtml, /Unconfirmed/);
  assert.doesNotMatch(unconfirmedHtml, /Transaction Block/);
  assert.deepEqual(
    statusBadgeKeys(page.latestVNode()),
    ["transaction-confirmation-dot", "transaction-confirmation-label"],
  );

  page.confirm();
  assert.ok(page.requests.some((request) =>
    request.category === "tx-block" &&
    request.url === `/api/block/${txPageBlockHash}`
  ));
  const loadingHtml = render(page.latestVNode());
  assert.match(loadingHtml, /Transaction Block/);
  assert.match(loadingHtml, /Loading block/);
  assert.deepEqual(
    statusBadgeKeys(page.latestVNode()),
    ["transaction-confirmation-label"],
  );

  page.loadBlock();
  const confirmedHtml = render(page.latestVNode());
  assert.match(confirmedHtml, /Confirmed/);
  assert.match(confirmedHtml, /#101/);
  const headerAndBlockTimestamps = 2;
  assert.equal(
    countOccurrences(confirmedHtml, formatTime(txPageBlockTimestamp)),
    headerAndBlockTimestamps,
  );
  assert.ok(
    confirmedHtml.indexOf("Transaction Block") >
      confirmedHtml.indexOf('id="transaction-box"'),
  );
});

test("stops unconfirmed-transaction refreshes after confirmation", () => {
  const page = setupTxPage();

  page.confirm();
  page.loadBlock();
  page.observeTip(102);
  page.scheduler.maxFrames = 3 * pollIntervalsMs.standard;
  page.scheduler.flush();

  assert.equal(page.statusRequests().length, 1);
  assert.equal(requestFrames(page.requests, "mempool").length, 1);
  assert.equal(requestFrames(page.requests, "fee-est").length, 1);
  assert.equal(requestFrames(page.requests, "tx-block").length, 1);
  assert.deepEqual(
    page.requests.filter((request) => request.category === "previous-block")
      .map((request) => request.url),
    [`/api/block/${txPagePreviousBlockHash}`],
  );
});

test("ignores an in-flight transaction status response after leaving its page", () => {
  const txid = "a".repeat(64);
  const page$ = new Subject();
  const txResponses = new Subject();
  const txStatusResponses = new Subject();
  const pendingStatus = new Subject();
  const tipHeightResponses = new Subject();
  const requests = [];
  let state;
  const sinks = main(makeSources({
    route: makeRouteDriver(() => page$)(empty$),
    responseStreams: {
      tx: txResponses,
      "tx-status": txStatusResponses,
      "tip-height": tipHeightResponses,
    },
  }), pollingOptions(new TestScheduler(() => {})));

  sinks.HTTP.subscribe((request) => requests.push(request));
  sinks.state.subscribe((next) => { state = next; });
  page$.next({ pathname: `/tx/${txid}`, hash: "" });
  txResponses.next(O.of({ body: makeTx(txid) }));
  tipHeightResponses.next(O.of({ text: "100" }));
  tipHeightResponses.next(O.of({ text: "101" }));
  const request = requests.find((request) => request.category === "tx-status");
  assert.ok(request);
  txStatusResponses.next(pendingStatus);

  page$.next({ pathname: "/explorer-api", hash: "" });
  assert.equal(state.view, "apiLanding");
  const requestCount = requests.length;
  pendingStatus.next({
    request,
    body: { confirmed: true, block_height: 101, block_hash: "b".repeat(64) },
  });

  assert.equal(state.view, "apiLanding");
  assert.equal(requests.length, requestCount);
  tipHeightResponses.next(O.of({ text: "102" }));
  assert.equal(requests.length, requestCount);
});

test("ignores a previous transaction's status without reloading the current block", () => {
  const txid = "a".repeat(64);
  const nextTxid = "b".repeat(64);
  const page$ = new Subject();
  const txResponses = new Subject();
  const txStatusResponses = new Subject();
  const pendingStatus = new Subject();
  const requests = [];
  let state;
  const sinks = main(makeSources({
    route: makeRouteDriver(() => page$)(empty$),
    responseStreams: { tx: txResponses, "tx-status": txStatusResponses },
  }));

  sinks.HTTP.subscribe((request) => requests.push(request));
  sinks.state.subscribe((next) => { state = next; });
  page$.next({ pathname: `/tx/${txid}`, hash: "" });
  txResponses.next(O.of({ body: makeTx(txid) }));
  txStatusResponses.next(pendingStatus);

  page$.next({ pathname: `/tx/${nextTxid}`, hash: "" });
  const nextTx = makeTx(nextTxid, {
    confirmed: true, block_height: 101, block_hash: "c".repeat(64),
  });
  txResponses.next(O.of({ body: nextTx }));
  const requestCount = requests.length;
  const previousState = state;
  pendingStatus.next({
    request: { txid },
    body: { confirmed: true, block_height: 101, block_hash: "c".repeat(64) },
  });

  assert.equal(requests.length, requestCount);
  assert.equal(state, previousState);
  assert.equal(state.tx, nextTx);
});

test("does not update transaction state for unchanged unconfirmed status", () => {
  const txid = "a".repeat(64);
  const txResponses = new Subject();
  const txStatusResponses = new Subject();
  let state;
  const sinks = main(makeSources({
    route: makeTxRoute(txid),
    responseStreams: { tx: txResponses, "tx-status": txStatusResponses },
  }));

  sinks.state.subscribe((next) => { state = next; });
  txResponses.next(O.of({ body: makeTx(txid) }));
  const previousState = state;
  txStatusResponses.next(O.of({
    request: { txid },
    body: { confirmed: false },
  }));

  assert.equal(state, previousState);
});

test("keeps a confirmed transaction confirmed after an unconfirmed status", () => {
  const txid = "a".repeat(64);
  const txResponses = new Subject();
  const txStatusResponses = new Subject();
  let state;
  const sinks = main(makeSources({
    route: makeTxRoute(txid),
    responseStreams: { tx: txResponses, "tx-status": txStatusResponses },
  }));

  sinks.state.subscribe((next) => { state = next; });
  const confirmedTx = makeTx(txid, {
    confirmed: true, block_height: 101, block_hash: "b".repeat(64),
  });
  txResponses.next(O.of({ body: confirmedTx }));
  const previousState = state;
  txStatusResponses.next(O.of({
    request: { txid },
    body: { confirmed: false },
  }));

  assert.equal(state, previousState);
  assert.equal(state.tx, confirmedTx);
});

test("treats the first block response of each dashboard visit as a baseline", () => {
  const page$ = new Subject();
  const latestBlock$ = new Subject();
  const newBlocks = [];

  dashboardNewBlocks(page$, latestBlock$)
    .subscribe((block) => newBlocks.push(block.id));

  page$.next({ key: "home-1", pathname: "/" });
  latestBlock$.next({ id: "a" });
  latestBlock$.next({ id: "b" });
  page$.next({ key: "tx", pathname: "/tx/b" });
  latestBlock$.next({ id: "c" });
  page$.next({ key: "home-2", pathname: "/" });
  latestBlock$.next({ id: "d" });
  latestBlock$.next({ id: "e" });

  assert.deepEqual(newBlocks, ["b", "e"]);
});

test("resets block-template polling only after a new block response", () => {
  const scheduler = new TestScheduler((actual, expected) =>
    assert.deepEqual(actual, expected));
  const blocksResponses = new Subject();
  const tipHeightResponses = new Subject();
  const requests = [];
  const sources = makeSources({
    responseStreams: {
      blocks: blocksResponses,
      "tip-height": tipHeightResponses,
    },
  });

  scheduler.maxFrames = 16_000;
  main(sources, pollingOptions(scheduler)).HTTP
    .subscribe((request) => requests.push({ ...request, frame: scheduler.frame }));
  scheduler.schedule(() => blocksResponses.next(O.of({
    body: [{ id: "a", height: 100 }],
  })), 1);
  scheduler.schedule(() => tipHeightResponses.next(O.of({ text: "100" })), 2);
  scheduler.schedule(() => tipHeightResponses.next(O.of({ text: "101" })), 3);
  scheduler.schedule(() => blocksResponses.next(O.of({
    body: [{ id: "b", height: 101 }],
  })), 4);
  scheduler.flush();

  assert.deepEqual(requestFrames(requests, "blocks"), [0, 3]);
  assert.deepEqual(requestFrames(requests, "block-template"), [0, 15_004]);
});

test("navigates a selected pending-block transaction in app history", () => {
  const txid = "a".repeat(64);
  const routeUpdates = [];
  const sources = makeSources({
    blockGridEvent$: O.of({ detail: { txid } }),
  });

  main(sources).route.subscribe((update) => routeUpdates.push(update));

  assert.deepEqual(routeUpdates, [
    {
      type: "push",
      pathname: `/tx/${txid}`,
    },
  ]);
});

test("route driver suppresses noRouting updates and permits subsequent back navigation", () => {
  const historyEntries = new Subject();
  const route = makeRouteDriver(() => historyEntries)(empty$);
  const emissions = [];

  route().subscribe((loc) => emissions.push(loc));

  historyEntries.next({ pathname: "/tx/a", search: "", hash: "" });
  assert.equal(emissions.length, 1);
  assert.equal(emissions[0].pathname, "/tx/a");

  historyEntries.next({ pathname: "/tx/a", search: "?expand", hash: "", noRouting: true });
  assert.equal(emissions.length, 1);

  historyEntries.next({ pathname: "/tx/b", search: "?input:0", hash: "" });
  assert.equal(emissions.length, 2);
  assert.equal(emissions[1].pathname, "/tx/b");

  historyEntries.next({ pathname: "/tx/a", search: "?expand", hash: "" });
  assert.equal(emissions.length, 3);
  assert.equal(emissions[2].pathname, "/tx/a");
  assert.equal(emissions[2].query.expand, true);
});

// Like a browser, persists only the serialized history state, not the full location.
const makeBrowserWindow = (url) => {
  const listeners = [];
  const location = {};
  const entries = [];
  let index = -1;
  const visit = (entry) => {
    const { pathname, search, hash } = new URL(entry.url, "https://example.com");
    Object.assign(location, { pathname, search, hash });
  };
  const write = (state, url) => {
    entries[index] = { state: structuredClone(state), url };
    visit(entries[index]);
  };
  const history = {
    get length() { return entries.length; },
    get state() { return entries[index].state; },
    pushState(state, _, url) { entries.length = ++index; write(state, url); },
    replaceState(state, _, url) { write(state, url); },
    back() {
      visit(entries[--index]);
      listeners.forEach((listener) => listener({ state: entries[index].state }));
    },
  };
  history.pushState(null, null, url);
  return {
    location,
    history,
    navigator: { userAgent: "node" },
    document: {
      createElement: () => ({}),
      querySelector: () => ({ getAttribute: () => "/" }),
    },
    addEventListener: (type, listener) => type == "popstate" && listeners.push(listener),
    removeEventListener: () => {},
  };
};

test("toggling details updates ?expand without routing and Back routes through the browser history adapter", (t) => {
  const txid1 = "1".repeat(64);
  const txid2 = "2".repeat(64);
  const browserWindow = makeBrowserWindow(`/tx/${txid1}`);
  global.window = browserWindow;
  global.document = browserWindow.document;
  t.after(() => { delete global.window; delete global.document; });
  const { makeHistoryDriver } = require("../client/node_modules/@cycle/history");

  const toggleTxClick$ = new Subject();
  const txResponses = new Subject();
  const routeUpdates$ = new Subject();
  const route = makeRouteDriver(makeHistoryDriver({ basename: "/" }))(routeUpdates$);
  const sinks = main(makeSources({
    route,
    toggleTxClick$,
    responseStreams: { tx: txResponses },
  }));
  const txRequests = [];
  const pages = [];
  let html;
  route().subscribe((page) => pages.push(page));
  sinks.HTTP.filter((req) => req.category === "tx").subscribe((req) => txRequests.push(req.url));
  sinks.DOM.subscribe((vnode) => { html = render(vnode); });
  sinks.route.subscribe(routeUpdates$);

  txResponses.next(O.of({ body: makeTx(txid1, { confirmed: true }) }));
  assert.deepEqual(txRequests, [`/api/tx/${txid1}`]);
  assert.match(html, new RegExp(txid1));

  toggleTxClick$.next({ ownerTarget: { dataset: { toggleTx: txid1 } } });
  assert.equal(browserWindow.location.search, "?expand");
  assert.equal(txRequests.length, 1);

  routeUpdates$.next({ type: "push", pathname: `/tx/${txid2}` });
  txResponses.next(O.of({ body: makeTx(txid2, { confirmed: true }) }));
  assert.deepEqual(txRequests.slice(1), [`/api/tx/${txid2}`]);
  assert.match(html, new RegExp(txid2));

  browserWindow.history.back();
  assert.equal(browserWindow.location.search, "?expand");
  assert.deepEqual(txRequests.slice(2), [`/api/tx/${txid1}`]);
  txResponses.next(O.of({ body: makeTx(txid1, { confirmed: true }) }));
  assert.match(html, new RegExp(txid1));
  assert.doesNotMatch(html, new RegExp(txid2));
  assert.equal(pages.at(-1).state.scrollKey, pages[0].key ?? null);
});

test("restores pending block details from dashboard history entries", () => {
  const pages$ = new Subject();
  const routeUpdates$ = new Subject();
  const pendingDetailsClick$ = new Subject();
  const blocksResponses = new Subject();
  const recentResponses = new Subject();
  const route = makeRouteDriver(updates$ => {
    updates$.subscribe(update => pages$.next({ ...update, key: "replaced" }));
    return pages$;
  })(routeUpdates$);
  const sinks = main(makeSources({
    route,
    pendingDetailsClick$,
    responseStreams: { blocks: blocksResponses, recent: recentResponses },
  }));
  const requests = [];
  let update, html;
  sinks.route.subscribe(next => { update = next; routeUpdates$.next(next); });
  sinks.HTTP.subscribe(request => requests.push(request));
  sinks.DOM.subscribe(vnode => { html = render(vnode); });

  const dashboard = { pathname: "/", search: "?example=1", hash: "#next", key: "home" };
  pages$.next(dashboard);
  blocksResponses.next(O.of({ body: [{
    id: "a".repeat(64), height: 100, timestamp: 1_700_000_000,
    tx_count: 1, size: 500, weight: 1_000,
  }] }));
  recentResponses.next(O.of({ body: [] }));
  assert.match(html, /class="pending-block-details-button" aria-expanded="true"/);
  assert.match(html, /expanded-pending-block-details/);

  const requestCount = requests.length;
  const toggle = () => pendingDetailsClick$.next({ ownerTarget: { dataset: {} } });
  toggle();
  assert.equal(update.type, "replace");
  assert.equal(update.search, "?example=1&pending-block=collapsed");
  assert.equal(update.hash, dashboard.hash);
  assert.doesNotMatch(html, /expanded-pending-block-details/);
  assert.equal(requests.length, requestCount);

  const away = { pathname: "/explorer-api", search: "", hash: "", key: "away" };
  pages$.next(away);
  // A browser history traversal restores the URL, history state and key.
  pages$.next({ ...dashboard, search: update.search, state: update.state, key: "replaced" });
  assert.match(html, /class="pending-block-details-button" aria-expanded="false"/);
  assert.doesNotMatch(html, /expanded-pending-block-details/);

  const requestsAfterBack = requests.length;
  toggle();
  assert.equal(update.search, dashboard.search);
  assert.equal(update.state.scrollKey, dashboard.key);
  assert.match(html, /expanded-pending-block-details/);
  assert.equal(requests.length, requestsAfterBack);

  pages$.next(away);
  pages$.next({ ...dashboard, state: update.state, key: "replaced" });
  assert.match(html, /expanded-pending-block-details/);
});

test("requests predecessor metadata for confirmed block intervals", () => {
  const hash = "a".repeat(64);
  const previousHash = "b".repeat(64);
  const blockResponses = new Subject();
  const requests = [];
  const sources = makeSources({
    responseStreams: { block: blockResponses },
    route: makeBlockRoute(hash),
  });

  main(sources).HTTP.subscribe((request) => requests.push(request));
  blockResponses.next(O.of({
    body: { id: hash, previousblockhash: previousHash },
  }));

  assert.ok(requests.some((request) =>
    request.category === "previous-block" &&
    request.url === `/api/block/${previousHash}`
  ));
});

test("ignores block template responses for an older tip", () => {
  const firstTip = "a".repeat(64);
  const secondTip = "b".repeat(64);
  const initialState = {
    template: null,
    key: null,
    transactionCount: null,
    delta: null,
    tipId: null,
  };
  const atFirstTip = trackPendingBlockTemplateEvent(initialState, {
    tipId: firstTip,
  });
  const firstTemplate = trackPendingBlockTemplateEvent(atFirstTip, {
    template: { previousblockhash: firstTip, transactions: [] },
  });
  const atSecondTip = trackPendingBlockTemplateEvent(firstTemplate, {
    tipId: secondTip,
  });
  const secondTemplate = trackPendingBlockTemplateEvent(atSecondTip, {
    template: {
      previousblockhash: secondTip,
      transactions: [{ txid: "c".repeat(64) }],
    },
  });
  const afterLateFirstResponse = trackPendingBlockTemplateEvent(
    secondTemplate,
    { template: { previousblockhash: firstTip, transactions: [] } },
  );

  assert.equal(atSecondTip.template, null);
  assert.equal(secondTemplate.template.previousblockhash, secondTip);
  assert.equal(afterLateFirstResponse, secondTemplate);
});

test("navigates the active autocomplete result with Enter", () => {
  const autocomplete$ = new Subject();
  const searchInput$ = new Subject();
  const searchKeydown$ = new Subject();
  const routeUpdates = [];
  let prevented = false;
  const result = {
    category: "assets",
    id: `asset:${"a".repeat(64)}`,
    pathname: `/asset/${"a".repeat(64)}`,
    asset: { asset_id: "a".repeat(64), name: "Example" },
  };
  const sources = makeSources({
    autocomplete$,
    searchInput$,
    searchKeydown$,
  });

  main(sources).route.subscribe((update) => routeUpdates.push(update));
  searchInput$.next({ ownerTarget: { value: "Example" } });
  autocomplete$.next({
    query: "Example",
    loading: false,
    results: [result],
  });
  searchKeydown$.next({
    key: "Enter",
    preventDefault: () => { prevented = true; },
  });

  assert.equal(prevented, false);
  assert.deepEqual(routeUpdates, []);

  searchKeydown$.next({
    key: "ArrowDown",
    preventDefault: () => {},
  });
  searchKeydown$.next({
    key: "Enter",
    preventDefault: () => { prevented = true; },
  });

  assert.equal(prevented, true);
  assert.deepEqual(routeUpdates, [{
    type: "push",
    pathname: result.pathname,
  }]);
});

test("leaves autocomplete keys to text composition", () => {
  const autocomplete$ = new Subject();
  const searchInput$ = new Subject();
  const searchKeydown$ = new Subject();
  const routeUpdates = [];
  let prevented = false;
  const preventDefault = () => { prevented = true; };
  const result = {
    category: "assets",
    id: `asset:${"a".repeat(64)}`,
    pathname: `/asset/${"a".repeat(64)}`,
    asset: { asset_id: "a".repeat(64), name: "Example" },
  };

  main(makeSources({ autocomplete$, searchInput$, searchKeydown$ }))
    .route.subscribe((update) => routeUpdates.push(update));
  searchInput$.next({ ownerTarget: { value: "Example" } });
  autocomplete$.next({ query: "Example", loading: false, results: [result] });
  searchKeydown$.next({ key: "ArrowDown", isComposing: true, preventDefault });
  searchKeydown$.next({ key: "Enter", isComposing: true, preventDefault });

  assert.equal(prevented, false);
  assert.deepEqual(routeUpdates, []);
});

test("emits asset autocomplete queries on every Liquid page", async () => {
  const hash = "a".repeat(64);
  const paths = [
    "/", "/assets", `/asset/${hash}`, `/tx/${hash}`, `/block/${hash}`,
    "/address/ex", "/blocks/recent", "/tx/recent", "/mempool",
    "/explorer-api", "/tx/push", "/search", "/missing/page",
  ];
  await Promise.all(paths.map(async pathname => {
    const searchInput$ = new Subject();
    const route = makeRouteDriver(() => O.of({ pathname, search: "", hash: "" }))(empty$);
    const sinks = main(makeSources({ route, searchInput$ }));
    const query = sinks.autocomplete.filter(Boolean).first().toPromise();
    searchInput$.next({ ownerTarget: { value: " USD " } });
    assert.equal(await query, "USD", pathname);
  }));
});

test("refocusing retained search text shows asset results after navigation", () => {
  const pages = new Subject();
  const autocomplete$ = new Subject();
  const searchFocus$ = new Subject();
  const route = makeRouteDriver(() => pages)(empty$);
  const html = [];
  const sinks = main(makeSources({ route, autocomplete$, searchFocus$ }));
  const subscription = sinks.DOM.subscribe(vnode => html.push(render(vnode)));
  const result = {
    category: "assets",
    id: "asset:example",
    pathname: `/asset/${"a".repeat(64)}`,
    asset: { asset_id: "a".repeat(64), name: "Example Dollar", ticker: "USD" },
  };

  for (const pathname of ["/explorer-api", "/tx/push", "/blocks/recent", "/tx/recent", "/"]) {
    pages.next({ pathname, search: "", hash: "" });
    // Retained/autofilled text can be focused without emitting another input event.
    searchFocus$.next({ ownerTarget: { value: " USD " } });
    autocomplete$.next({ query: "USD", loading: false, results: [result] });
    assert.match(html[html.length - 1], /USD — Example Dollar/, pathname);
    assert.match(html[html.length - 1], /aria-expanded="true"/, pathname);
  }
  subscription.unsubscribe();
});

test("refocusing or adding whitespace to the same query preserves autocomplete results", () => {
  const autocomplete$ = new Subject();
  const searchInput$ = new Subject();
  const searchFocus$ = new Subject();
  const states = [];
  const subscription = main(makeSources({ autocomplete$, searchInput$, searchFocus$ }))
    .state.subscribe(state => states.push(state));
  const result = { category: "assets", pathname: "/asset/example", asset: { name: "USD" } };
  searchInput$.next({ ownerTarget: { value: "USD" } });
  autocomplete$.next({ query: "USD", loading: false, results: [result] });
  for (const input of [searchFocus$, searchInput$]) {
    input.next({ ownerTarget: { value: " USD " } });
    assert.deepEqual(states[states.length - 1].autocomplete.results, [result]);
    assert.equal(states[states.length - 1].autocomplete.dismissed, false);
  }
  subscription.unsubscribe();
});

test("shows search loading during debounce and clears it when results settle", () => {
  const autocomplete$ = new Subject();
  const searchInput$ = new Subject();
  const sinks = main(makeSources({ route: makeApiRoute(), autocomplete$, searchInput$ }));
  const html = [], queries = [];
  const domSubscription = sinks.DOM.subscribe(vnode => html.push(render(vnode)));
  const querySubscription = sinks.autocomplete.subscribe(query => queries.push(query));
  const latest = () => html[html.length - 1];
  const result = {
    category: "assets", id: "asset:example", pathname: "/asset/example",
    asset: { asset_id: "example", name: "Example Dollar", ticker: "USD" },
  };
  const initialQueries = queries.length;

  searchInput$.next({ ownerTarget: { value: "USD" } });
  assert.equal(queries.length, initialQueries, "request remains debounced");
  assert.match(latest(), /search-bar-loading spinner/);
  assert.match(latest(), /aria-busy="true"/);
  assert.doesNotMatch(latest(), /magnifying-glass.svg/);

  autocomplete$.next({ query: "USD", loading: true, results: [] });
  assert.match(latest(), /search-bar-loading spinner/);
  autocomplete$.next({ query: "USD", loading: false, results: [result] });
  assert.match(latest(), /USD — Example Dollar/);
  assert.match(latest(), /magnifying-glass.svg/);
  assert.match(latest(), /aria-busy="false"/);

  searchInput$.next({ ownerTarget: { value: "Missing" } });
  assert.match(latest(), /search-bar-loading spinner/);
  // Both no matches and a failed lookup settle with an empty result list.
  autocomplete$.next({ query: "Missing", loading: false, results: [] });
  assert.match(latest(), /magnifying-glass.svg/);
  assert.doesNotMatch(latest(), /search-bar-loading spinner/);
  domSubscription.unsubscribe();
  querySubscription.unsubscribe();
});

test("cancels pending search loading and skips queries that cannot autocomplete", () => {
  const autocomplete$ = new Subject();
  const searchInput$ = new Subject();
  const searchFocus$ = new Subject();
  const searchKeydown$ = new Subject();
  const states = [];
  const subscription = main(makeSources({ autocomplete$, searchInput$, searchFocus$, searchKeydown$ }))
    .state.subscribe(state => states.push(state.autocomplete));
  const latest = () => states[states.length - 1];

  searchInput$.next({ ownerTarget: { value: "USD" } });
  assert.equal(latest().loading, true);
  searchKeydown$.next({ key: "Escape", preventDefault() {} });
  assert.equal(latest().loading, false);
  autocomplete$.next({ query: "USD", loading: true, results: [] });
  assert.equal(latest().loading, false, "late responses must not restart a dismissed spinner");
  searchFocus$.next({ ownerTarget: { value: "USD" } });
  assert.equal(latest().loading, true, "refocusing a cancelled query queues a search again");

  for (const value of ["", "U", "840000", "a".repeat(63)]) {
    searchInput$.next({ ownerTarget: { value } });
    assert.equal(latest().loading, false, value);
  }
  subscription.unsubscribe();
});

test("refocusing a settled query reuses its results without another lookup", () => {
  const autocomplete$ = new Subject();
  const searchInput$ = new Subject();
  const searchFocus$ = new Subject();
  const searchBlur$ = new Subject();
  const sinks = main(makeSources({ autocomplete$, searchInput$, searchFocus$, searchBlur$ }));
  const states = [], queries = [];
  const stateSubscription = sinks.state.subscribe(state => states.push(state.autocomplete));
  const querySubscription = sinks.autocomplete.subscribe(query => queries.push(query));
  const result = { category: "assets", id: "asset:example", pathname: "/asset/example", asset: { name: "USD" } };

  searchInput$.next({ ownerTarget: { value: "USD" } });
  autocomplete$.next({ query: "USD", loading: false, results: [result] });
  const settledQueries = queries.length;
  searchBlur$.next({ relatedTarget: null, ownerTarget: { contains: () => false } });
  const statesBeforeFocus = states.length;
  searchFocus$.next({ ownerTarget: { value: "USD" } });

  assert.equal(queries.length, settledQueries, "blur and refocus keep the settled query");
  assert.equal(states[states.length - 1].loading, false);
  assert.deepEqual(states[states.length - 1].results, [result]);
  assert.equal(states.length, statesBeforeFocus + 1);
  stateSubscription.unsubscribe();
  querySubscription.unsubscribe();
});

test("blurring cancels a pending lookup", () => {
  const searchInput$ = new Subject();
  const searchBlur$ = new Subject();
  const queries = [];
  const subscription = main(makeSources({ searchInput$, searchBlur$ }))
    .autocomplete.subscribe(query => queries.push(query));

  searchInput$.next({ ownerTarget: { value: "USD" } });
  searchBlur$.next({ relatedTarget: null, ownerTarget: { contains: () => false } });

  assert.equal(queries[queries.length - 1], "");
  subscription.unsubscribe();
});

test("does not re-render for search events that leave the dropdown unchanged", () => {
  const searchInput$ = new Subject();
  const searchFocus$ = new Subject();
  const states = [];
  const subscription = main(makeSources({ searchInput$, searchFocus$ }))
    .state.subscribe(state => states.push(state));

  searchInput$.next({ ownerTarget: { value: "U" } });
  const count = states.length;
  searchInput$.next({ ownerTarget: { value: "8400" } });
  searchFocus$.next({ ownerTarget: { value: "8400" } });

  assert.equal(states.length, count);
  subscription.unsubscribe();
});

test("refocusing after a failed lookup retries it", () => {
  const autocomplete$ = new Subject();
  const searchInput$ = new Subject();
  const searchFocus$ = new Subject();
  const searchBlur$ = new Subject();
  const sinks = main(makeSources({ autocomplete$, searchInput$, searchFocus$, searchBlur$ }));
  const states = [];
  const subscription = sinks.state.subscribe(state => states.push(state.autocomplete));

  searchInput$.next({ ownerTarget: { value: "USD" } });
  autocomplete$.next({ query: "USD", loading: false, results: [], failed: true });
  searchBlur$.next({ relatedTarget: null, ownerTarget: { contains: () => false } });
  searchFocus$.next({ ownerTarget: { value: "USD" } });

  assert.equal(states[states.length - 1].loading, true);
  subscription.unsubscribe();
});

const highValueAssetBatchFrames = (requests) => [...new Set(requests
  .filter((request) => request.category.startsWith("high-value-asset-"))
  .map((request) => request.frame))];

const runPages = (pages, maxFrames) => {
  const scheduler = new TestScheduler(() => {});
  const page$ = new Subject();
  const requests = [];

  scheduler.maxFrames = maxFrames;
  main(makeSources({
    route: makeRouteDriver(() => page$)(empty$),
  }), pollingOptions(scheduler)).HTTP
    .subscribe((request) => requests.push({ ...request, frame: scheduler.frame }));
  for (const [frame, pathname] of pages) {
    scheduler.schedule(() => page$.next({ pathname, search: "", hash: "" }), frame);
  }
  scheduler.flush();
  return requests;
};

const hour = 60 * 60 * 1000;
const minute = 60 * 1000;

test("requests the most recently registered assets on the assets page", () => {
  const requests = runPages([[0, "/assets"]], 0);

  assert.deepEqual(
    requests.filter((request) => request.category === "recent-assets")
      .map(({ url, query }) => ({ url, query })),
    [{ url: "/api/assets/registry", query: { sort: "created_at_desc", limit: 10 } }],
  );
  assert.equal(requests.filter((request) => request.category === "assetlist").length, 0);
});

test("requests the full registry list on the all-assets page", () => {
  const requests = runPages([[0, "/assets/all"]], hour - 1);

  assert.deepEqual(
    requests.filter((request) => request.category === "assetlist")
      .map(({ query }) => query),
    [{ sort_field: "name", sort_dir: "asc", limit: 50, start_index: 0 }],
  );
  assert.equal(requests.filter((request) => request.category === "recent-assets").length, 0);
  assert.deepEqual(highValueAssetBatchFrames(requests), []);
});

test("refreshes high-value assets once per slow interval on a focused assets page", () => {
  const requests = runPages([[0, "/assets"]], hour - 1);
  const frames = highValueAssetBatchFrames(requests);

  assert.deepEqual(frames, [0, 1, 2, 3, 4, 5].map((n) => n * pollIntervalsMs.slow));
  for (const frame of frames) {
    assert.equal(
      highValueAssetRequestCount(requests, frame),
      highValueAssetDefinitions.length * 2,
    );
  }
});

test("reuses fresh high-value assets while browsing between asset pages", () => {
  const pages = [];
  for (let n = 0; n < 60; n++) {
    pages.push([n * minute, n % 2 ? "/assets/all" : "/assets"]);
  }
  const frames = highValueAssetBatchFrames(runPages(pages, hour - 1));

  assert.deepEqual(frames, [0, 10, 20, 30, 40, 50].map((n) => n * minute));
});

test("reuses dashboard high-value assets on the assets page until they expire", () => {
  const frames = highValueAssetBatchFrames(runPages([
    [0, "/"],
    [2 * minute, "/assets"],
  ], 15 * minute));

  assert.deepEqual(frames, [0, pollIntervalsMs.slow]);
});

test("redirects old assets list links to the all-assets page with their parameters", () => {
  const page$ = new Subject();
  const requests = [];
  const navigations = [];
  const sinks = main(makeSources({
    route: makeRouteDriver(() => page$)(empty$),
  }));

  sinks.HTTP.subscribe((request) => requests.push(request));
  sinks.route.subscribe((navigation) => navigations.push(navigation));
  page$.next({ pathname: "/assets", search: "?sort_field=ticker&start_index=50", hash: "" });

  assert.deepEqual(navigations, [{
    type: "replace",
    pathname: "/assets/all",
    search: "sort_field=ticker&start_index=50",
  }]);
  assert.equal(requests.filter((request) =>
    request.category === "recent-assets" ||
    request.category.startsWith("high-value-asset-")).length, 0);

  page$.next({ pathname: "/assets/all", search: "?sort_field=ticker&start_index=50", hash: "" });
  assert.deepEqual(
    requests.filter((request) => request.category === "assetlist").map(({ query }) => query),
    [{ sort_field: "ticker", sort_dir: "asc", limit: 50, start_index: 50 }],
  );
});

test("keeps the assets overview for links without list parameters", () => {
  const page$ = new Subject();
  const navigations = [];
  const sinks = main(makeSources({
    route: makeRouteDriver(() => page$)(empty$),
  }));

  sinks.route.subscribe((navigation) => navigations.push(navigation));
  page$.next({ pathname: "/assets", search: "?lang=en", hash: "" });

  assert.deepEqual(navigations, []);
});
