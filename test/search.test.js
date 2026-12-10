const test = require("node:test");
const assert = require("node:assert/strict");

const { default: searchView } = require("../client/src/views/search");

test("labels the search shortcut as a key combination", () => {
  const view = searchView({ t: ([message]) => message });
  const hotkey = view.children[0].children.find(
    (child) => child.data.props.className === "search-focus-hotkey",
  );

  assert.equal(hotkey.text, "Ctrl+K");
});
