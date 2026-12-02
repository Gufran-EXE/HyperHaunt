import { h } from './dom';

export interface ModalHandle { close(): void }

/** Open a modal. `build` receives a close function. Escape and backdrop click call `onCancel`. */
export function openModal(build: (close: () => void) => HTMLElement, onCancel?: () => void, wide = false): ModalHandle {
  const root = document.getElementById('modal-root')!;
  const backdrop = h('div', { class: 'backdrop' });
  const box = h('div', { class: `modal${wide ? ' wide' : ''}`, role: 'dialog', 'aria-modal': 'true' });
  let closed = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey, true);
    backdrop.remove();
  };
  const cancel = (): void => { close(); onCancel?.(); };
  function onKey(e: KeyboardEvent): void {
    if (e.key === 'Escape') { e.stopPropagation(); cancel(); }
  }
  box.append(build(close));
  backdrop.append(box);
  backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) cancel(); });
  document.addEventListener('keydown', onKey, true);
  root.append(backdrop);
  const first = box.querySelector<HTMLElement>('[autofocus], input, textarea, button');
  first?.focus();
  return { close };
}

/** Spooky replacement for alert(). */
export function showAnswer(message: string): Promise<void> {
  return new Promise((resolve) => {
    openModal((close) => {
      const ok = h('button', { class: 'btn primary', autofocus: true, onClick: () => { close(); resolve(); } }, 'OK');
      return h('div', { class: 'answer' }, h('div', { class: 'ghost-icon', 'aria-hidden': 'true' }, '👻'), h('p', null, message), h('div', { class: 'actions' }, ok));
    }, resolve);
  });
}

/** Spooky replacement for prompt(). Resolves null when cancelled. */
export function showAsk(question: string, def: string): Promise<string | null> {
  return new Promise((resolve) => {
    openModal((close) => {
      const input = h('input', { type: 'text', value: def, autofocus: true });
      const done = (v: string | null): void => { close(); resolve(v); };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(input.value); });
      return h('div', { class: 'answer' },
        h('p', null, question), input,
        h('div', { class: 'actions' },
          h('button', { class: 'btn', onClick: () => done(null) }, 'Cancel'),
          h('button', { class: 'btn primary', onClick: () => done(input.value) }, 'OK')));
    }, () => resolve(null));
  });
}

export function confirmDialog(message: string, yes = 'Yes'): Promise<boolean> {
  return new Promise((resolve) => {
    openModal((close) => h('div', { class: 'answer' },
      h('p', null, message),
      h('div', { class: 'actions' },
        h('button', { class: 'btn', onClick: () => { close(); resolve(false); } }, 'Cancel'),
        h('button', { class: 'btn primary', autofocus: true, onClick: () => { close(); resolve(true); } }, yes))), () => resolve(false));
  });
}
