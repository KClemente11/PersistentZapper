"use strict";
importScripts("lib/rules.js");
const R = ZapperRules;
let queue = Promise.resolve();

async function state() {
  return R.readState((await chrome.storage.local.get("state")).state);
}

function privileged(sender) {
  return sender.url?.startsWith(chrome.runtime.getURL(""));
}

async function dispatch(message, sender) {
  if (sender.id !== chrome.runtime.id) throw new Error("Unrecognized sender.");
  if (message.type === "RECORD_BLOCKS") {
    if (!sender.tab || !sender.documentId || privileged(sender) || !/^https?:/.test(sender.url || "")) throw new Error("Missing page context.");
    if (!Number.isSafeInteger(message.count) || message.count < 1) throw new Error("Invalid block count.");
    const stored = (await chrome.storage.local.get("lifetimeBlocks")).lifetimeBlocks;
    const previous = Number.isSafeInteger(stored) && stored >= 0 ? stored : 0;
    const lifetimeBlocks = Math.min(Number.MAX_SAFE_INTEGER, previous + message.count);
    await chrome.storage.local.set({ lifetimeBlocks });
    return { lifetimeBlocks };
  }
  if (message.type === "GET_STATE") return { state: await state() };
  if (message.type === "APPLY_CSS") {
    if (!sender.tab || !sender.documentId) throw new Error("Missing page context.");
    const host = new URL(sender.url).hostname;
    const current = await state();
    const expected = R.cssFor(R.activeRules(current, host));
    // Only insert CSS generated from the stored rules, never arbitrary page CSS.
    if (message.css !== expected) return { stale: true };
    const target = { tabId: sender.tab.id, documentIds: [sender.documentId] };
    if (expected) await chrome.scripting.insertCSS({ target, css: expected, origin: "USER" });
    if (typeof message.previous === "string" && message.previous && message.previous !== expected) {
      await chrome.scripting.removeCSS({ target, css: message.previous, origin: "USER" });
    }
    return {};
  }
  if (message.type === "START_PICKER") {
    if (!privileged(sender)) throw new Error("Open the extension to start picking.");
    await startPicker(message.tabId);
    return {};
  }
  const current = await state();
  let result = {};
  if (message.type === "ADD_RULE") {
    if (!privileged(sender) && (!sender.tab || new URL(sender.url).hostname !== message.hostname)) throw new Error("Rules must belong to the current site.");
    const existing = current.rules.find(rule => rule.hostname === message.hostname && rule.selector === message.selector);
    result.undo = { previousEnabled: existing?.enabled ?? null, paused: current.pausedHosts.includes(message.hostname) };
    result.rule = R.addRule(current, message);
    result.undo.id = result.rule.id;
    if (message.resume) current.pausedHosts = current.pausedHosts.filter(host => host !== result.rule.hostname);
  } else if (message.type === "UNDO_PICK") {
    if (!sender.tab) throw new Error("Missing page context.");
    const host = new URL(sender.url).hostname;
    const rule = current.rules.find(rule => rule.id === message.undo?.id && rule.hostname === host);
    if (rule) {
      if (typeof message.undo.previousEnabled === "boolean") rule.enabled = message.undo.previousEnabled;
      else current.rules = current.rules.filter(item => item.id !== rule.id);
    }
    if (message.undo?.paused && !current.pausedHosts.includes(host)) current.pausedHosts.push(host);
  } else {
    if (!privileged(sender)) throw new Error("Use the extension to manage filters.");
    switch (message.type) {
      case "DELETE_RULE": current.rules = current.rules.filter(rule => rule.id !== message.id); break;
      case "TOGGLE_RULE": {
        const rule = current.rules.find(rule => rule.id === message.id);
        if (!rule) throw new Error("This rule no longer exists.");
        rule.enabled = !rule.enabled;
        break;
      }
      case "EDIT_RULE": {
        const rule = current.rules.find(rule => rule.id === message.id);
        if (!rule) throw new Error("This rule no longer exists.");
        const update = R.makeRule(message);
        if (current.rules.some(other => other.id !== rule.id && other.hostname === update.hostname && other.selector === update.selector)) throw new Error("That filter already exists.");
        Object.assign(rule, { hostname: update.hostname, selector: update.selector });
        break;
      }
      case "TOGGLE_SITE": {
        const host = R.hostname(message.hostname);
        current.pausedHosts = current.pausedHosts.includes(host) ? current.pausedHosts.filter(item => item !== host) : [...current.pausedHosts, host];
        break;
      }
      case "UNDO_SITE": {
        const host = R.hostname(message.hostname);
        const rule = current.rules.findLast(rule => rule.hostname === host);
        if (rule) current.rules = current.rules.filter(item => item.id !== rule.id);
        break;
      }
      case "IMPORT": result.added = R.mergeImport(current, R.parseImport(message.text)); break;
      default: throw new Error("Unknown action.");
    }
  }
  await chrome.storage.local.set({ state: current });
  return { ...result, state: current };
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  // Serialize read-modify-write operations from every tab and the filter editor.
  const operation = queue.then(() => dispatch(message, sender));
  queue = operation.catch(() => {});
  operation.then(result => respond({ ok: true, ...result }), error => respond({ ok: false, error: error.message }));
  return true;
});

async function startPicker(tabId) {
  if (!Number.isInteger(tabId)) throw new Error("No active tab.");
  try {
    await chrome.tabs.sendMessage(tabId, { type: "TOGGLE_PICKER" }, { frameId: 0 });
  } catch {
    // Supports tabs that were already open when the extension was installed.
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: ["lib/rules.js", "lib/selector.js", "content.js"] });
      await chrome.tabs.sendMessage(tabId, { type: "TOGGLE_PICKER" }, { frameId: 0 });
    } catch { throw new Error("This page cannot be edited. Open a normal http(s) web page; browser pages and extension stores are protected."); }
  }
}

chrome.commands.onCommand.addListener(async command => {
  if (command !== "start-picker") return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  try { await startPicker(tab?.id); } catch (error) { console.info(error.message); }
});
