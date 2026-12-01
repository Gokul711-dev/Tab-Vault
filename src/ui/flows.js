// Shared save/restore flows used by the popup and side panel.
import { MESSAGE_TYPES, send } from '../core/messages.js';
import { alertDialog, choiceDialog, confirmDialog } from './dialog.js';
import { plural } from './render.js';
import { showToast } from './toast.js';

export const CONFIRM_RESTORE_AT = 10;

function savedMessage(d) {
  const parts = [`Saved ${plural(d.saved, 'tab')} to “${d.name}”.`];
  const skipped = d.skipped.restricted + d.skipped.invalid + d.skipped.incognito;
  if (skipped) parts.push(`${plural(skipped, 'tab')} could not be saved (browser pages, invalid addresses or private tabs).`);
  if (d.skipped.overLimit) parts.push(`${plural(d.skipped.overLimit, 'tab')} exceeded the per-workspace limit.`);
  if (d.removedDuplicates) parts.push(`${plural(d.removedDuplicates, 'duplicate')} left out.`);
  return parts.join(' ');
}

export async function runSaveFlow({ name, tags, scope, windowId }) {
  const request = (duplicateMode) => send(MESSAGE_TYPES.SAVE_CURRENT_WINDOW, { name, tags, scope, windowId, duplicateMode });
  let response = await request('ask');
  if (response.ok && response.data.needsDecision) {
    const choice = await choiceDialog({
      title: 'Some tabs are duplicates',
      message: `${plural(response.data.duplicateCount, 'tab')} out of ${response.data.total} share an address with another tab. TabVault never removes duplicates unless you choose to.`,
      choices: [
        { label: 'Keep one of each', value: 'keep-one', primary: true },
        { label: 'Keep all tabs', value: 'keep-all' }
      ]
    });
    if (!choice) return { cancelled: true };
    response = await request(choice);
  }
  if (!response.ok) {
    showToast(response.error.message, { kind: 'error' });
    return { ok: false };
  }
  showToast(savedMessage(response.data), { kind: 'success' });
  return { ok: true, data: response.data };
}

export async function reportRestore(response) {
  if (!response.ok) {
    showToast(response.error.message, { kind: 'error' });
    return;
  }
  const d = response.data;
  const where = d.target === 'new-window' ? 'in a new window' : 'in this window';
  const skippedNote = d.skippedDuplicates ? ` Skipped ${plural(d.skippedDuplicates, 'duplicate')}.` : '';
  if (d.status === 'complete') showToast(`Opened ${plural(d.opened, 'tab')} ${where}.${skippedNote}`);
  else if (d.status === 'nothing') showToast('Nothing to open: every tab is already open.', { kind: 'info' });
  else {
    const headline = d.status === 'failed'
      ? 'No tabs could be opened.'
      : `Opened ${d.opened} of ${d.total} tabs ${where}. ${plural(d.failedCount, 'tab')} could not be opened.`;
    showToast(headline, { kind: 'error' });
    await alertDialog({
      title: 'Some tabs could not be opened',
      message: 'The remaining tabs were restored. Addresses are shown without query strings or fragments.',
      items: d.failed.map((f) => `${f.url}: ${f.reason}`)
    });
  }
}

export async function runRestoreFlow({ workspace, target, windowId, settings }) {
  const count = workspace.tabs.length;
  if (count === 0) {
    showToast('This workspace has no tabs to restore.', { kind: 'info' });
    return;
  }
  if (count >= CONFIRM_RESTORE_AT) {
    const confirmed = await confirmDialog({
      title: `Open ${count} tabs?`,
      message: `This opens ${count} tabs ${target === 'new-window' ? 'in a new window' : 'in the current window'}. Your existing tabs stay open.`,
      confirmLabel: `Open ${count} tabs`
    });
    if (!confirmed) return;
  }
  const request = (duplicateMode) => send(MESSAGE_TYPES.RESTORE_WORKSPACE, { workspaceId: workspace.id, target, windowId, duplicateMode });
  let response = await request(settings.duplicateBehavior);
  if (response.ok && response.data.needsDecision) {
    const choice = await choiceDialog({
      title: 'Some tabs are already open',
      message: `${plural(response.data.duplicateCount, 'saved tab')} of ${response.data.total} already ${response.data.duplicateCount === 1 ? 'matches an open tab' : 'match open tabs'}.`,
      choices: [
        { label: 'Skip duplicates', value: 'skip', primary: true },
        { label: 'Restore all', value: 'restore-all' }
      ]
    });
    if (!choice) return;
    response = await request(choice);
  }
  await reportRestore(response);
}
