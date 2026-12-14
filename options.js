"use strict";
const U = ZapperUI;
let currentState = ZapperRules.emptyState();
let editingId = null;
const hostInput = document.getElementById("host");
const selectorInput = document.getElementById("selector");
const form = document.getElementById("editor");

function resetEditor() {
  editingId = null;
  form.reset();
  document.getElementById("editor-heading").textContent = "Add a filter";
  document.getElementById("cancel").hidden = true;
}
function edit(rule) {
  editingId = rule.id;
  hostInput.value = rule.hostname;
  selectorInput.value = rule.selector;
  document.getElementById("editor-heading").textContent = "Edit filter";
  document.getElementById("cancel").hidden = false;
  selectorInput.focus();
}
function render(state = currentState) {
  currentState = state;
  document.getElementById("count").textContent = `${state.rules.length} saved · ${state.rules.filter(rule => rule.enabled).length} enabled`;
  const search = document.getElementById("search").value.trim().toLowerCase();
  const matches = state.rules.toReversed().filter(rule => `${rule.hostname}##${rule.selector}`.toLowerCase().includes(search));
  const list = document.getElementById("rules");
  list.replaceChildren(...matches.map(rule => U.ruleRow(rule, edit)));
  if (!matches.length) U.empty(list, search ? "No filters match your search." : "Your list is clear. Pick an element on a website, or add a CSS filter here.");
  const paused = document.getElementById("paused");
  paused.replaceChildren();
  document.getElementById("paused-card").hidden = !state.pausedHosts.length;
  for (const hostname of state.pausedHosts) {
    const row = document.createElement("div"); row.className = "row spread";
    const label = document.createElement("span"); label.className = "paused-host"; label.textContent = hostname;
    const button = document.createElement("button"); button.className = "small"; button.textContent = "Resume";
    button.addEventListener("click", async () => {
      try { await U.send({ type: "TOGGLE_SITE", hostname }); U.status(`Resumed ${hostname}.`); }
      catch (error) { U.status(error.message, true); }
    });
    row.append(label, button); paused.append(row);
  }
}
form.addEventListener("submit", async event => {
  event.preventDefault();
  const save = document.getElementById("save");
  save.disabled = true;
  try {
    const hostname = ZapperRules.hostname(hostInput.value);
    const selector = U.validateSelector(selectorInput.value);
    const result = await U.send({ type: editingId ? "EDIT_RULE" : "ADD_RULE", id: editingId, hostname, selector });
    render(result.state);
    resetEditor();
    U.status("Filter saved. Matching elements are hidden in open pages.");
  } catch (error) { U.status(error.message, true); }
  finally { save.disabled = false; }
});
document.getElementById("cancel").addEventListener("click", resetEditor);
document.getElementById("search").addEventListener("input", () => render());

function download(text, filename, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url; link.download = filename; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
document.getElementById("export").addEventListener("click", () => {
  download(JSON.stringify(currentState, null, 2) + "\n", "persistent-element-zapper-backup.json", "application/json");
  U.status("JSON backup exported.");
});
document.getElementById("export-text").addEventListener("click", () => {
  const lines = currentState.rules.filter(rule => rule.enabled).map(rule => `${rule.hostname}##${rule.selector}`);
  download(["! Persistent Element Zapper — enabled cosmetic filters (exact hostnames)", ...lines, ""].join("\n"), "persistent-element-zapper-filters.txt", "text/plain");
  U.status("Enabled filters exported. Use JSON to preserve disabled filters and paused sites.");
});
async function importText(text) {
  try {
    const imported = ZapperRules.parseImport(text);
    for (const rule of imported.rules) U.validateSelector(rule.selector);
    const result = await U.send({ type: "IMPORT", text });
    render(result.state);
    U.status(`Imported ${result.added} new filter${result.added === 1 ? "" : "s"}. Existing duplicates were kept.`);
    return true;
  } catch (error) { U.status(error.message, true); return false; }
}
document.getElementById("import").addEventListener("click", async () => {
  const button = document.getElementById("import"); button.disabled = true;
  try { if (await importText(document.getElementById("import-text").value)) document.getElementById("import-text").value = ""; }
  finally { button.disabled = false; }
});
document.getElementById("file").addEventListener("change", async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    if (file.size > 2_000_000) throw new Error("Choose a file smaller than 2 MB.");
    await importText(await file.text());
  } catch (error) { U.status(error.message, true); }
  finally { event.target.value = ""; }
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.state) render(ZapperRules.readState(changes.state.newValue));
});
void U.send({ type: "GET_STATE" }).then(result => render(result.state)).catch(error => U.status(error.message, true));
