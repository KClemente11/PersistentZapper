(() => {
  "use strict";
  if (globalThis.__persistentZapperLoaded || !/^https?:$/.test(location.protocol)) return;
  globalThis.__persistentZapperLoaded = true;
  const R = ZapperRules;
  let appliedCSS = "";
  let desiredCSS = "";
  let syncing = false;
  let trackingRules = [];
  let scanTimer = null;
  const countedElements = new WeakSet();

  function scheduleBlockScan() {
    if (!trackingRules.length || scanTimer !== null) return;
    scanTimer = setTimeout(() => {
      scanTimer = null;
      const added = [];
      for (const rule of trackingRules) {
        try {
          for (const element of document.querySelectorAll(rule.selector)) {
            if (countedElements.has(element) || element === host || element === fallbackStyle) continue;
            // Mark before reporting so overlapping selectors and queued scans
            // cannot count the same DOM node twice in this document.
            countedElements.add(element);
            added.push(element);
          }
        } catch { /* Ignore unsupported selectors in older imported lists. */ }
      }
      if (added.length) void send({ type: "RECORD_BLOCKS", count: added.length }).catch(() => {
        for (const element of added) countedElements.delete(element);
      });
    }, 100);
  }
  let host = null;
  let cleanupPicker = null;
  const fallbackStyle = document.createElement("style");
  fallbackStyle.dataset.persistentZapper = "filters";

  async function send(message) {
    const response = await chrome.runtime.sendMessage(message);
    if (!response?.ok) throw new Error(response?.error || "The extension is unavailable. Refresh this page.");
    return response;
  }

  function mountStyle() {
    if (!fallbackStyle.isConnected && document.documentElement) document.documentElement.append(fallbackStyle);
  }

  async function setFilters(state) {
    trackingRules = R.activeRules(R.readState(state), location.hostname);
    desiredCSS = R.cssFor(trackingRules);
    scheduleBlockScan();
    fallbackStyle.textContent = desiredCSS;
    mountStyle();
    if (syncing) return;
    syncing = true;
    try {
      while (desiredCSS !== appliedCSS) {
        const next = desiredCSS;
        const response = await send({ type: "APPLY_CSS", css: next, previous: appliedCSS });
        if (response.stale) {
          const fresh = await chrome.storage.local.get("state");
          trackingRules = R.activeRules(R.readState(fresh.state), location.hostname);
          desiredCSS = R.cssFor(trackingRules);
          scheduleBlockScan();
          fallbackStyle.textContent = desiredCSS;
          continue;
        }
        appliedCSS = next;
      }
    } catch (error) {
      // The local stylesheet still handles ordinary pages if a frame navigated
      // while its stronger user-origin stylesheet was being installed.
      console.debug("Persistent Element Zapper:", error.message);
    } finally { syncing = false; }
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.state) void setFilters(changes.state.newValue);
  });
  void chrome.storage.local.get("state").then(data => setFilters(data.state));
  const observer = new MutationObserver(() => {
    scheduleBlockScan();
    mountStyle();
    if (host && !host.isConnected && document.documentElement) document.documentElement.append(host);
  });
  observer.observe(document, { childList: true, subtree: true, attributes: true });

  chrome.runtime.onMessage.addListener((message, _sender, respond) => {
    if (message.type === "TOGGLE_PICKER") {
      if (cleanupPicker) cleanupPicker(); else startPicker();
      respond({ ok: true });
    }
  });

  function startPicker() {
    if (!document.documentElement) return;
    host = document.createElement("div");
    host.style.cssText = "all:initial!important;position:fixed!important;inset:0!important;display:block!important;z-index:2147483647!important;pointer-events:auto!important;";
    const shadow = host.attachShadow({ mode: "closed" });
    // Only static extension-owned markup enters this isolated UI.
    shadow.innerHTML = `
      <style>
        :host { color-scheme: dark; }
        * { box-sizing: border-box; }
        .surface { position:fixed; inset:0; cursor:crosshair; }
        .highlight { position:fixed; display:none; pointer-events:none; border:2px solid #68edca; background:rgba(59,218,173,.19); box-shadow:0 0 0 1px #102e28,0 0 0 9999px rgba(4,12,18,.14); }
        .panel { position:fixed; bottom:20px; left:50%; transform:translateX(-50%); width:min(600px,calc(100vw - 24px)); padding:16px 18px; border:1px solid #3a514e; border-radius:14px; background:#101d23; color:#eef8f5; box-shadow:0 12px 50px #0008; font:13px/1.5 system-ui,sans-serif; cursor:default; }
        .row { display:flex; align-items:center; gap:10px; }
        strong { font-size:15px; margin-right:auto; }
        button { border:1px solid #4b6561; border-radius:7px; background:#213731; color:#eafaf4; padding:6px 11px; font:inherit; cursor:pointer; }
        button:hover { background:#345448; } button:focus-visible { outline:2px solid #68edca; outline-offset:2px; }
        button:disabled { opacity:.4; cursor:default; }
        .hint { color:#abc0c0; margin-top:8px; }
        .status { color:#80efce; margin-top:8px; min-height:20px; overflow-wrap:anywhere; }
        code { display:block; margin-top:6px; color:#c7d9de; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; font:12px/1.5 ui-monospace,monospace; }
      </style>
      <div class="surface"><div class="highlight"></div></div>
      <section class="panel" aria-label="Persistent Element Zapper controls">
        <div class="row"><strong>Persistent Element Zapper</strong><button class="undo" disabled>Undo</button><button class="done">Done · Esc</button></div>
        <div class="hint">Click to hide & save · Scroll or ↑/↓ to adjust selection · Ctrl+Z to undo</div>
        <code class="selector">Point at an element to begin.</code>
        <div class="status" role="status" aria-live="polite"></div>
      </section>`;
    document.documentElement.append(host);
    const surface = shadow.querySelector(".surface");
    const panel = shadow.querySelector(".panel");
    const highlight = shadow.querySelector(".highlight");
    const label = shadow.querySelector(".selector");
    const status = shadow.querySelector(".status");
    const undoButton = shadow.querySelector(".undo");
    status.textContent = `Rules are saved for ${location.hostname}.`;
    let base = null;
    let selected = null;
    let selector = "";
    let saving = false;
    let stopped = false;
    const history = [];
    const descendants = [];

    function draw() {
      if (!selected?.isConnected) { highlight.style.display = "none"; return; }
      const box = selected.getBoundingClientRect();
      Object.assign(highlight.style, { display: "block", left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
    }
    function select(element) {
      if (!element || element === document.body || element === document.documentElement || element === host) return;
      try {
        selector = ZapperSelector.selectorFor(element);
        selected = element;
        label.textContent = selector;
        draw();
      } catch (error) { status.textContent = error.message; }
    }
    function hit(event) {
      const next = document.elementsFromPoint(event.clientX, event.clientY).find(element => element !== host && element !== document.documentElement && element !== document.body);
      if (next !== base) {
        base = next;
        descendants.length = 0;
        selected = null;
        selector = "";
        highlight.style.display = "none";
        label.textContent = "Point at an element to begin.";
        select(next);
      }
    }
    function adjust(up) {
      if (!selected) return;
      if (up) {
        const parent = selected.parentElement;
        if (parent && parent !== document.body && parent !== document.documentElement) { descendants.push(selected); select(parent); }
      } else if (descendants.length) select(descendants.pop());
    }
    async function zap() {
      if (saving || !selected?.isConnected || !selector) return;
      saving = true;
      status.textContent = "Saving filter…";
      try {
        const result = await send({ type: "ADD_RULE", hostname: location.hostname, selector, resume: true });
        history.push(result.undo);
        undoButton.disabled = false;
        await setFilters(result.state);
        status.textContent = "Hidden & saved. Keep clicking, or press Esc when finished.";
        selected = null; base = null; selector = "";
        highlight.style.display = "none";
        label.textContent = "Point at another element.";
      } catch (error) { status.textContent = `Couldn't save: ${error.message}`; }
      finally { saving = false; }
    }
    async function undo() {
      if (saving || !history.length) return;
      saving = true;
      try {
        const result = await send({ type: "UNDO_PICK", undo: history.at(-1) });
        history.pop();
        await setFilters(result.state);
        undoButton.disabled = !history.length;
        status.textContent = "Last filter removed. The element is visible again.";
      } catch (error) { status.textContent = error.message; }
      finally { saving = false; }
    }
    function key(event) {
      if (event.key === "Escape") { event.preventDefault(); event.stopImmediatePropagation(); cleanupPicker(); return; }
      if (event.composedPath().includes(panel)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.key === "ArrowUp") adjust(true);
      else if (event.key === "ArrowDown") adjust(false);
      else if (event.key === "Enter") void zap();
      else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") void undo();
    }
    function stopEvents(event) {
      if (!event.composedPath().includes(panel)) { event.preventDefault(); event.stopImmediatePropagation(); }
    }
    surface.addEventListener("pointermove", hit);
    surface.addEventListener("click", event => { event.preventDefault(); event.stopImmediatePropagation(); if (!selected) hit(event); if (event.button === 0) void zap(); });
    surface.addEventListener("wheel", event => { event.preventDefault(); event.stopImmediatePropagation(); adjust(event.deltaY < 0); }, { passive: false });
    surface.addEventListener("contextmenu", event => { event.preventDefault(); event.stopImmediatePropagation(); cleanupPicker(); });
    undoButton.addEventListener("click", () => void undo());
    shadow.querySelector(".done").addEventListener("click", () => cleanupPicker());
    window.addEventListener("keydown", key, true);
    window.addEventListener("keyup", stopEvents, true);
    window.addEventListener("pointerdown", stopEvents, true);
    window.addEventListener("pointerup", stopEvents, true);
    window.addEventListener("resize", draw);
    window.addEventListener("scroll", draw, true);
    cleanupPicker = () => {
      if (stopped) return;
      stopped = true;
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("keyup", stopEvents, true);
      window.removeEventListener("pointerdown", stopEvents, true);
      window.removeEventListener("pointerup", stopEvents, true);
      window.removeEventListener("resize", draw);
      window.removeEventListener("scroll", draw, true);
      host.remove(); host = null; cleanupPicker = null;
    };
  }
})();
