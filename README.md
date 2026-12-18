# Persistent Element Zapper

A Chromium extension that works like an element zapper, with a persistent filter list. Point at an element and click: it disappears, and a CSS filter is saved for the exact hostname. The filter applies on future visits, after restarting the browser, and when matching content is added dynamically.

## Install

1. Open `chrome://extensions` in Chrome, `edge://extensions` in Edge, or `brave://extensions` in Brave.
2. Enable **Developer mode**.
3. Click **Load unpacked**, then select this **PersistentZapper** folder (the folder containing `manifest.json`). If using the ZIP, extract it first.
4. Pin **Persistent Element Zapper** to the toolbar from the browser's extensions menu.

No build step, account, or npm install is needed. Keep the extension folder in place after installation. Chrome/Chromium 120 or newer is required. The install flow is described in [Chrome's extension documentation](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked).

## Hide elements

- Click the toolbar icon, then **Pick elements to hide**, or press **Alt+Shift+Z**.
- Hover to see the selection. **Click** or press **Enter** to hide it and save its filter. Keep clicking to hide more elements.
- Scroll **up** or press **↑** to select a larger parent container; scroll **down** or press **↓** to step back through that selection.
- Click **Undo** or press **Ctrl+Z** (Cmd+Z on macOS) to reverse picks from the current picker session.
- Press **Esc**, right-click, click **Done**, or use the shortcut again to finish.

The picker intercepts clicks so selecting a link does not follow it. Picking on a paused site resumes that site's saved filters. Undo inside the picker restores a previous disabled rule or paused site rather than discarding those settings.

Customize or reassign the shortcut at `chrome://extensions/shortcuts` (or your browser's equivalent) if another app or extension uses it.

## Lifetime blocks

The popup and filter manager show one global **Lifetime blocks** total across all sites and frames. Each DOM element matching an active saved filter counts once per document load, including dynamically inserted elements and elements that acquire matching attributes later. Overlapping filters, unrelated page mutations, reinserting the same DOM node, and pausing/resuming do not count that node again. A reload or newly created replacement element can add another block. This measures cosmetic element matches, not blocked network requests or necessarily visible ads.

The total starts at zero with this update; earlier blocks cannot be reconstructed. It persists locally across browser restarts, and Undo or deleting filters does not subtract historical blocks. Filter imports/exports do not modify or include this device's total. Uninstalling the extension or clearing its data resets it.

## Manage filters

The toolbar popup shows the current site's filters. Disable individual rules, delete rules, pause all hiding for the site, or remove its most recently added filter with **Undo last hide**. Deleted or disabled rules immediately restore matching elements in open tabs.

**Manage all filters** opens the full list, with search, editing, manual CSS filters, JSON backup/import, and text import/export. Rules use exact hostnames: `example.com`, `www.example.com`, and `news.example.com` have separate lists. Rules apply to every path, port, and http(s) scheme on that hostname.

Text filters use this format:

```text
! Comments start with an exclamation mark
example.com##.sidebar-promotion
example.com###newsletter-banner
example.com##aside:has(.sponsored-label)
```

These are standard CSS cosmetic filters. uBlock procedural operators, network filters, wildcard hosts, multiple-domain prefixes, and exclusion filters are not supported. A CSS selector may match several elements, so use a narrow selector when adding a rule manually.

**Export JSON** preserves disabled rules and paused sites. **Export text** includes enabled rules only. Imports merge and deduplicate by hostname plus selector. Existing duplicates retain their settings; newly imported rules retain their enabled/disabled setting. Imported paused sites are merged with the existing paused list. Invalid imports are rejected without saving any part of the import. The limit is 5,000 rules and a 2 MB import file.

## Privacy and permissions

Everything stays in this browser's `chrome.storage.local`; no analytics, network requests, remote scripts, or server. Filters persist across restarts but are removed when the extension is uninstalled or its extension data is cleared. Export a JSON backup before uninstalling or moving to another browser. This extension does not sync across devices.

- **Storage** saves your filters and paused sites.
- **Read/change http(s) pages** lets saved filters apply automatically on future visits, including frames.
- **Scripting** installs user-origin hiding styles that override page styles, including inline `!important` declarations, and starts the picker on tabs that predate installation.
- **activeTab** allows the toolbar popup to identify and operate on the current page.

The code uses Manifest V3, isolated content scripts, a service worker that serializes storage writes, and user-origin CSS. It follows Chrome's [content script](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts), [storage](https://developer.chrome.com/docs/extensions/reference/api/storage), and [scripting](https://developer.chrome.com/docs/extensions/reference/api/scripting) APIs.

## Limits

- This hides elements cosmetically. Their resources can still download, and hiding a modal does not necessarily release a website's scroll lock.
- Browser pages, extension stores, built-in PDF viewers, other extension pages, and local `file://` documents cannot be picked.
- The main-page picker can hide an iframe or shadow component as a whole. It cannot select inside iframe documents or shadow roots. Saved filters apply inside ordinary http(s) frames on their own matching hostname; CSS does not pierce shadow roots.
- Selectors prefer stable IDs, attributes, and classes. Elements without stable identifiers require structural selectors. If a site's layout or identifiers change, edit or repick its filter. A selector can match a different element after a site redesign.
- Existing open tabs receive saved filters after a refresh. Starting the picker also initializes the current tab without requiring a refresh. After reloading/updating the extension itself, refresh already-open pages to reconnect their content scripts.

## Development checks

The extension has no runtime dependencies. With Node 22+ installed:

```powershell
npm test
```

Browser integration tests require Playwright and a recent Chrome with the `Extensions.loadUnpacked` debugging protocol. They use an isolated temporary profile, a local test server, and never touch your normal browser profile:

```powershell
# Install the test driver locally, if not already installed:
npm install --no-save --package-lock=false playwright
npm run test:browser

# Or use an existing Playwright installation:
$env:PLAYWRIGHT_MODULE = 'C:/path/to/playwright'
$env:CHROME_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
npm run test:browser
```

`CHROME_PATH` defaults to the Windows Chrome location above. The browser tests cover picking, link interception, Undo, ancestor selection, inline important styles, reloads, dynamic content, exact-host matching, live rule updates across tabs, imports, frames, concurrent writes, export, and persistence across a complete browser restart. Test screenshots are saved under `.test-artifacts/`.

Icons are original, generated by `python tools/generate-icons.py` using the standard library.
