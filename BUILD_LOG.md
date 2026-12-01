# Build log

Environment: Node v22.23.5, no network (nothing installed), no Chrome available. Date: 2026-11-30.

## Phases
| Phase | Scope | State |
|---|---|---|
| 1 Foundation | Manifest V3, shells, tokens, worker routing, storage adapter + migration hook | Implemented |
| 2 Core flows | Save window/selected/active/empty, list, rename/delete/favourite, tab edit | Implemented |
| 3 Restore & search | Current/new window, duplicates, URL validation, search/sort, error reporting | Implemented |
| 4 Backup & prefs | Export/import, settings, snapshots, delete all | Implemented |
| 5 Release readiness | Unit tests, docs, privacy draft, checklist | Partial: no Chrome smoke test, no screenshots, no independent reviews |

## Commands run and results
- `node scripts/check.mjs` → passed (permissions exactly tabs/storage/sidePanel/contextMenus/alarms; 23 JS files pass `node --check`; no forbidden patterns).
- `node --test` → 65 tests, 65 pass, 0 fail. Covers URLs, schema/backup validation, storage failures, concurrency, workspace logic, search, restore (fake tabs API), service flows, alarm sync.
- One test initially failed (my test used an over-long name so it hit validation, not quota); fixed the test input, not the logic.

## Not run / unverified
- Loading in Chrome, all UI behaviour, side panel open, context menus, alarm firing, restart persistence, CSP acceptance, accessibility audit, network inspection.
- ESLint, Prettier, Playwright (not installable offline).

## Self-review passes (same author, NOT independent)
Subagents in `.claude/agents/` were not available in this session, so architecture, security, UX and QA passes were done by the builder. Per the guardrails this does **not** satisfy the independent-review gate; run real reviewers before release.
- Security: no host permissions or content scripts; all DOM text via text nodes; URLs allow-listed to http/https at capture, import and restore; imports strictly validated; logs avoid URLs; storage writes atomic.
- Fixed during review: focus lost after re-renders caused by storage events; Enter did not submit multi-field dialogs.

## Assumptions
Quick saves workspace for context-menu saves; restore duplicate check spans all normal windows; unknown backup fields rejected.
