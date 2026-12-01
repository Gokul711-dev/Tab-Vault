// Message contracts between UI surfaces and the service worker.
export const MESSAGE_TYPES = Object.freeze({
  SAVE_CURRENT_WINDOW: 'SAVE_CURRENT_WINDOW',
  SAVE_ACTIVE_TAB: 'SAVE_ACTIVE_TAB',
  GET_WORKSPACES: 'GET_WORKSPACES',
  RESTORE_WORKSPACE: 'RESTORE_WORKSPACE',
  CREATE_RECOVERY_SNAPSHOT: 'CREATE_RECOVERY_SNAPSHOT',
  RESTORE_SNAPSHOT: 'RESTORE_SNAPSHOT',
  UPDATE_SETTINGS: 'UPDATE_SETTINGS'
});

export const ok = (data = {}) => ({ ok: true, data });
export const fail = (code, message) => ({ ok: false, error: { code, message } });

export async function send(type, payload = {}) {
  let response;
  try {
    response = await globalThis.chrome.runtime.sendMessage({ type, payload });
  } catch {
    return fail('MESSAGE_FAILED', 'Could not reach the TabVault background service. Please try again.');
  }
  if (!response || typeof response.ok !== 'boolean') {
    return fail('MESSAGE_FAILED', 'TabVault did not respond. Please try again.');
  }
  return response;
}
