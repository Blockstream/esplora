const test = require("node:test");
const assert = require("node:assert/strict");
const render = require("snabbdom-to-html");

const assetView = require("../client/src/views/asset").default;
const t = require("../client/src/l10n").default.en;

const issuerPubkey = `02${"a".repeat(64)}`;
const initialIssuerPubkey = `03${"b".repeat(64)}`;

const makeAsset = (overrides = {}) => ({
  asset_id: "c".repeat(64),
  issuance_txin: { txid: "d".repeat(64), vin: 0 },
  name: "Example asset",
  precision: 0,
  chain_stats: {},
  mempool_stats: {},
  contract: {
    version: 1,
    name: "Example asset",
    precision: 0,
    entity: { domain: "example.com" },
    // Distinct keys catch selecting the wrong field by property presence alone.
    issuer_pubkey: issuerPubkey,
    initial_issuer_pubkey: initialIssuerPubkey,
  },
  ...overrides,
});

const viewAsset = (asset) => assetView({
  asset,
  assetTxs: [],
  goAsset: { last_txids: [], est_chain_seen_count: 0 },
  page: { pathname: `/asset/${asset.asset_id}`, query: {} },
  t,
});

const findVNode = (vnode, predicate) => {
  if (!vnode) return null;
  if (predicate(vnode)) return vnode;
  for (const child of vnode.children || []) {
    const match = findVNode(child, predicate);
    if (match) return match;
  }
  return null;
};

const hasClass = (vnode, className) => vnode.data && vnode.data.props &&
  (vnode.data.props.className || "").split(/\s+/).includes(className);

for (const version of [0, 1, 2]) {
  test(`renders and copies the correct contract issuer key for version ${version}`, () => {
    const asset = makeAsset();
    asset.contract.version = version;
    const contract = findVNode(viewAsset(asset), vnode => hasClass(vnode, "asset-contract-table"));
    assert.ok(contract);

    const label = version === 2 ? "INITIAL ISSUER PUBKEY" : "ISSUER PUBKEY";
    const expected = version === 2 ? initialIssuerPubkey : issuerPubkey;
    const other = version === 2 ? issuerPubkey : initialIssuerPubkey;
    const html = render(contract);
    const shortKey = key => `${key.slice(0, 10)}...${key.slice(-10)}`;
    assert.ok(html.includes(`>${label}</p>`));
    assert.ok(html.includes(shortKey(expected)));
    assert.ok(!html.includes(shortKey(other)));
    assert.ok(!html.includes(other));

    const copy = findVNode(contract, vnode => vnode.data && vnode.data.attrs &&
      vnode.data.attrs["aria-label"] === `Copy ${label.toLowerCase()}`);
    assert.ok(copy);
    assert.equal(copy.data.dataset.clipboardCopy, expected);
  });
}

test("does not substitute a legacy issuer key when a v2 contract's initial key is missing", () => {
  const asset = makeAsset();
  asset.contract.version = 2;
  delete asset.contract.initial_issuer_pubkey;
  const contract = findVNode(viewAsset(asset), vnode => hasClass(vnode, "asset-contract-table"));
  const html = render(contract);

  assert.match(html, /INITIAL ISSUER PUBKEY[\s\S]*?N\/A/);
  assert.ok(!html.includes(issuerPubkey));
  assert.doesNotMatch(html, /Copy initial issuer pubkey/);
});

test("renders the asset image URL supplied by the registry response", () => {
  const href = "https://registry.example.com/v2/assets/icon.png";
  const vnode = viewAsset(makeAsset({ registry: { icon: { href } } }));
  const icon = findVNode(vnode, node => hasClass(node, "asset-icon-container"));
  assert.ok(icon);
  const image = findVNode(icon, node => node.sel === "img");

  assert.ok(image);
  assert.equal(image.data.props.src, href);
});

test("renders the default asset icon when the response has no image", () => {
  const icon = findVNode(viewAsset(makeAsset()), vnode => hasClass(vnode, "asset-icon-container"));

  assert.ok(icon);
  assert.equal(findVNode(icon, vnode => vnode.sel === "img"), null);
  assert.ok(findVNode(icon, vnode => vnode.sel === "svg"));
  assert.equal(icon.data.attrs["aria-busy"], "false");
});

for (const [version, source, registryVersion, migrated] of [
  [0, "registry_registration", "1", false],
  [0, "migrated_legacy_record", "2", true],
  [1, "registry_registration", "2", false],
  [2, "contract", "2", false],
]) {
  test(`shows registry, metadata, and annotations panels for contract ${version} with source ${source}`, () => {
    const asset = makeAsset({ registry: {
      initial_issuer_pubkey_source: source,
      mutable: { custom: {}, category_tags: ["hidden tag"] },
      admin: {
        asset_type: null,
        asset_class: null,
        featured: false,
        malicious: false,
        delisted: false,
        admin_notes: null,
        last_admin_action: { action: "update_admin_annotations", field: "featured", admin_id: "admin-1", timestamp: "2026-08-17T15:35:14Z" },
      },
    } });
    asset.contract.version = version;
    const view = viewAsset(asset);
    const summary = findVNode(view, node => hasClass(node, "asset-table-stats"));
    const contractNode = findVNode(view, node => hasClass(node, "asset-contract-table"));
    const metadataNode = findVNode(view, node => hasClass(node, "asset-issuer-metadata"));
    const annotationsNode = findVNode(view, node => hasClass(node, "asset-annotations"));
    const contract = render(contractNode);
    const metadata = render(metadataNode);
    const annotations = render(annotationsNode);

    assert.ok(render(summary.children[0]).includes(`>REGISTRY VERSION</div><div class="info-stat-value">${registryVersion}<`));
    assert.equal(contract.includes(">Migrated<"), migrated);
    assert.ok(metadataNode);
    assert.ok(annotationsNode);

    for (const panel of [contractNode, metadataNode, annotationsNode]) {
      const heading = findVNode(panel, node => hasClass(node, "table-header-title"));
      assert.equal(heading.sel, "h2");
    }

    assert.match(metadata, /The issuer hasn&#39;t added any information yet\.|The issuer hasn't added any information yet\./);
    assert.match(metadata, /Issuers can add details such as a website, ISIN or maturity in the asset registry\./);
    assert.ok(metadata.includes('href="https://docs.liquid.net/docs/asset-registry-v2-issuer-api#set-a-custom-field"'));
    assert.match(metadata, /How to add/);
    assert.doesNotMatch(metadata, /hidden tag/);

    assert.match(annotations, /Blockstream Annotations/);
    assert.match(annotations, /Blockstream hasn&#39;t annotated this asset\.|Blockstream hasn't annotated this asset\./);
    assert.doesNotMatch(annotations, /admin-1/);
  });
}

test("renders issuer keys and JSON values, including falsy values", () => {
  const custom = { Maturity: "Jan_20_2027", count: 0, enabled: false, nested: [1, 2], nullable: null, empty: "" };
  const view = viewAsset(makeAsset({ registry: { mutable: { custom } } }));
  const html = render(findVNode(view, node => hasClass(node, "asset-issuer-metadata")));
  for (const [key, value] of Object.entries(custom)) {
    assert.ok(html.includes(`>${key}</dt>`));
    const expected = (typeof value === "string" && value !== "" ? value : JSON.stringify(value))
      .replace(/"/g, "&quot;");
    assert.ok(html.includes(`>${expected}</dd>`));
  }
});

test("renders Blockstream annotations from registry admin fields", () => {
  const view = viewAsset(makeAsset({
    registry: {
      mutable: { custom: {} },
      admin: {
        asset_type: "CLOSED_END_FUND",
        asset_class: "US Treasury Debt",
        featured: true,
        delisted: true,
        malicious: true,
        admin_notes: "Manual review complete.",
      },
    },
  }));
  const html = render(findVNode(view, node => hasClass(node, "asset-annotations")));
  assert.ok(html.includes(">ASSET TYPE</dt>"));
  assert.ok(html.includes(">Closed-End Fund</dd>"));
  assert.ok(html.includes(">ASSET CLASS</dt>"));
  assert.ok(html.includes(">US Treasury Debt</dd>"));
  assert.ok(html.includes(">FEATURED</dt>"));
  assert.ok(html.includes(">DELISTED</dt>"));
  assert.ok(html.includes(">MALICIOUS</dt>"));
  assert.ok(html.includes(">ADMIN NOTES</dt>"));
  assert.ok(html.includes(">Manual review complete.</dd>"));
});

test("handles missing registry metadata and annotations gracefully", () => {
  const view = viewAsset(makeAsset());
  const summary = findVNode(view, node => hasClass(node, "asset-table-stats"));
  assert.ok(render(summary.children[0]).includes(">REGISTRY VERSION</div><div class=\"info-stat-value\">N/A<"));
  assert.match(render(findVNode(view, node => hasClass(node, "asset-issuer-metadata"))), /Custom metadata is unavailable\./);
  assert.match(render(findVNode(view, node => hasClass(node, "asset-annotations"))), /Blockstream annotations are unavailable\./);
});
