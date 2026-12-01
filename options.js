import { backupFileName, buildBackup, importMerge, importReplace, serializeBackup } from './src/core/backup.js';
import { MESSAGE_TYPES, send } from './src/core/messages.js';
import { LIMITS, parseBackup } from './src/core/schema.js';
import { clearSnapshots, deleteAllData, getSettings, getSnapshots } from './src/core/storage.js';
import { $, clear, h } from './src/ui/dom.js';
import { alertDialog, confirmDialog, openDialog } from './src/ui/dialog.js';
import { errorState, plural } from './src/ui/render.js';
import { showToast } from './src/ui/toast.js';
import { applyTheme } from './src/ui/theme.js';

const SELECTS = ['theme', 'restoreTarget', 'duplicateBehavior', 'autoSnapshotIntervalMinutes', 'maxRecoverySnapshots'];
const isKnown = (e) => e?.name === 'StorageError' || e?.name === 'ValidationError';
const fail = (e) => showToast(isKnown(e) ? e.message : 'Something went wrong. Please try again.', { kind: 'error' });

async function showSettings() {
  const settings = await getSettings();
  applyTheme(settings.theme);
  for (const id of SELECTS) {
    const el = $(`#${id}`);
    if (id === 'maxRecoverySnapshots' && !el.querySelector(`option[value="${settings[id]}"]`)) {
      el.append(h('option', { value: String(settings[id]) }, String(settings[id])));
    }
    el.value = String(settings[id]);
  }
  $('#autoSnapshotEnabled').checked = settings.autoSnapshotEnabled;
  $('#autoSnapshotIntervalMinutes').disabled = !settings.autoSnapshotEnabled;
  const snaps = await getSnapshots();
  $('#snapshot-count').textContent = `${plural(snaps.length, 'snapshot')} stored`;
  $('#clear-snapshots').disabled = snaps.length === 0;
}

async function save(partial) {
  const response = await send(MESSAGE_TYPES.UPDATE_SETTINGS, { settings: partial });
  if (response.ok) showToast('Settings saved.', { kind: 'success', timeout: 2000 });
  else showToast(response.error.message, { kind: 'error' });
  await showSettings();
}

function wire() {
  const numeric = new Set(['autoSnapshotIntervalMinutes', 'maxRecoverySnapshots']);
  for (const id of SELECTS) {
    $(`#${id}`).addEventListener('change', (e) => save({ [id]: numeric.has(id) ? Number(e.target.value) : e.target.value }));
  }
  $('#autoSnapshotEnabled').addEventListener('change', (e) => save({ autoSnapshotEnabled: e.target.checked }));

  $('#clear-snapshots').addEventListener('click', async () => {
    const ok = await confirmDialog({ title: 'Delete all snapshots?', message: 'This removes every recovery snapshot. Your saved workspaces are not affected.', confirmLabel: 'Delete snapshots', danger: true });
    if (!ok) return;
    try { await clearSnapshots(); showToast('All snapshots deleted.'); } catch (e) { fail(e); }
    await showSettings();
  });

  $('#export').addEventListener('click', async () => {
    try {
      const backup = await buildBackup();
      const blob = new Blob([serializeBackup(backup)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = h('a', { href: url, download: backupFileName() });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      showToast(`Exported ${plural(backup.workspaces.length, 'workspace')}.`);
    } catch (e) { fail(e); }
  });

  $('#import-btn').addEventListener('click', () => $('#import-file').click());
  $('#import-file').addEventListener('change', async (e) => {
    const input = e.target;
    const file = input.files?.[0];
    input.value = '';
    if (file) await importFile(file);
  });

  $('#delete-all').addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Delete all TabVault data?',
      message: 'Every workspace, snapshot and setting will be permanently removed from this browser. This cannot be undone.',
      confirmLabel: 'Delete everything', danger: true
    });
    if (!ok) return;
    try { await deleteAllData(); showToast('All TabVault data deleted.'); } catch (err) { fail(err); }
    await showSettings();
  });
}

async function importFile(file) {
  if (file.size > LIMITS.maxImportBytes) {
    await alertDialog({ title: 'Backup can’t be imported', message: `The file is larger than the ${LIMITS.maxImportBytes / (1024 * 1024)} MB import limit. Nothing was changed.` });
    return;
  }
  let text;
  try { text = await file.text(); } catch { showToast('Could not read that file.', { kind: 'error' }); return; }
  const parsed = parseBackup(text);
  if (!parsed.ok) {
    await alertDialog({ title: 'Backup can’t be imported', message: 'Nothing was changed. Fix these problems and try again:', items: parsed.errors });
    return;
  }
  const merge = h('input', { type: 'radio', name: 'mode', value: 'merge', id: 'mode-merge', checked: true });
  const replace = h('input', { type: 'radio', name: 'mode', value: 'replace', id: 'mode-replace' });
  const choice = await openDialog({
    title: 'Import backup',
    description: `${plural(parsed.counts.workspaces, 'workspace')} with ${plural(parsed.counts.tabs, 'tab')}, exported ${new Date(parsed.backup.exportedAt).toLocaleString()}.`,
    content: [
      h('div', { class: 'radio' }, merge, h('label', { for: 'mode-merge' }, 'Merge into my workspaces. Workspaces that already exist are kept as they are.')),
      h('div', { class: 'radio' }, replace, h('label', { for: 'mode-replace' }, 'Replace all my local TabVault data, including settings.'))
    ],
    collect: () => (replace.checked ? 'replace' : 'merge'),
    actions: [{ label: 'Cancel', value: null }, { label: 'Import', value: 'import', primary: true }]
  });
  if (!choice) return;
  try {
    if (choice.data === 'replace') {
      const sure = await confirmDialog({
        title: 'Replace all local data?',
        message: 'Your current workspaces and settings will be overwritten by this backup. This cannot be undone.',
        confirmLabel: 'Replace everything', danger: true
      });
      if (!sure) return;
      await importReplace(parsed.backup);
      showToast(`Replaced your data with ${plural(parsed.counts.workspaces, 'workspace')}.`);
    } else {
      const { added, skipped } = await importMerge(parsed.backup);
      showToast(`Imported ${plural(added, 'workspace')}${skipped ? `; ${skipped} already existed and ${skipped === 1 ? 'was' : 'were'} kept unchanged` : ''}.`, { kind: added || !skipped ? 'success' : 'info' });
    }
  } catch (err) { fail(err); }
  await showSettings();
}

(async () => {
  try {
    await showSettings();
    wire();
  } catch (e) {
    const status = $('#status');
    clear(status);
    status.append(errorState(isKnown(e) ? e.message : 'TabVault could not load your settings.', () => window.location.reload()));
  }
})();
