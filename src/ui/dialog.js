// Accessible modal dialogs built on the native <dialog> element (focus trap, Esc, inert background).
import { h } from './dom.js';

let counter = 0;

/**
 * actions: [{ label, value, primary?, danger? }]; value === null means cancel.
 * Resolves { action, data } or null when cancelled. `validate(action)` may return an error string.
 */
export function openDialog({ title, description, content, actions, collect, validate }) {
  return new Promise((resolve) => {
    const previous = document.activeElement;
    const id = `dialog-${(counter += 1)}`;
    const errorEl = h('p', { class: 'dialog__error', role: 'alert', hidden: true });
    const dialog = h('dialog', { class: 'dialog', 'aria-labelledby': `${id}-title`, 'aria-describedby': description ? `${id}-desc` : null });
    let done = false;

    const close = (result) => {
      if (done) return;
      done = true;
      dialog.close();
      dialog.remove();
      if (previous && previous.isConnected) previous.focus();
      resolve(result);
    };
    const submit = (action) => {
      if (action.value === null) return close(null);
      const problem = validate?.(action.value);
      if (problem) {
        errorEl.textContent = problem;
        errorEl.hidden = false;
        return undefined;
      }
      return close({ action: action.value, data: collect?.() });
    };

    const primary = actions.find((a) => a.primary);
    // The primary button is a real submit button so Enter works inside forms; others are plain buttons.
    const buttons = actions.map((a) => h('button', {
      type: a.primary ? 'submit' : 'button',
      class: `btn${a.primary ? ' btn--primary' : ''}${a.danger ? ' btn--danger' : ''}`,
      onClick: a.primary ? null : () => submit(a)
    }, a.label));

    const form = h('form', { class: 'dialog__form', onSubmit: (e) => { e.preventDefault(); if (primary) submit(primary); } },
      h('h2', { id: `${id}-title` }, title),
      description ? h('p', { id: `${id}-desc`, class: 'muted' }, description) : null,
      content ? h('div', { class: 'dialog__body' }, content) : null,
      errorEl,
      h('div', { class: 'dialog__actions' }, buttons)
    );
    dialog.append(form);
    dialog.addEventListener('cancel', (e) => { e.preventDefault(); close(null); });
    dialog.addEventListener('click', (e) => { if (e.target === dialog) close(null); });
    document.body.append(dialog);
    dialog.showModal();
  });
}

const CANCEL = { label: 'Cancel', value: null };

export async function confirmDialog({ title, message, confirmLabel = 'Confirm', danger = false }) {
  const result = await openDialog({
    title,
    description: message,
    actions: [CANCEL, { label: confirmLabel, value: true, primary: !danger, danger }]
  });
  return result !== null;
}

/** choices: [{ label, value, primary? }]. Resolves the chosen value or null. */
export async function choiceDialog({ title, message, choices }) {
  const result = await openDialog({ title, description: message, actions: [CANCEL, ...choices] });
  return result ? result.action : null;
}

export function alertDialog({ title, message, items = [] }) {
  return openDialog({
    title,
    description: message,
    content: items.length ? h('ul', { class: 'dialog__list' }, items.map((i) => h('li', {}, i))) : null,
    actions: [{ label: 'Close', value: 'close', primary: true }]
  });
}

/** fields: [{ name, label, value, type: 'text'|'textarea', hint, maxLength, required }] */
export async function formDialog({ title, description, fields, submitLabel = 'Save' }) {
  const id = `form-${(counter += 1)}`;
  const inputs = fields.map((f) => {
    const attrs = { id: `${id}-${f.name}`, name: f.name, maxlength: f.maxLength, required: f.required, autocomplete: 'off' };
    const control = f.type === 'textarea'
      ? h('textarea', attrs, f.value ?? '')
      : h('input', { ...attrs, type: 'text', value: f.value ?? '' });
    return { field: f, control };
  });
  const content = inputs.map(({ field, control }) => h('div', { class: 'field' },
    h('label', { for: control.id }, field.label),
    control,
    field.hint ? h('span', { class: 'hint' }, field.hint) : null
  ));
  const result = await openDialog({
    title,
    description,
    content,
    collect: () => Object.fromEntries(inputs.map(({ field, control }) => [field.name, control.value])),
    validate: () => {
      const missing = inputs.find(({ field, control }) => field.required && !control.value.trim());
      return missing ? `${missing.field.label} is required.` : null;
    },
    actions: [CANCEL, { label: submitLabel, value: 'save', primary: true }]
  });
  return result ? result.data : null;
}
