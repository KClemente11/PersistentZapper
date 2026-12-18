"use strict";
globalThis.ZapperUI = {
  async send(message) {
    const response = await chrome.runtime.sendMessage(message);
    if (!response?.ok) throw new Error(response?.error || "The extension did not respond. Try reloading it.");
    return response;
  },
  status(message, error = false) {
    const node = document.getElementById("status");
    node.textContent = message;
    node.classList.toggle("error", error);
  },
  validateSelector(value) {
    const selector = ZapperRules.selector(value);
    try { document.createDocumentFragment().querySelector(selector); }
    catch { throw new Error("This browser does not support that CSS selector. Use standard CSS, without uBlock procedural operators."); }
    return selector;
  },
  ruleRow(rule, edit) {
    const row = document.createElement("div");
    row.className = `rule${rule.enabled ? "" : " disabled"}`;
    const toggle = document.createElement("input");
    toggle.type = "checkbox";
    toggle.checked = rule.enabled;
    toggle.setAttribute("aria-label", `Enable filter ${rule.hostname}##${rule.selector}`);
    toggle.addEventListener("change", async () => {
      toggle.disabled = true;
      try { await ZapperUI.send({ type: "TOGGLE_RULE", id: rule.id }); }
      catch (error) { toggle.checked = rule.enabled; ZapperUI.status(error.message, true); }
      finally { toggle.disabled = false; }
    });
    const copy = document.createElement("div");
    copy.className = "rule-copy";
    if (edit) {
      const domain = document.createElement("div");
      domain.className = "domain";
      domain.textContent = rule.hostname;
      copy.append(domain);
    }
    const code = document.createElement("code");
    code.textContent = rule.selector;
    copy.append(code);
    const actions = document.createElement("div");
    actions.className = "actions";
    if (edit) {
      const button = document.createElement("button");
      button.className = "small"; button.textContent = "Edit";
      button.setAttribute("aria-label", `Edit ${rule.hostname}##${rule.selector}`);
      button.addEventListener("click", () => edit(rule));
      actions.append(button);
    }
    const remove = document.createElement("button");
    remove.className = "small danger";
    remove.textContent = "Delete";
    remove.setAttribute("aria-label", `Delete ${rule.hostname}##${rule.selector}`);
    remove.addEventListener("click", async () => {
      remove.disabled = true;
      try { await ZapperUI.send({ type: "DELETE_RULE", id: rule.id }); ZapperUI.status("Filter deleted. Matching elements are restored in open tabs."); }
      catch (error) { remove.disabled = false; ZapperUI.status(error.message, true); }
    });
    actions.append(remove);
    row.append(toggle, copy, actions);
    return row;
  },
  empty(container, message) {
    const node = document.createElement("div");
    node.className = "empty";
    node.textContent = message;
    container.append(node);
  }
};

// Keep statistics independent of filter state and imports. Updating the number
// does not rebuild the filter list or interrupt an edit in progress.
(() => {
  const counter = document.getElementById("lifetime-blocks");
  if (!counter) return;
  let changed = false;
  function render(value) {
    counter.textContent = (Number.isSafeInteger(value) && value >= 0 ? value : 0).toLocaleString();
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.lifetimeBlocks) {
      changed = true;
      render(changes.lifetimeBlocks.newValue);
    }
  });
  void chrome.storage.local.get("lifetimeBlocks").then(data => {
    if (!changed) render(data.lifetimeBlocks);
  }).catch(error => console.debug("Lifetime blocks:", error.message));
})();
