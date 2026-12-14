"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const R = require("../lib/rules.js");

test("hostname matching is exact and pausing keeps saved filters", () => {
  const state = R.emptyState();
  R.addRule(state, { hostname: "example.com", selector: ".ad" });
  assert.equal(R.activeRules(state, "example.com").length, 1);
  assert.equal(R.activeRules(state, "sub.example.com").length, 0);
  assert.equal(R.activeRules(state, "notexample.com").length, 0);
  state.pausedHosts.push("example.com");
  assert.equal(R.activeRules(state, "example.com").length, 0);
  assert.equal(state.rules.length, 1);
});

test("deduplication re-enables existing filters without changing their IDs", () => {
  const state = R.emptyState();
  const first = R.addRule(state, { hostname: "example.com", selector: ".ad" });
  first.enabled = false;
  const second = R.addRule(state, { hostname: "example.com", selector: ".ad" });
  assert.equal(second.id, first.id);
  assert.equal(second.enabled, true);
  assert.equal(state.rules.length, 1);
});

test("rejects host patterns, URLs, ports, and CSS declaration injection", () => {
  for (const host of ["*.example.com", "https://example.com", "example.com/path", "example.com:8080", "a@example.com", ""]) assert.throws(() => R.hostname(host));
  assert.equal(R.hostname(" EXAMPLE.COM "), "example.com");
  assert.equal(R.hostname("[::1]"), "[::1]");
  for (const css of [".ad {} body {color:red}", ".ad;body", "/*x*/.ad", ".ad\nbody", "", "a".repeat(4097)]) assert.throws(() => R.selector(css));
  assert.equal(R.selector('section:has(> .ad):not([role="main"])'), 'section:has(> .ad):not([role="main"])');
});

test("JSON backup preserves disabled filters and paused sites", () => {
  const state = R.emptyState();
  R.addRule(state, { hostname: "example.com", selector: "#promo", enabled: false });
  state.pausedHosts.push("example.com");
  const imported = R.parseImport(JSON.stringify(state));
  const destination = R.emptyState();
  assert.equal(R.mergeImport(destination, imported), 1);
  assert.equal(destination.rules[0].enabled, false);
  assert.deepEqual(destination.pausedHosts, ["example.com"]);
  assert.equal(R.parseImport(JSON.stringify(R.emptyState())).rules.length, 0);
});

test("cosmetic imports handle comments and reject network/procedural filter formats", () => {
  const imported = R.parseImport('! A comment\r\nexample.com##.ad\r\n\nexample.net##section:has(.promo)');
  assert.equal(imported.rules.length, 2);
  assert.equal(imported.rules[1].selector, "section:has(.promo)");
  for (const text of ["||example.com^", "##.ad", "example.com,example.net##.ad", "{bad", "! comments only", '{"version":2,"rules":[]}', "x".repeat(2_000_001)]) assert.throws(() => R.parseImport(text));
});

test("merging imports keeps existing duplicates and rule enable state", () => {
  const state = R.emptyState();
  R.addRule(state, { hostname: "example.com", selector: ".ad", enabled: false });
  const imported = R.parseImport("example.com##.ad\nexample.com##.banner\nexample.com##.banner");
  assert.equal(R.mergeImport(state, imported), 1);
  assert.equal(state.rules.length, 2);
  assert.equal(state.rules[0].enabled, false);
});

test("invalid imports are rejected before any rule is merged", () => {
  const state = R.emptyState();
  assert.throws(() => R.mergeImport(state, R.parseImport("example.com##.ad\nexample.com##.x{display:block}")));
  assert.deepEqual(state, R.emptyState());
});

test("generated CSS isolates selectors and uses important declarations", () => {
  const state = R.emptyState();
  R.addRule(state, { hostname: "example.com", selector: ".ad" });
  R.addRule(state, { hostname: "example.com", selector: "#promo" });
  assert.equal(R.cssFor(state.rules), ".ad { display: none !important; }\n#promo { display: none !important; }");
});

test("enforces the rule cap without writing beyond it", () => {
  const state = R.emptyState();
  state.rules = Array.from({ length: R.MAX_RULES }, (_, i) => ({ id: String(i), hostname: "example.com", selector: `.rule-${i}`, enabled: true }));
  assert.throws(() => R.addRule(state, { hostname: "example.com", selector: ".new" }));
  assert.equal(state.rules.length, R.MAX_RULES);
});
