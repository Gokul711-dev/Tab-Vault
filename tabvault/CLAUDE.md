# TabVault — Claude Code Project Instructions

Read `tabvault_build_spec.json` and `../GLOBAL_BUILD_GUARDRAILS.md` before coding. The JSON is the product specification; the guardrails are mandatory operating rules.

## Mission
Build the local-first Chrome Manifest V3 extension described in `tabvault_build_spec.json`. The first release must work without an account, backend, paid API, analytics service or network connection. Prioritize reliable save, organize, search, restore, backup and import flows.

## Non-negotiable TabVault rules
- Request only the minimum Chrome permissions required by a working feature. Explain every permission in the README and store listing draft.
- Do not request `history`, `cookies`, `webRequest`, `debugger`, broad `host_permissions` or `scripting` for the MVP. Do not add content scripts or inspect webpage DOM/content.
- Do not transmit tab URLs, titles, workspace names or usage data to any server. Do not add telemetry or remote sync in the MVP.
- Treat saved URLs, titles, imported backup files and tab metadata as untrusted. Accept only restorable `http:` and `https:` URLs by default. Reject `javascript:`, `data:`, `file:`, `chrome:`, `chrome-extension:` and malformed URLs from imports/restores. Do not silently turn unsafe URLs into navigations.
- Validate imported JSON against a strict versioned schema. Bound import size, number of workspaces, tabs per workspace and string lengths. Reject malformed or unexpected structures without corrupting current data.
- Avoid logging full URLs because query strings may contain session tokens or personal information. If an error needs URL context, redact query and fragment values.
- Use Chrome storage APIs correctly, handle quota/write failures, and preserve user data when a save fails. Do not clear or replace existing data until a validated import has been confirmed.
- Batch restoration with controlled concurrency, clear progress/failure states and safe handling of duplicates or invalid tabs. Never claim restore succeeded if tab creation failed.
- No remote executable code, `eval`, `new Function`, inline remote scripts or remotely hosted JavaScript. Follow Manifest V3 rules.
- A future Pro flag in local storage is not proof of paid entitlement. Do not ship a fake payment gate or claim secure subscription enforcement in this local-first MVP.

## Agent assignments
The main Claude session is Engineering Lead and final integrator. Use the project subagents in `.claude/agents/` when available:
- `tabvault-architect`: read-only repository audit, technical plan and risk identification before implementation.
- `tabvault-extension-engineer`: sole writer for extension source and tests; owns `manifest.json`, HTML/JS/CSS, `src/**`, assets and test implementation.
- `tabvault-ux-reviewer`: read-only review of information hierarchy, accessibility, keyboard use, responsive layout and empty/error states.
- `tabvault-security-reviewer`: read-only privacy, permissions, URL validation, import/export and MV3 security review.
- `tabvault-qa-reviewer`: read-only test execution and independent acceptance verification; may run local commands but must not edit product code.
- `tabvault-release-reviewer`: read-only README, privacy statement, packaging and Chrome Web Store readiness review; must not publish.

Do not have multiple writer agents edit the same worktree at once. The extension engineer owns implementation; reviewers return findings. The Engineering Lead decides fixes and phase progression.

## Build sequence
Follow the five phases in the product JSON. At each phase: inspect, implement only the phase, add/update tests, run checks, obtain read-only reviewer feedback, fix findings, then report the gate result. Keep `README.md`, `PRIVACY.md` and `CHANGELOG.md` synchronized with real behaviour.

## Required verification
- Validate `manifest.json` and confirm the unpacked extension loads in Chrome.
- Test save, rename, edit, delete, search, restore, backup export, valid import, malformed import, unsafe URL rejection, duplicate tabs, storage failure and empty state.
- Verify that no network requests or telemetry are made by the MVP.
- Inspect requested permissions and ensure they match the minimum feature set.
- Test keyboard navigation and visible focus in popup/side panel/options views.
- Report Chrome version/environment and manual tests that could not be automated.

## Start-of-task behaviour
First list repository findings, identify the existing app state and propose a short phase plan. Then proceed with implementation without asking for already-specified details. Stop only for an actual blocker or an action covered by the human-approval boundary.
