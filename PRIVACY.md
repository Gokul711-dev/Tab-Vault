# TabVault Privacy Policy (draft)

_Draft for your review; have it checked before publishing and host it at a public URL for the store listing._

**Short version:** TabVault keeps everything on your device. It has no account system, no server and no analytics, and it sends nothing anywhere.

## What TabVault stores
When you choose to save a workspace or snapshot, TabVault stores, in your browser's local extension storage (`chrome.storage.local`): the **title and web address (URL)** of each saved tab, an optional favicon reference if the browser provides one, the **workspace name, description and tags you type**, timestamps, and your settings.

## What it does not do
It does not read page contents, cookies, form data, credentials or browsing history, does not run scripts in web pages, does not save private (incognito) tabs, and does not make network requests of its own. The only network activity is Chrome opening pages when you restore tabs or click a saved link.

## Why each permission is needed
`tabs` (read titles/URLs when you save or restore), `storage` (save your data locally), `sidePanel` (workspace manager), `contextMenus` (right-click save shortcuts), `alarms` (optional automatic snapshots).

## Retention and your control
Data stays until you delete it. You can delete a workspace, delete all snapshots, or delete all TabVault data from Settings, and export or import a JSON backup at any time. Removing the extension removes its stored data. Exported backup files are plain text containing your saved titles and URLs; store them accordingly.

## Sharing
None. TabVault does not sell, share or transmit your data.

## Changes
Any future optional feature that sends data off your device (for example sync) would be opt-in and described here first.
