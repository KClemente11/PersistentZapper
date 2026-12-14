(function (root) {
  "use strict";
  const MAX_RULES = 5000;
  function hostname(value) {
    const input = String(value ?? "").trim().toLowerCase();
    if (!/^(?:[a-z0-9_.-]+|\[[0-9a-f:.]+\])$/.test(input)) throw new Error("Enter an exact hostname, such as example.com (no URL or wildcard).");
    let url;
    try { url = new URL(`https://${input}`); } catch { throw new Error("Invalid hostname."); }
    if (url.port || url.hostname !== input || url.username || url.password) throw new Error("Use a hostname without a port or path.");
    return input;
  }
  function selector(value) {
    const result = String(value ?? "").trim();
    if (!result || result.length > 4096 || /[{};\u0000\r\n]/.test(result) || result.includes("/*") || result.includes("*/")) {
      throw new Error("Enter a CSS selector, up to 4,096 characters, without CSS declarations or comments.");
    }
    return result;
  }
  function emptyState() { return { version: 1, rules: [], pausedHosts: [] }; }
  function readState(value) {
    if (!value || value.version !== 1 || !Array.isArray(value.rules)) return emptyState();
    return { version: 1, rules: value.rules, pausedHosts: Array.isArray(value.pausedHosts) ? value.pausedHosts : [] };
  }
  function activeRules(state, host) {
    return state.pausedHosts.includes(host) ? [] : state.rules.filter(rule => rule.hostname === host && rule.enabled);
  }
  function cssFor(rules) {
    return rules.map(rule => `${selector(rule.selector)} { display: none !important; }`).join("\n");
  }
  function makeRule(input) {
    return { id: crypto.randomUUID(), hostname: hostname(input.hostname), selector: selector(input.selector), enabled: input.enabled !== false, createdAt: Date.now() };
  }
  function addRule(state, input) {
    const candidate = makeRule(input);
    const existing = state.rules.find(rule => rule.hostname === candidate.hostname && rule.selector === candidate.selector);
    if (existing) { existing.enabled = true; return existing; }
    if (state.rules.length >= MAX_RULES) throw new Error(`The filter limit is ${MAX_RULES.toLocaleString()} rules. Export or delete some rules first.`);
    state.rules.push(candidate);
    return candidate;
  }
  function parseImport(text) {
    if (typeof text !== "string" || text.length > 2_000_000) throw new Error("Import must be text smaller than 2 MB.");
    const trimmed = text.trim();
    if (!trimmed) throw new Error("The import is empty.");
    let rules;
    const jsonBackup = trimmed.startsWith("{");
    let pausedHosts = [];
    if (jsonBackup) {
      let data;
      try { data = JSON.parse(trimmed); } catch { throw new Error("The JSON backup is invalid."); }
      if (data.version !== 1 || !Array.isArray(data.rules)) throw new Error("This is not a Persistent Element Zapper v1 backup.");
      rules = data.rules;
      if (data.pausedHosts !== undefined && !Array.isArray(data.pausedHosts)) throw new Error("Invalid paused sites list.");
      pausedHosts = (data.pausedHosts || []).map(hostname);
    } else {
      rules = [];
      for (const [index, raw] of trimmed.split(/\r?\n/).entries()) {
        const line = raw.trim();
        if (!line || line.startsWith("!")) continue;
        const divider = line.indexOf("##");
        if (divider < 1) throw new Error(`Line ${index + 1}: expected hostname##CSS-selector.`);
        rules.push({ hostname: line.slice(0, divider), selector: line.slice(divider + 2) });
      }
    }
    if ((!jsonBackup && !rules.length) || rules.length > MAX_RULES) throw new Error(`Import up to ${MAX_RULES.toLocaleString()} rules (text lists must contain at least one filter).`);
    return { rules: rules.map(makeRule), pausedHosts: [...new Set(pausedHosts)] };
  }
  function mergeImport(state, imported) {
    let added = 0;
    for (const candidate of imported.rules) {
      const existing = state.rules.find(rule => rule.hostname === candidate.hostname && rule.selector === candidate.selector);
      if (!existing) {
        if (state.rules.length >= MAX_RULES) throw new Error("Import would exceed the 5,000-rule limit. Nothing was imported.");
        state.rules.push(candidate);
        added++;
      }
    }
    state.pausedHosts = [...new Set([...state.pausedHosts, ...imported.pausedHosts])];
    return added;
  }
  const api = { MAX_RULES, hostname, selector, emptyState, readState, activeRules, cssFor, makeRule, addRule, parseImport, mergeImport };
  root.ZapperRules = Object.freeze(api);
  if (typeof module !== "undefined") module.exports = api;
})(globalThis);
