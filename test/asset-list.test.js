const test = require("node:test");
const assert = require("node:assert/strict");

process.env.IS_ELEMENTS = "1";

const { parseAssetListQuery } = require("../client/src/app");
const {
  MAX_PAGINATION_PAGES,
  computePagination,
} = require("../client/src/views/asset-list");

test("parseAssetListQuery defaults when all params are missing", () => {
  assert.deepEqual(parseAssetListQuery({}), {
    start_index: 0,
    sort_field: "name",
    sort_dir: "asc",
    limit: 50,
  });
});

test("parseAssetListQuery accepts valid integer limit and start_index", () => {
  const parsed = parseAssetListQuery({ start_index: "25", limit: "25" });
  assert.equal(parsed.start_index, 25);
  assert.equal(parsed.limit, 25);
});

test("parseAssetListQuery clamps limit to 1..100", () => {
  assert.equal(parseAssetListQuery({ limit: "0" }).limit, 1);
  assert.equal(parseAssetListQuery({ limit: "500" }).limit, 100);
  assert.equal(parseAssetListQuery({ limit: "100" }).limit, 100);
  assert.equal(parseAssetListQuery({ limit: "1" }).limit, 1);
});

test("parseAssetListQuery rejects scientific-notation limit that would OOM", () => {
  // The attack vector: +"1e-9" is truthy (1e-9), so `|| 50` wouldn't catch it,
  // and Math.ceil(total / 1e-9) explodes computePagination.
  assert.equal(parseAssetListQuery({ limit: "1e-9" }).limit, 50);
  assert.equal(parseAssetListQuery({ limit: "1e-308" }).limit, 50);
  assert.equal(parseAssetListQuery({ limit: "1e10" }).limit, 50);
});

test("parseAssetListQuery rejects non-integer, negative, and garbage limit", () => {
  assert.equal(parseAssetListQuery({ limit: "-5" }).limit, 50);
  assert.equal(parseAssetListQuery({ limit: "3.14" }).limit, 50);
  assert.equal(parseAssetListQuery({ limit: "abc" }).limit, 50);
  assert.equal(parseAssetListQuery({ limit: "" }).limit, 50);
});

test("parseAssetListQuery rejects non-integer, negative, and garbage start_index", () => {
  assert.equal(parseAssetListQuery({ start_index: "-1" }).start_index, 0);
  assert.equal(parseAssetListQuery({ start_index: "1e-9" }).start_index, 0);
  assert.equal(parseAssetListQuery({ start_index: "xyz" }).start_index, 0);
});

test("parseAssetListQuery falls back to 0 when start_index exceeds safe integer range", () => {
  // `/^\d+$/` lets through arbitrarily long digit strings. `+"9".repeat(400)`
  // is Infinity; anything above 2^53 silently rounds. Either confuses the API.
  assert.equal(parseAssetListQuery({ start_index: "9".repeat(400) }).start_index, 0);
  assert.equal(parseAssetListQuery({ start_index: String(Number.MAX_SAFE_INTEGER + 1) }).start_index, 0);
});

test("parseAssetListQuery passes sort_field and sort_dir through when present", () => {
  const parsed = parseAssetListQuery({ sort_field: "ticker", sort_dir: "desc" });
  assert.equal(parsed.sort_field, "ticker");
  assert.equal(parsed.sort_dir, "desc");
});

test("computePagination caps pageRanges to defend against hostile total", () => {
  // Even if the server returns a huge total, the synchronous dropdown loop
  // must not allocate unbounded objects. totalPage itself stays accurate so
  // the Next button and visible-page window stay consistent with reality.
  const pagination = computePagination(Number.MAX_SAFE_INTEGER, 0, 50, "");
  assert.equal(pagination.pageRanges.length, MAX_PAGINATION_PAGES);
  assert.ok(pagination.totalPage > MAX_PAGINATION_PAGES);
});

test("computePagination keeps the current page visible beyond MAX_PAGINATION_PAGES", () => {
  // Regression: previously totalPage was clamped, so on page 1,001 the visible
  // page buttons collapsed back to 996–1000 and the current page vanished.
  const limit = 50;
  const page = MAX_PAGINATION_PAGES + 1;
  const startIndex = (page - 1) * limit;
  const pagination = computePagination(startIndex + limit * 10, startIndex, limit, "");
  assert.equal(pagination.curPage, page);
  assert.ok(pagination.visiblePages.includes(page));
});

test("computePagination falls back to a safe limit when given zero", () => {
  // Defense in depth: if parseAssetListQuery were ever bypassed, limit=0 still
  // must not produce totalPage=Infinity.
  const pagination = computePagination(100, 0, 0, "");
  assert.ok(Number.isFinite(pagination.totalPage));
  assert.ok(pagination.totalPage <= MAX_PAGINATION_PAGES);
});

test("computePagination produces the expected shape on a normal page", () => {
  const pagination = computePagination(243, 50, 50, "assets?");
  assert.equal(pagination.total, 243);
  assert.equal(pagination.totalPage, 5);
  assert.equal(pagination.curPage, 2);
  assert.equal(pagination.pageRanges.length, 5);
  assert.deepEqual(pagination.pageRanges[0], { pageStartIndex: 0, start: 1, end: 50 });
  assert.deepEqual(pagination.pageRanges[4], { pageStartIndex: 200, start: 201, end: 243 });
});
