# Manual Chrome smoke test

Record Chrome version and OS here: __________. Mark each item Pass / Fail / Not run.

**Load**
- [X] `chrome://extensions` > Load unpacked shows no manifest errors; service worker shows no errors; icons appear.
- [X] The CSP line in the manifest is accepted (if Chrome rejects it, remove `img-src` and report back).

**Save**
- [X] Popup: name pre-filled; Save current window creates a workspace and it shows under Recent.
- [ ] Window with only `chrome://` tabs: friendly error, nothing saved.
- [ ] Mixed normal + `chrome://` tabs: restricted excluded and the toast says so.
- [X] Ctrl/Shift-select 2+ tabs > Save selected tabs saves only those; with one tab selected you get guidance.
- [X] Two tabs with the same URL (one with trailing slash): duplicate prompt appears; both options work.
- [X] Save active tab twice: second says already saved. Right-click page > Save this page to TabVault; badge shows OK.
- [X] Toolbar icon right-click > Save current window / selected tabs works.

**Manage (side panel)**
- [X] Open TabVault from popup. Search by name, tab title, hostname, URL fragment, tag. Clear with the X and with Esc.
- [X] Rename, edit description and tags, favourite (pinned first), duplicate, delete (confirmation shown, others untouched).
- [X] Add active tab, remove tab, move up/down (focus stays on the control), edit label (link still opens original URL).
- [X] Narrow panel shows list then detail with a Back button; wide panel (>= 720px) shows both.

**Restore**
- [X] New window: opens, original window untouched. Current window: existing tabs all still open.
- [X] Saved tab already open: prompt (or setting applied) works for skip and restore-all.
- [X] Workspace with 10+ tabs asks for confirmation.
- [X] Workspace containing an unopenable URL (edit storage or import) reports it and opens the rest.

**Persistence & backup**
- [X] Quit Chrome fully, reopen: workspaces still there.
- [X] Export, delete all data, import (merge) restores everything; Replace asks for confirmation.
- [X] Hand-edited bad files rejected with a clear message and nothing changed: invalid JSON, `schemaVersion: 2`, a `javascript:` URL.

**Snapshots & settings**
- [X] Create snapshot now; restore it (new windows). Max snapshots trims old ones.
- [X] Enable automatic snapshots at 15 min; confirm one appears (chrome://serviceworker-internals or just wait); disable and confirm none are added afterwards.
- [X] Theme toggle (popup, panel, options) persists. Reduced motion respected.

**Accessibility**
- [X] Everything reachable and operable by keyboard; focus ring always visible; dialogs trap focus, close on Esc and return focus.
- [X] Quick screen-reader pass (names on icon buttons, toast announcements).

**Privacy**
- [X] DevTools > Network on popup, panel and options pages shows no requests while saving/searching/exporting.
