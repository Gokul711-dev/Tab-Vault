// Store-backed workspace operations used by the UI.
import { ValidationError } from './schema.js';
import { updateWorkspaces } from './storage.js';
import { buildWorkspace, duplicateWorkspace } from './workspaces.js';

const notFound = () => new ValidationError('That workspace no longer exists.', 'NOT_FOUND');

export function editWorkspace(id, fn) {
  return updateWorkspaces((list) => {
    const index = list.findIndex((w) => w.id === id);
    if (index < 0) throw notFound();
    list[index] = fn(list[index]);
    return { workspaces: list, result: list[index] };
  });
}

export function deleteWorkspace(id) {
  return updateWorkspaces((list) => {
    const next = list.filter((w) => w.id !== id);
    if (next.length === list.length) throw notFound();
    return { workspaces: next, result: true };
  });
}

export function duplicateWorkspaceById(id) {
  return updateWorkspaces((list) => {
    const source = list.find((w) => w.id === id);
    if (!source) throw notFound();
    const copy = duplicateWorkspace(source);
    list.push(copy);
    return { workspaces: list, result: copy };
  });
}

export function createEmptyWorkspace(fields) {
  return updateWorkspaces((list) => {
    const ws = buildWorkspace({ ...fields, tabs: [] });
    list.push(ws);
    return { workspaces: list, result: ws };
  });
}
