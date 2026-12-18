"use strict";
// Uses an installed Playwright module; the extension itself has no dependencies.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const fs = require("node:fs/promises");
const os = require("node:os");
const { spawn } = require("node:child_process");

const extensionPath = path.resolve(__dirname, "..");
const artifacts = path.join(extensionPath, ".test-artifacts");
const fixture = `<!doctype html><html><head><title>Zapper test page</title><style>
body{font:16px system-ui;margin:30px;background:#f2f5f3;color:#182a20}.block{padding:24px;margin:12px 0;background:#ccebdc;border:1px solid #8aaa9a;border-radius:8px;width:550px}#group{padding:20px;background:#eee;width:550px}#inner{padding:15px;background:#ddd}
</style></head><body><h1>Persistent Element Zapper test</h1><div id="promo" class="block" style="display:block!important">Promotional banner</div><div id="group"><div id="inner">Select parent with ↑</div></div><a id="sponsored-link" class="block" style="display:block" href="/navigated" onclick="window.linkClicked=true">An unwanted link</a><main id="main-content" class="block">Keep this content</main><div id="dynamic"></div><iframe title="Frame" src="/frame"></iframe><script>window.linkClicked=false</script></body></html>`;

(async () => {
  const server = http.createServer((request, response) => {
    response.setHeader("Content-Type", "text/html; charset=utf-8");
    response.end(request.url === "/frame" ? '<!doctype html><html><body><div id="frame-promo">Frame promotion</div></body></html>' : fixture);
  });
  await new Promise(resolve => server.listen(0, "0.0.0.0", resolve));
  const port = server.address().port;
  const url = `http://127.0.0.1:${port}`;
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), "persistent-element-zapper-test-"));
  let context;
  let browser;
  let chromeProcess;
  let pipe;
  let checks = 0;
  const errors = [];
  function pass(message) { checks++; console.log(`PASS ${message}`); }
  async function launch() {
    await fs.rm(path.join(profile, "DevToolsActivePort"), { force: true });
    // Chrome permits unpacked extension installation only over its debugging
    // pipe. Playwright controls the same temporary profile over a local socket.
    chromeProcess = spawn(process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe", [
      `--user-data-dir=${profile}`, "--headless=new", "--remote-debugging-pipe", "--remote-debugging-port=0",
      "--enable-unsafe-extension-debugging", "--no-first-run", "--no-default-browser-check", "--disable-background-networking", "about:blank"
    ], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"], windowsHide: true });
    chromeProcess.on("error", error => console.error("Chrome launch failed:", error));
    const pending = new Map();
    let sequence = 0;
    let buffer = "";
    chromeProcess.stdio[4].on("data", data => {
      buffer += data.toString();
      let end;
      while ((end = buffer.indexOf("\0")) !== -1) {
        const message = JSON.parse(buffer.slice(0, end)); buffer = buffer.slice(end + 1);
        const callback = pending.get(message.id);
        if (callback) { pending.delete(message.id); if (message.error) callback.reject(new Error(message.error.message)); else callback.resolve(message.result); }
      }
    });
    pipe = { send(method, params = {}) {
      const id = ++sequence;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        chromeProcess.stdio[3].write(JSON.stringify({ id, method, params }) + "\0");
      });
    } };
    let port;
    for (let attempt = 0; attempt < 100; attempt++) {
      try { port = (await fs.readFile(path.join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]; if (port) break; } catch {}
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.ok(port, "Chrome opened a debugging port");
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    context = browser.contexts()[0];
    context.on("page", page => page.on("pageerror", error => errors.push(error.message)));
    for (const page of context.pages()) await page.setViewportSize({ width: 1280, height: 1000 });
    return pipe;
  }
  async function closeBrowser() {
    if (!chromeProcess) return;
    const currentProcess = chromeProcess;
    const exited = new Promise(resolve => currentProcess.once("exit", resolve));
    if (currentProcess.exitCode === null) await pipe.send("Browser.close");
    if (currentProcess.exitCode === null) await exited;
    await browser?.close();
    context = null; browser = null; chromeProcess = null;
  }
  async function hidden(page, selector, expected = true) {
    await page.waitForFunction(({ selector, expected }) => {
      const element = document.querySelector(selector);
      return !!element && (getComputedStyle(element).display === "none") === expected;
    }, { selector, expected }, { timeout: 8000 });
  }
  async function clickElement(page, selector) {
    const box = await page.locator(selector).boundingBox();
    assert.ok(box, `Missing box for ${selector}`);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  }
  try {
    const cdp = await launch();
    const page = context.pages()[0];
    await page.goto(url);
    const { id } = await cdp.send("Extensions.loadUnpacked", { path: extensionPath });
    assert.ok(id);
    const options = await context.newPage();
    await options.goto(`chrome-extension://${id}/options.html`);
    await options.locator("#count").filter({ hasText: "0 saved" }).waitFor();
    const send = message => options.evaluate(message => ZapperUI.send(message), message);
    const getState = async () => (await send({ type: "GET_STATE" })).state;
    const tabId = await options.evaluate(async origin => (await chrome.tabs.query({})).find(tab => tab.url === origin + "/").id, url);
    async function picker() { await send({ type: "START_PICKER", tabId }); }

    await picker();
    await clickElement(page, "#promo");
    await hidden(page, "#promo");
    assert.equal((await getState()).rules[0].selector, "#promo");
    pass("click-to-hide saves a precise selector, overrides inline !important, and works in pre-install tabs");

    await page.keyboard.press("Control+z");
    await hidden(page, "#promo", false);
    assert.equal((await getState()).rules.length, 0);
    await clickElement(page, "#promo");
    await hidden(page, "#promo");
    await page.keyboard.press("Escape");
    pass("picker Undo removes the saved filter and restores the element");

    await picker();
    const inner = await page.locator("#inner").boundingBox();
    await page.mouse.move(inner.x + 30, inner.y + 15);
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Enter");
    await hidden(page, "#group");
    await page.keyboard.press("Escape");
    pass("keyboard selection expands to a parent and Enter saves it");

    await picker();
    await clickElement(page, "#sponsored-link");
    await hidden(page, "#sponsored-link");
    assert.equal(page.url(), url + "/");
    assert.equal(await page.evaluate(() => window.linkClicked), false);
    await page.keyboard.press("Escape");
    await page.reload();
    await hidden(page, "#promo");
    await hidden(page, "#group");
    pass("picking a link prevents navigation and filters survive reload");

    const another = await context.newPage();
    await another.goto(url + "/other-path");
    await hidden(another, "#promo");
    const differentHost = await context.newPage();
    await differentHost.goto(`http://localhost:${port}`);
    await hidden(differentHost, "#promo", false);
    pass("filters apply across paths and tabs on the exact hostname only");

    await options.locator("#host").fill("127.0.0.1");
    await options.locator("#selector").fill(".dynamic-ad");
    await options.locator("#save").click();
    await options.locator("#status").filter({ hasText: "Filter saved" }).waitFor();
    await page.evaluate(() => {
      const ad = document.createElement("div"); ad.className = "dynamic-ad"; ad.textContent = "Added later"; ad.style.setProperty("display", "block", "important"); document.querySelector("#dynamic").append(ad);
    });
    await hidden(page, ".dynamic-ad");
    await page.evaluate(() => document.querySelector(".dynamic-ad").replaceWith(document.querySelector(".dynamic-ad").cloneNode(true)));
    await hidden(page, ".dynamic-ad");
    pass("the editor saves filters and dynamically inserted/replaced elements stay hidden");

    const dynamicRow = options.locator(".rule").filter({ hasText: ".dynamic-ad" });
    await dynamicRow.getByRole("checkbox").uncheck();
    await hidden(page, ".dynamic-ad", false);
    await options.locator(".rule").filter({ hasText: ".dynamic-ad" }).getByRole("checkbox").check();
    await hidden(page, ".dynamic-ad");
    await options.locator(".rule").filter({ hasText: ".dynamic-ad" }).getByRole("button", { name: /^Edit / }).click();
    await options.locator("#selector").fill(".replacement-ad");
    await options.locator("#save").click();
    await hidden(page, ".dynamic-ad", false);
    await page.evaluate(() => document.querySelector(".dynamic-ad").className = "replacement-ad");
    await hidden(page, ".replacement-ad");
    pass("enable, disable, and edit update styles in open pages immediately");

    await send({ type: "TOGGLE_SITE", hostname: "127.0.0.1" });
    await hidden(page, "#promo", false);
    await hidden(another, "#promo", false);
    await options.getByRole("button", { name: "Resume", exact: true }).click();
    await hidden(page, "#promo");
    await hidden(another, "#promo");
    pass("site pause and resume update all open tabs without removing filters");

    const rulesBeforePausedPick = (await getState()).rules.length;
    await send({ type: "TOGGLE_SITE", hostname: "127.0.0.1" });
    await hidden(page, "#promo", false);
    await picker();
    await clickElement(page, "#promo");
    await hidden(page, "#promo");
    await page.keyboard.press("Control+z");
    await hidden(page, "#promo", false);
    assert.equal((await getState()).rules.length, rulesBeforePausedPick);
    assert.equal((await getState()).pausedHosts.includes("127.0.0.1"), true);
    await page.keyboard.press("Escape");
    await send({ type: "TOGGLE_SITE", hostname: "127.0.0.1" });
    pass("undoing a pick on a paused site preserves the existing rule and previous pause setting");

    const beforeImport = (await getState()).rules.length;
    await options.locator("summary").click();
    await options.locator("#import-text").fill("127.0.0.1##.new-filter\n127.0.0.1##.invalid[");
    await options.locator("#import").click();
    await options.locator("#status.error").waitFor();
    assert.equal((await getState()).rules.length, beforeImport);
    await options.locator("#import-text").fill("! Cosmetic filters\n127.0.0.1###frame-promo\n127.0.0.1###promo");
    await options.locator("#import").click();
    await options.locator("#status").filter({ hasText: "Imported 1 new filter" }).waitFor();
    const frame = page.frameLocator("iframe").locator("#frame-promo");
    await frame.waitFor({ state: "hidden" });
    pass("cosmetic import merges duplicates, rejects invalid lists atomically, and applies inside frames");

    await Promise.all(Array.from({ length: 12 }, (_, index) => send({ type: "ADD_RULE", hostname: "127.0.0.1", selector: `.concurrent-${index}` })));
    assert.equal((await getState()).rules.filter(rule => rule.selector.startsWith(".concurrent-")).length, 12);
    pass("simultaneous writes do not lose filters");

    await options.locator("#search").fill("replacement-ad");
    assert.equal(await options.locator(".rule").count(), 1);
    await options.locator(".rule").getByRole("button", { name: /^Delete / }).click();
    await hidden(page, ".replacement-ad", false);
    await options.locator("#search").fill("");
    const downloadEvent = options.waitForEvent("download");
    await options.locator("#export").click();
    const download = await downloadEvent;
    const backup = JSON.parse(await fs.readFile(await download.path(), "utf8"));
    assert.equal(backup.version, 1);
    assert.equal(backup.rules.length, (await getState()).rules.length);
    pass("search, deletion, and JSON backup export work through the filter manager");

    // Isolate statistics assertions on a hostname without active matches.
    const trackerPage = await context.newPage();
    await trackerPage.goto(`http://localhost:${port}/tracker`);
    await send({ type: "ADD_RULE", hostname: "localhost", selector: ".tracked" });
    await send({ type: "ADD_RULE", hostname: "localhost", selector: ".overlap" });
    await options.waitForTimeout(300); // Let earlier page/frame reports settle.
    const total = () => options.evaluate(async () => (await chrome.storage.local.get("lifetimeBlocks")).lifetimeBlocks || 0);
    const baseline = await total();
    await trackerPage.evaluate(() => {
      const first = document.createElement("div"); first.className = "tracked overlap"; first.id = "tracked-first";
      const second = document.createElement("div"); second.id = "tracked-second";
      document.body.append(first, second);
    });
    await options.waitForFunction(async expected => (await chrome.storage.local.get("lifetimeBlocks")).lifetimeBlocks === expected, baseline + 1);
    await trackerPage.evaluate(() => document.querySelector("#tracked-second").className = "tracked");
    await options.waitForFunction(async expected => (await chrome.storage.local.get("lifetimeBlocks")).lifetimeBlocks === expected, baseline + 2);
    await send({ type: "TOGGLE_SITE", hostname: "localhost" });
    await hidden(trackerPage, "#tracked-first", false);
    await send({ type: "TOGGLE_SITE", hostname: "localhost" });
    await hidden(trackerPage, "#tracked-first");
    await trackerPage.evaluate(() => {
      const node = document.querySelector("#tracked-first"); node.remove(); document.body.append(node);
      node.dataset.changed = "yes";
    });
    await options.waitForTimeout(300);
    assert.equal(await total(), baseline + 2);
    await trackerPage.evaluate(() => document.querySelector("#tracked-first").replaceWith(document.querySelector("#tracked-first").cloneNode(true)));
    await options.waitForFunction(async expected => (await chrome.storage.local.get("lifetimeBlocks")).lifetimeBlocks === expected, baseline + 3);
    await options.locator("#lifetime-blocks").filter({ hasText: (baseline + 3).toLocaleString() }).waitFor();
    const lifetimeBeforeRestart = await total();
    pass("lifetime total counts dynamic and attribute matches once, deduplicates overlapping filters and reinsertions, and updates the UI");

    await fs.mkdir(artifacts, { recursive: true });
    await options.screenshot({ path: path.join(artifacts, "filter-manager.png"), fullPage: true });
    const savedCount = (await getState()).rules.length;
    await closeBrowser();
    const nextCDP = await launch();
    await nextCDP.send("Extensions.loadUnpacked", { path: extensionPath });
    const reopened = context.pages()[0];
    await reopened.goto(url);
    await hidden(reopened, "#promo");
    const manager = await context.newPage();
    await manager.goto(`chrome-extension://${id}/options.html`);
    await manager.waitForFunction(expected => document.querySelector("#count").textContent.startsWith(`${expected} saved`), savedCount);
    pass("the saved list survives a complete browser shutdown and restart");
    const lifetimeAfterRestart = await manager.evaluate(async () => (await chrome.storage.local.get("lifetimeBlocks")).lifetimeBlocks);
    assert.ok(lifetimeAfterRestart >= lifetimeBeforeRestart);
    pass("global lifetime blocks survive a complete browser restart");

    assert.deepEqual(errors, [], "No uncaught page or extension UI errors");
    console.log(`\n${checks} browser checks passed in ${(await nextCDP.send("Browser.getVersion")).product}.`);
  } finally {
    await closeBrowser();
    await new Promise(resolve => server.close(resolve));
    await fs.rm(profile, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
