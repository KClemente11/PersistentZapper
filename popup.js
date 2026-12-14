"use strict";
const U = ZapperUI;
let currentHost = "";
let tabId;
let currentState = ZapperRules.emptyState();
const pick = document.getElementById("pick");
const enabled = document.getElementById("enabled");
const undo = document.getElementById("undo");

function render(state) {
  currentState = state;
  const rules = state.rules.filter(rule => rule.hostname === currentHost);
  enabled.checked = !state.pausedHosts.includes(currentHost);
  enabled.disabled = !currentHost;
  undo.disabled = !rules.length;
  document.getElementById("count").textContent = `${rules.length} filter${rules.length === 1 ? "" : "s"}`;
  const list = document.getElementById("rules");
  list.replaceChildren(...rules.toReversed().map(rule => U.ruleRow(rule)));
  if (!rules.length) U.empty(list, "Nothing hidden here yet. Pick an element to save your first filter.");
}

pick.addEventListener("click", async () => {
  pick.disabled = true;
  try { await U.send({ type: "START_PICKER", tabId }); window.close(); }
  catch (error) { U.status(error.message, true); pick.disabled = false; }
});
enabled.addEventListener("change", async () => {
  enabled.disabled = true;
  try {
    const result = await U.send({ type: "TOGGLE_SITE", hostname: currentHost });
    render(result.state);
    U.status(result.state.pausedHosts.includes(currentHost) ? "Paused on this site. Your filters are kept." : "Saved filters are active again.");
  } catch (error) { render(currentState); U.status(error.message, true); }
});
undo.addEventListener("click", async () => {
  undo.disabled = true;
  try { render((await U.send({ type: "UNDO_SITE", hostname: currentHost })).state); U.status("Last site filter removed."); }
  catch (error) { render(currentState); U.status(error.message, true); }
});
document.getElementById("manage").addEventListener("click", () => chrome.runtime.openOptionsPage());
chrome.storage.onChanged.addListener((changes, area) => { if (area === "local" && changes.state) render(ZapperRules.readState(changes.state.newValue)); });

(async () => {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const url = new URL(tab?.url || "about:blank");
    tabId = tab?.id;
    if (/^https?:$/.test(url.protocol) && !["chromewebstore.google.com", "microsoftedge.microsoft.com"].includes(url.hostname)) {
      currentHost = url.hostname;
      document.getElementById("hostname").textContent = currentHost;
      pick.disabled = false;
    } else {
      document.getElementById("hostname").textContent = "Protected browser page";
      U.status("Open an http(s) website to hide its elements.");
    }
    render((await U.send({ type: "GET_STATE" })).state);
  } catch (error) { U.status(error.message, true); }
})();
