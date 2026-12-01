# TabVault

**Save your tabs. Restore your focus.**
A local-first Chrome (Manifest V3) extension that saves, labels, searches, exports and restores groups of tabs. No account, no server, no analytics.

> **Status: built and unit-tested, not yet loaded in Chrome.** The data layer and service logic pass automated tests (see "Testing"). The popup, side panel and options UI were written and syntax-checked but have **not been run in a real Chrome** by the author. Do the manual smoke test in `docs/TEST_CHECKLIST.md` before trusting it.

## Load it in Chrome (no build step)
1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose this folder (the one containing `manifest.json`).
3. Pin TabVault. Click the icon for the popup; use **Open TabVault** for the side panel; right-click the icon or a page for save shortcuts.

Optional clean bundle: `npm run package` copies only the runtime files into `dist/` (load that instead, or zip its contents). Requires Node 20+; there are no npm dependencies.

## Commands
| Command | What it does |
|---|---|
| `npm test` | Runs all unit tests with Node's built-in runner |
| `npm run check` | Manifest permission allow-list, syntax check of every JS file, forbidden-pattern scan (eval, network APIs, HTML string injection, remote resources) |
| `npm run verify` | Both of the above |
| `npm run package` | Writes the minimal runtime bundle to `dist/` |

## What works (implemented)
- Save the whole window, selected tabs (Ctrl/Cmd/Shift-click), the active tab, or create an empty workspace. Restricted pages (`chrome://`, extensions, `file:` …) and private tabs are excluded and reported.
- Suggested name = date + active tab title, editable before saving. Duplicate URLs trigger a "keep one / keep all" choice; nothing is removed silently.
- List, search (name, tab title, hostname, URL, tags), sort (updated, created, name, tab count), filter by tag/favourite, pin favourites, rename, edit description and tags, duplicate, delete (with confirmation).
- Edit a workspace: add the active tab, remove tabs, reorder with move up/down buttons, edit a tab's label (URL never changes).
- Restore into the current or a new window. Existing tabs are never closed or replaced. Saved tabs already open are detected (normalised URLs) and you can skip or restore them. Opens in small batches; failures are listed (query strings redacted) while the rest still open. 10+ tabs asks for confirmation.
- Recovery snapshots (manual, and optional automatic on an alarm; default off), trimmed to your chosen maximum; restore a snapshot into new windows; delete all snapshots.
- Versioned JSON export; strict validated import with merge (never overwrites existing IDs) or replace-all (explicit confirmation). Malformed, oversized, wrong-version or unsafe-URL files are rejected without touching stored data.
- Light/dark/system theme, keyboard operable controls, visible focus, reduced-motion support, native modal dialogs.
- Delete all data.

## Permissions
| Permission | Why |
|---|---|
| `tabs` | Read tab title and URL only when you save or restore |
| `storage` | Keep workspaces and settings locally (`chrome.storage.local`) |
| `sidePanel` | Persistent workspace manager |
| `contextMenus` | "Save this page / window / selected tabs" shortcuts |
| `alarms` | Optional automatic snapshots |

No host permissions, content scripts, `scripting`, `history`, `cookies`, `webRequest` or remote code. The extension-page CSP also blocks loading remote images.

## Architecture
```
manifest.json  service-worker.js  popup.* sidepanel.* options.*
src/chrome/    tabs.js, alarms.js        Chrome API adapters (only place tab APIs are called)
src/core/      urls, schema, storage, workspaces, actions, search, restore, backup, messages, service
src/ui/        dom, dialog, toast, render, components, flows, theme
src/styles/    tokens, global, components, popup, sidepanel, options
tests/         node:test suites + fakes
```
- **Storage:** `chrome.storage.local`, keys `tabvault.schemaVersion|workspaces|settings|recoverySnapshots`. Writes are serialised across popup/side panel/worker with Web Locks and are atomic; a failed or over-quota write leaves existing data intact. Data from a newer schema, or damaged data, is never overwritten. Migration hook exists (`MIGRATIONS`), none needed yet.
- **Restore runs in the service worker** so it keeps going if the popup closes.
- Pages read storage directly; save/restore/snapshot/settings go through messages.

### Messages
`SAVE_CURRENT_WINDOW`, `SAVE_ACTIVE_TAB`, `GET_WORKSPACES`, `RESTORE_WORKSPACE`, `CREATE_RECOVERY_SNAPSHOT`, `UPDATE_SETTINGS` as specified, plus `RESTORE_SNAPSHOT`. Optional extra payload fields: `scope` (`window|selected|empty`), `duplicateMode`, `windowId`. Responses are `{ok:true,data}` or `{ok:false,error:{code,message}}`. Duplicate handling returns `{needsDecision:true}` so the UI can ask.

### Limits
Import file 5 MB · 500 workspaces · 500 tabs per workspace · name 80, description 300, title 500 chars · 10 tags of 24 chars · URLs ≤ 4096 chars, http/https only.

## Deviations from the spec (deliberate, please review)
- **No Vite/Vitest/ESLint/Prettier.** The build environment had no network, so nothing could be installed. Plain ES modules need no build; tests use `node:test`. Add ESLint/Prettier on your machine if you want them.
- **`tabGroups` optional permission not declared.** It is a future feature; declaring an unused permission risks store review friction.
- **Favicons:** captured but only embedded `data:` icons are drawn; otherwise a letter avatar shows. Loading a remote favicon would contact third-party servers, which the spec forbids.
- **Drag-and-drop reordering** (optional in the spec) is not implemented; move up/down buttons are.
- **Context-menu saves** keep duplicates (no dialog is available there). "Save this page" adds to a workspace named **Quick saves**.
- Backups containing unknown fields are rejected (strict schema); an unusable favicon string is dropped rather than rejecting the file.
- Duplicate detection on restore compares against tabs in all normal windows.

## Testing
See `BUILD_LOG.md` for what was actually run and its results. Manual Chrome checks: `docs/TEST_CHECKLIST.md`. Not automated: any UI behaviour, side-panel opening, context menus, alarms firing, Chrome restart persistence.

## Release (needs your approval at each step)
Nothing here publishes or pays for anything. Before Chrome Web Store submission: run the manual checklist, re-read current store policies and permission-justification rules, host a privacy policy URL (draft in `PRIVACY.md`), prepare screenshots (not produced yet), and use `docs/STORE_LISTING.md` as the draft copy. Submission itself is yours to do.

## Known limitations
- UI unverified in real Chrome (see status above).
- Storage is `chrome.storage.local` (~10 MB). Very large libraries or many snapshots can hit it; the UI reports a clear error rather than failing silently.
- Tabs are opened with `active:false`, so Chrome may lazily load some; restore is batched but not throttled by page weight.
- No cross-device sync, sharing, tab-group preservation or Firefox support (future phases).
