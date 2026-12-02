import { HyperTalkError } from '../lang/errors';
import { parseScript } from '../lang/parser';
import { printScript } from '../lang/printer';
import { explainScript } from '../ai/explain';
import { addToScript } from '../ai/merge';
import { beep, isMuted, playSound, setMuted, soundNames } from '../audio/sfx';
import {
  CARD_H, CARD_W, StackFormatError, deserializeStack, newCard, newPart, serializeStack,
  type Card, type Part, type PartKind, type Stack,
} from '../runtime/model';
import { Runtime, type RuntimeIO } from '../runtime/runtime';
import { hauntedHouse } from '../stacks/haunted';
import { clearSavedStack, saveStack } from '../storage';
import { openAiDialog, openSettingsDialog, type Scope } from './aiDialog';
import { confirmDialog, showAnswer, showAsk } from './dialogs';
import { debounce, h } from './dom';

type Mode = 'browse' | 'author';

export class App {
  private rt: Runtime;
  private mode: Mode = 'browse';
  private selectedId: string | null = null;
  private scope: Scope = 'part';

  // static elements
  private main!: HTMLElement;
  private cardEl!: HTMLElement;
  private scaler!: HTMLElement;
  private frame!: HTMLElement;
  private stage!: HTMLElement;
  private inspector!: HTMLElement;
  private errorBar!: HTMLElement;
  private msgInput!: HTMLInputElement;
  private navName!: HTMLElement;
  private dots!: HTMLElement;
  private modeButtons!: { browse: HTMLButtonElement; author: HTMLButtonElement };
  private authorTools: HTMLElement[] = [];
  private stackName!: HTMLElement;
  private muteBtn!: HTMLButtonElement;

  private partEls = new Map<string, HTMLElement>();
  private renderedCardId = '';
  private refreshers: Array<() => void> = [];
  private waiters = new Set<() => void>();
  private history: string[] = [];
  private historyPos = 0;
  private scale = 1;

  constructor(private root: HTMLElement, stack: Stack) {
    const io: RuntimeIO = {
      changed: () => this.queueRender(),
      answer: (m) => showAnswer(m),
      ask: (q, d) => showAsk(q, d),
      play: (s) => { if (!playSound(s)) this.showError(`There is no sound called "${s}". Try: ${soundNames.join(', ')}.`); },
      beep: () => beep(),
      effect: (n) => this.effect(n),
      wait: (ms) => new Promise<void>((resolve) => {
        const done = (): void => { window.clearTimeout(t); this.waiters.delete(done); resolve(); };
        const t = window.setTimeout(done, ms);
        this.waiters.add(done);
      }),
      error: (err, where) => this.reportError(err, where),
    };
    this.rt = new Runtime(stack, io);
    this.build();
    this.renderAll();
    void this.rt.startup().then(() => this.renderAll());
  }

  // ====================================================================
  // construction
  // ====================================================================
  private build(): void {
    const btn = (label: string, title: string, onClick: () => void, cls = ''): HTMLButtonElement =>
      h('button', { class: `btn ${cls}`.trim(), title, 'aria-label': title, onClick }, label);

    this.stackName = h('small');
    const browse = btn('Browse', 'Use the stack (click buttons, type in fields)', () => this.setMode('browse'));
    const author = btn('Author', 'Edit parts and scripts', () => this.setMode('author'));
    this.modeButtons = { browse, author };
    this.muteBtn = btn('🔊', 'Mute or unmute sounds', () => {
      setMuted(!isMuted());
      this.muteBtn.textContent = isMuted() ? '🔇' : '🔊';
    });

    const authorBtns = [
      btn('+ Button', 'Add a button to this card', () => this.addPart('button')),
      btn('+ Field', 'Add a text field to this card', () => this.addPart('field')),
      btn('+ Card', 'Add a new card after this one', () => this.addCard()),
      btn('Delete part', 'Delete the selected part', () => void this.deleteSelected(), 'danger'),
      btn('Delete card', 'Delete this card', () => void this.deleteCard(), 'danger'),
    ];
    this.authorTools = authorBtns;

    const header = h('header', { class: 'top' },
      h('div', { class: 'brand' }, h('h1', null, '👻 HyperHaunt'), this.stackName),
      h('div', { class: 'mode-toggle', role: 'group', 'aria-label': 'Mode' }, browse, author),
      h('div', { class: 'group' }, ...authorBtns),
      h('div', { class: 'spacer' }),
      h('div', { class: 'group' },
        btn('✨ AI Assist', 'Describe behaviour in English and get a script', () => this.openAi(), 'primary'),
        btn('⚙', 'AI settings', () => openSettingsDialog()),
        this.muteBtn,
        h('span', { class: 'sep' }),
        btn('Export', 'Download this stack as a JSON file', () => this.exportStack()),
        btn('Import', 'Open a stack JSON file', () => this.importStack()),
        btn('Reset', 'Restore the demo stack', () => void this.resetDemo()),
      ));

    this.cardEl = h('div', { class: 'card', 'aria-live': 'polite' });
    this.scaler = h('div', { class: 'card-scaler' }, this.cardEl);
    this.frame = h('div', { class: 'card-frame' }, this.scaler);
    this.navName = h('span', { class: 'name' });
    this.dots = h('div', { class: 'dots' });
    const nav = h('div', { class: 'nav' },
      btn('◀', 'Previous card', () => void this.go(-1), 'small'),
      this.navName, this.dots,
      btn('▶', 'Next card', () => void this.go(1), 'small'));
    this.stage = h('section', { class: 'stage' }, this.frame, nav);

    this.inspector = h('aside', { class: 'inspector', 'aria-label': 'Inspector' });
    this.main = h('main', null, this.stage, this.inspector);

    this.errorBar = h('div', { class: 'errorbar', role: 'alert' });

    this.msgInput = h('input', {
      type: 'text', spellcheck: 'false', autocomplete: 'off',
      placeholder: 'Message box: type a command, e.g.  go to card "Crypt"   or   play "thunder"',
      'aria-label': 'Message box',
    });
    this.msgInput.addEventListener('keydown', (e) => this.onMessageKey(e));
    const msgbar = h('div', { class: 'msgbar' },
      h('label', { for: 'msg' }, 'Message ▸'), this.msgInput,
      h('button', { class: 'btn danger', title: 'Stop running scripts (Esc)', onClick: () => this.stopScripts() }, '⏹ Stop'));
    this.msgInput.id = 'msg';

    this.root.replaceChildren(header, this.main, this.errorBar, msgbar);

    new ResizeObserver(() => this.fit()).observe(this.stage);
    document.addEventListener('keydown', (e) => this.onGlobalKey(e));
    window.addEventListener('beforeunload', () => saveStack(this.rt.stack));
  }

  // ====================================================================
  // rendering
  // ====================================================================
  private renderQueued = false;
  private queueRender(): void {
    if (this.renderQueued) return;
    this.renderQueued = true;
    requestAnimationFrame(() => {
      this.renderQueued = false;
      this.renderCard();
      this.renderNav();
      this.refreshers.forEach((f) => f());
      this.persist();
    });
  }

  private persist = debounce(() => { saveStack(this.rt.stack); }, 400);

  private renderAll(): void {
    this.stackName.textContent = this.rt.stack.name;
    const authoring = this.mode === 'author';
    this.main.classList.toggle('authoring', authoring);
    this.modeButtons.browse.classList.toggle('active', !authoring);
    this.modeButtons.author.classList.toggle('active', authoring);
    this.authorTools.forEach((b) => { b.style.display = authoring ? '' : 'none'; });
    this.renderCard();
    this.renderNav();
    this.renderInspector();
    this.fit();
  }

  private fit(): void {
    const w = this.stage.clientWidth - 60;
    const hgt = this.stage.clientHeight - 90;
    this.scale = Math.max(0.3, Math.min(1.6, w / CARD_W, hgt / CARD_H));
    this.cardEl.style.setProperty('--s', String(this.scale));
    this.scaler.style.width = `${CARD_W * this.scale}px`;
    this.scaler.style.height = `${CARD_H * this.scale}px`;
  }

  private renderNav(): void {
    const { cards } = this.rt.stack;
    this.navName.textContent = `${this.rt.cardIndex + 1}/${cards.length} · ${this.rt.card.name}`;
    this.dots.replaceChildren(...cards.map((c, i) =>
      h('button', {
        class: `dot${i === this.rt.cardIndex ? ' on' : ''}`, title: c.name, 'aria-label': `Go to card ${c.name}`,
        onClick: () => void this.goTo(i),
      })));
  }

  private renderCard(): void {
    const card = this.rt.card;
    if (this.renderedCardId !== card.id) {
      this.cardEl.replaceChildren();
      this.partEls.clear();
      this.renderedCardId = card.id;
    }
    this.cardEl.style.background = card.bgColor;
    const seen = new Set<string>();
    card.parts.forEach((p, i) => {
      let el = this.partEls.get(p.id);
      if (!el) {
        el = this.createPartEl(p);
        this.partEls.set(p.id, el);
        this.cardEl.append(el);
      }
      seen.add(p.id);
      this.updatePartEl(el, p, i);
    });
    for (const [id, el] of this.partEls) {
      if (!seen.has(id)) { el.remove(); this.partEls.delete(id); }
    }
  }

  private createPartEl(p: Part): HTMLElement {
    const inner: HTMLElement = p.kind === 'button'
      ? h('button', { class: 'inner', type: 'button', tabindex: '-1' })
      : h('textarea', { class: 'inner', spellcheck: 'false' });
    const handle = h('div', { class: 'handle' });
    const el = h('div', { class: 'part', 'data-id': p.id }, inner, handle);

    el.addEventListener('pointerdown', (e) => {
      if (this.mode !== 'author') return;
      e.preventDefault();
      this.select(p.id);
      this.startDrag(e, p, e.target === handle ? 'resize' : 'move', el);
    });
    el.addEventListener('click', () => {
      if (this.mode === 'browse' && p.kind === 'button') {
        this.clearError();
        void this.rt.send('mouseUp', { kind: 'part', id: p.id }).then(() => this.queueRender());
      }
    });
    el.addEventListener('mouseenter', () => {
      if (this.mode === 'browse') void this.rt.send('mouseEnter', { kind: 'part', id: p.id });
    });
    el.addEventListener('mouseleave', () => {
      if (this.mode === 'browse') void this.rt.send('mouseLeave', { kind: 'part', id: p.id });
    });
    if (p.kind === 'field') {
      inner.addEventListener('input', () => {
        const cur = this.rt.findPartById(p.id)?.part;
        if (cur && !cur.locked) { cur.text = (inner as HTMLTextAreaElement).value; this.persist(); }
      });
    }
    return el;
  }

  private updatePartEl(el: HTMLElement, p: Part, z: number): void {
    const author = this.mode === 'author';
    el.style.left = `${p.x}px`;
    el.style.top = `${p.y}px`;
    el.style.width = `${p.w}px`;
    el.style.height = `${p.h}px`;
    el.style.zIndex = String(z + 1);
    el.className = ['part', `style-${p.style}`, p.visible ? '' : 'hidden',
      this.selectedId === p.id && author ? 'selected' : '',
      p.kind === 'field' && !p.locked && !author ? 'editable' : ''].filter(Boolean).join(' ');
    el.title = author ? `${p.kind} “${p.name}”` : '';
    const inner = el.firstElementChild as HTMLElement;
    inner.style.fontSize = `${p.fontSize}px`;
    inner.style.color = p.textColor;
    inner.style.background = p.bgColor || 'transparent';
    if (p.kind === 'button') {
      if (inner.textContent !== p.text) inner.textContent = p.text;
    } else {
      const ta = inner as HTMLTextAreaElement;
      ta.readOnly = p.locked || author;
      if (ta.value !== p.text && document.activeElement !== ta) ta.value = p.text;
    }
  }

  // ====================================================================
  // modes, selection, navigation
  // ====================================================================
  private setMode(m: Mode): void {
    if (this.mode === m) return;
    this.mode = m;
    this.rt.quiet = m === 'author';
    if (m === 'browse') this.selectedId = null;
    this.renderedCardId = '';
    this.renderAll();
  }

  private select(id: string | null): void {
    if (this.selectedId === id) return;
    this.selectedId = id;
    this.scope = id ? 'part' : 'card';
    this.renderCard();
    this.renderInspector();
  }

  private async go(delta: number): Promise<void> {
    const n = this.rt.stack.cards.length;
    await this.goTo((this.rt.cardIndex + delta + n) % n);
  }

  private async goTo(idx: number): Promise<void> {
    if (idx === this.rt.cardIndex) return;
    this.clearError();
    this.selectedId = null;
    await this.rt.gotoCard(idx);
    this.scope = 'card';
    this.renderAll();
  }

  // ====================================================================
  // dragging parts (author mode)
  // ====================================================================
  private startDrag(e: PointerEvent, p: Part, kind: 'move' | 'resize', el: HTMLElement): void {
    const sx = e.clientX, sy = e.clientY;
    const ox = p.x, oy = p.y, ow = p.w, oh = p.h;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent): void => {
      const dx = (ev.clientX - sx) / this.scale;
      const dy = (ev.clientY - sy) / this.scale;
      if (kind === 'move') { p.x = Math.round(ox + dx); p.y = Math.round(oy + dy); }
      else { p.w = Math.max(16, Math.round(ow + dx)); p.h = Math.max(16, Math.round(oh + dy)); }
      this.renderCard();
      this.refreshers.forEach((f) => f());
    };
    const up = (): void => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      this.persist();
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }

  // ====================================================================
  // editing actions
  // ====================================================================
  private selectedPart(): Part | undefined {
    return this.selectedId ? this.rt.card.parts.find((p) => p.id === this.selectedId) : undefined;
  }

  private addPart(kind: PartKind): void {
    const card = this.rt.card;
    const count = card.parts.filter((p) => p.kind === kind).length + 1;
    const base = kind === 'button' ? 'Button' : 'Field';
    let name = `${base} ${count}`;
    while (card.parts.some((p) => p.kind === kind && p.name.toLowerCase() === name.toLowerCase())) name += '+';
    const part = newPart(kind, { name, text: kind === 'button' ? name : '', x: 60 + (card.parts.length % 6) * 24, y: 60 + (card.parts.length % 6) * 24 });
    card.parts.push(part);
    this.selectedId = part.id;
    this.scope = 'part';
    this.renderCard();
    this.renderInspector();
    this.persist();
  }

  private addCard(): void {
    const stack = this.rt.stack;
    const card = newCard(`Card ${stack.cards.length + 1}`);
    stack.cards.splice(this.rt.cardIndex + 1, 0, card);
    this.rt.cardIndex += 1;
    this.selectedId = null;
    this.scope = 'card';
    this.renderAll();
    this.persist();
  }

  private async deleteSelected(): Promise<void> {
    const p = this.selectedPart();
    if (!p) { this.flash('Select a part first.'); return; }
    if (!(await confirmDialog(`Delete ${p.kind} “${p.name}”?`, 'Delete'))) return;
    const card = this.rt.card;
    card.parts = card.parts.filter((x) => x.id !== p.id);
    this.selectedId = null;
    this.scope = 'card';
    this.renderCard();
    this.renderInspector();
    this.persist();
  }

  private async deleteCard(): Promise<void> {
    const stack = this.rt.stack;
    if (stack.cards.length <= 1) { this.flash('A stack needs at least one card.'); return; }
    if (!(await confirmDialog(`Delete card “${this.rt.card.name}” and its ${this.rt.card.parts.length} parts?`, 'Delete'))) return;
    stack.cards.splice(this.rt.cardIndex, 1);
    this.rt.cardIndex = Math.min(this.rt.cardIndex, stack.cards.length - 1);
    this.selectedId = null;
    this.scope = 'card';
    this.renderAll();
    this.persist();
  }

  private exportStack(): void {
    const blob = new Blob([serializeStack(this.rt.stack)], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `${this.rt.stack.name.replace(/[^\w-]+/g, '_') || 'stack'}.hyperhaunt.json` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  private importStack(): void {
    const input = h('input', { type: 'file', accept: '.json,application/json' });
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        if (file.size > 5_000_000) throw new StackFormatError('That file is too large (limit 5 MB).');
        this.loadStack(deserializeStack(await file.text()));
      } catch (e) {
        void showAnswer(e instanceof StackFormatError ? e.message : 'Could not read that file.');
      }
    });
    input.click();
  }

  private loadStack(stack: Stack): void {
    this.rt.setStack(stack);
    this.selectedId = null;
    this.renderedCardId = '';
    this.clearError();
    this.renderAll();
    saveStack(stack);
    void this.rt.startup().then(() => this.renderAll());
  }

  private async resetDemo(): Promise<void> {
    if (!(await confirmDialog('Replace this stack with the original haunted-house demo? Your changes will be lost unless you exported them.', 'Reset'))) return;
    clearSavedStack();
    this.loadStack(hauntedHouse());
  }

  // ====================================================================
  // errors, effects, message box
  // ====================================================================
  private reportError(err: HyperTalkError, where: string): void {
    const loc = err.line > 0 ? `line ${err.line} of ${where}` : where;
    this.showError(`${err.phase === 'syntax' ? 'Spell broken' : 'The spirits object'} (${loc}): ${err.message}`);
  }

  private showError(msg: string): void {
    this.errorBar.replaceChildren(
      h('span', { class: 'grow' }, `💀 ${msg}`),
      h('button', { class: 'btn small', onClick: () => this.clearError() }, 'Dismiss'));
    this.errorBar.classList.add('show');
  }

  private clearError(): void { this.errorBar.classList.remove('show'); }

  private flash(msg: string): void { this.showError(msg); }

  private effect(name: string): void {
    const n = name.toLowerCase();
    if (!['shake', 'flash', 'dissolve', 'iris', 'glitch'].includes(n)) {
      this.showError(`There is no visual effect called "${name}". Try: shake, flash, dissolve, iris, glitch.`);
      return;
    }
    for (const c of Array.from(this.cardEl.classList)) if (c.startsWith('fx-')) this.cardEl.classList.remove(c);
    void this.cardEl.offsetWidth; // restart the animation
    this.cardEl.classList.add(`fx-${n}`);
    window.setTimeout(() => this.cardEl.classList.remove(`fx-${n}`), 900);
  }

  private stopScripts(): void {
    this.rt.stop();
    this.waiters.forEach((w) => w());
  }

  private onMessageKey(e: KeyboardEvent): void {
    if (e.key === 'Enter') {
      const line = this.msgInput.value.trim();
      if (!line) return;
      this.history.push(line);
      this.historyPos = this.history.length;
      this.msgInput.value = '';
      this.clearError();
      void this.rt.runMessageBox(line).then(() => this.renderAll());
    } else if (e.key === 'ArrowUp' && this.historyPos > 0) {
      e.preventDefault();
      this.msgInput.value = this.history[--this.historyPos];
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      this.msgInput.value = this.historyPos < this.history.length - 1 ? this.history[++this.historyPos] : '';
      this.historyPos = Math.min(this.historyPos + 1, this.history.length);
    }
  }

  private onGlobalKey(e: KeyboardEvent): void {
    const t = e.target as HTMLElement;
    const typing = t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;
    if (e.key === 'Escape' && !document.querySelector('.backdrop')) { this.stopScripts(); return; }
    if (typing || document.querySelector('.backdrop')) return;
    if (this.mode === 'browse') {
      if (e.key === 'ArrowRight') void this.go(1);
      if (e.key === 'ArrowLeft') void this.go(-1);
      return;
    }
    const p = this.selectedPart();
    if (!p) return;
    const step = e.shiftKey ? 10 : 1;
    if (e.key === 'ArrowLeft') p.x -= step;
    else if (e.key === 'ArrowRight') p.x += step;
    else if (e.key === 'ArrowUp') p.y -= step;
    else if (e.key === 'ArrowDown') p.y += step;
    else if (e.key === 'Delete' || e.key === 'Backspace') { void this.deleteSelected(); return; }
    else return;
    e.preventDefault();
    this.queueRender();
  }

  // ====================================================================
  // AI assist
  // ====================================================================
  private openAi(): void {
    const part = this.selectedPart();
    openAiDialog({
      partNames: this.rt.card.parts.map((p) => `${p.kind} "${p.name}"`),
      hasPart: Boolean(part),
      apply: (script, scope, mode) => {
        const holder = this.scriptHolder(scope === 'part' && !part ? 'card' : scope);
        if (!holder) return;
        holder.set(mode === 'replace' ? script : addToScript(holder.get(), script));
        if (this.mode !== 'author') this.setMode('author');
        this.scope = scope === 'part' && !part ? 'card' : scope;
        this.renderInspector();
        this.persist();
      },
    });
  }

  // ====================================================================
  // inspector
  // ====================================================================
  private scriptHolder(scope: Scope): { get(): string; set(v: string): void; label: string } | undefined {
    if (scope === 'part') {
      const p = this.selectedPart();
      if (!p) return undefined;
      return { get: () => p.script, set: (v) => { p.script = v; }, label: `${p.kind} “${p.name}”` };
    }
    if (scope === 'card') {
      const c: Card = this.rt.card;
      return { get: () => c.script, set: (v) => { c.script = v; }, label: `card “${c.name}”` };
    }
    const s = this.rt.stack;
    return { get: () => s.script, set: (v) => { s.script = v; }, label: `stack “${s.name}”` };
  }

  private renderInspector(): void {
    this.refreshers = [];
    if (this.mode !== 'author') { this.inspector.replaceChildren(); return; }
    const part = this.selectedPart();
    const card = this.rt.card;
    if (!part && this.scope === 'part') this.scope = 'card';

    const changed = (): void => { this.renderCard(); this.persist(); };

    const text = (label: string, get: () => string, set: (v: string) => void): HTMLElement => {
      const input = h('input', { type: 'text', value: get() });
      input.addEventListener('input', () => { set(input.value); changed(); this.renderNav(); });
      this.refreshers.push(() => { if (document.activeElement !== input) input.value = get(); });
      return h('div', { class: 'row' }, h('label', null, label), input);
    };
    const multiline = (label: string, get: () => string, set: (v: string) => void): HTMLElement => {
      const ta = h('textarea', { class: 'plain', rows: 3, value: get() });
      ta.addEventListener('input', () => { set(ta.value); changed(); });
      this.refreshers.push(() => { if (document.activeElement !== ta) ta.value = get(); });
      return h('div', { class: 'row' }, h('label', null, label), ta);
    };
    const num = (label: string, get: () => number, set: (v: number) => void): HTMLInputElement => {
      const input = h('input', { type: 'number', value: String(get()) });
      input.addEventListener('input', () => { const v = Number(input.value); if (Number.isFinite(v)) { set(v); changed(); } });
      this.refreshers.push(() => { if (document.activeElement !== input) input.value = String(get()); });
      input.setAttribute('aria-label', label);
      return input;
    };
    const color = (label: string, get: () => string, set: (v: string) => void, allowNone: boolean): HTMLElement => {
      const input = h('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(get()) ? get() : '#000000', 'aria-label': label });
      const none = allowNone ? h('input', { type: 'checkbox', checked: get() === '', 'aria-label': `${label}: none` }) : null;
      input.addEventListener('input', () => { set(input.value); if (none) none.checked = false; changed(); });
      none?.addEventListener('change', () => { set(none.checked ? '' : input.value); changed(); });
      this.refreshers.push(() => {
        if (/^#[0-9a-f]{6}$/i.test(get())) input.value = get();
        if (none) none.checked = get() === '';
      });
      return h('div', { class: 'row' }, h('label', null, label), h('div', { class: 'inline' }, input, none && h('label', { class: 'inline' }, none, 'none')));
    };
    const check = (label: string, get: () => boolean, set: (v: boolean) => void): HTMLElement => {
      const input = h('input', { type: 'checkbox', checked: get() });
      input.addEventListener('change', () => { set(input.checked); changed(); });
      this.refreshers.push(() => { input.checked = get(); });
      return h('div', { class: 'row' }, h('label', null, label), input);
    };

    const sections: HTMLElement[] = [];

    if (part) {
      const styleSel = h('select', null,
        ...(['solid', 'outline', 'plain'] as const).map((s) => h('option', { value: s, selected: part.style === s }, s)));
      styleSel.addEventListener('change', () => { part.style = styleSel.value as Part['style']; changed(); });
      sections.push(
        h('h3', { class: 'panel-title' }, `${part.kind} properties`),
        text('name', () => part.name, (v) => { part.name = v; }),
        part.kind === 'button'
          ? text('label', () => part.text, (v) => { part.text = v; })
          : multiline('text', () => part.text, (v) => { part.text = v; }),
        h('div', { class: 'row pair' }, h('label', null, 'left / top'), num('left', () => part.x, (v) => { part.x = v; }), num('top', () => part.y, (v) => { part.y = v; })),
        h('div', { class: 'row pair' }, h('label', null, 'width / height'), num('width', () => part.w, (v) => { part.w = Math.max(8, v); }), num('height', () => part.h, (v) => { part.h = Math.max(8, v); })),
        h('div', { class: 'row' }, h('label', null, 'font size'), num('font size', () => part.fontSize, (v) => { part.fontSize = Math.min(200, Math.max(6, v)); })),
        color('text color', () => part.textColor, (v) => { part.textColor = v; }, false),
        color('background', () => part.bgColor, (v) => { part.bgColor = v; }, true),
        check('visible', () => part.visible, (v) => { part.visible = v; }),
        part.kind === 'field' ? check('locked', () => part.locked, (v) => { part.locked = v; }) : null as unknown as HTMLElement,
        part.kind === 'button' ? h('div', { class: 'row' }, h('label', null, 'style'), styleSel) : null as unknown as HTMLElement,
      );
    } else {
      sections.push(
        h('h3', { class: 'panel-title' }, 'card properties'),
        text('name', () => card.name, (v) => { card.name = v; }),
        color('background', () => card.bgColor, (v) => { card.bgColor = v; }, false),
        h('p', { class: 'hint' }, 'Click a part to edit it. Drag to move, drag the green corner to resize, arrow keys nudge (Shift = 10px), Delete removes it.'),
      );
    }

    // ---- script editor ----
    const tabs = h('div', { class: 'tabs', role: 'tablist' },
      ...([['part', part ? `${part.kind}` : ''], ['card', 'card'], ['stack', 'stack']] as const)
        .filter(([s]) => s !== 'part' || part)
        .map(([s, label]) => h('button', {
          class: `btn${this.scope === s ? ' active' : ''}`, role: 'tab', 'aria-selected': String(this.scope === s),
          onClick: () => { this.scope = s; this.renderInspector(); },
        }, s === 'part' ? label : label)));

    const holder = this.scriptHolder(this.scope)!;
    const gutter = h('pre', { class: 'gutter', 'aria-hidden': 'true' });
    const ta = h('textarea', { spellcheck: 'false', 'aria-label': `Script of ${holder.label}`, value: holder.get(), placeholder: 'on mouseUp\n  play "bell"\nend mouseUp' });
    const lint = h('div', { class: 'lint', 'aria-live': 'polite' });
    const explain = h('div', { class: 'explain', hidden: true });
    let errLine = 0;

    const drawGutter = (): void => {
      const n = ta.value.split('\n').length;
      gutter.replaceChildren(...Array.from({ length: n }, (_, i) => h('div', { class: i + 1 === errLine ? 'err' : '' }, String(i + 1))));
      gutter.scrollTop = ta.scrollTop;
    };
    const check_ = (): void => {
      const r = this.rt.parse(ta.value);
      if (!ta.value.trim()) { errLine = 0; lint.className = 'lint'; lint.textContent = 'Empty script. Messages: mouseUp, mouseEnter, openCard, closeCard'; }
      else if (r instanceof HyperTalkError) {
        errLine = r.line;
        lint.className = 'lint bad';
        lint.textContent = `✗ line ${r.line}: ${r.message}`;
      } else {
        errLine = 0;
        lint.className = 'lint ok';
        lint.textContent = `✓ ${r.handlers.length} handler${r.handlers.length === 1 ? '' : 's'}: ${r.handlers.map((x) => x.name).join(', ') || 'none'}`;
      }
      drawGutter();
    };
    lint.addEventListener('click', () => {
      if (!errLine) return;
      const lines = ta.value.split('\n');
      const start = lines.slice(0, errLine - 1).join('\n').length + (errLine > 1 ? 1 : 0);
      ta.focus();
      ta.setSelectionRange(start, start + (lines[errLine - 1]?.length ?? 0));
    });
    const onInput = (): void => { holder.set(ta.value); check_(); this.persist(); };
    ta.addEventListener('input', onInput);
    ta.addEventListener('scroll', () => { gutter.scrollTop = ta.scrollTop; });
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        const { selectionStart: s, selectionEnd: en } = ta;
        ta.setRangeText('  ', s, en, 'end');
        onInput();
      }
    });
    this.refreshers.push(() => { if (document.activeElement !== ta && ta.value !== holder.get()) { ta.value = holder.get(); check_(); } });

    const doFormat = (): void => {
      try {
        const s = parseScript(ta.value);
        ta.value = printScript(s);
        onInput();
      } catch (e) {
        if (e instanceof HyperTalkError) this.showError(`Can't format yet: line ${e.line}: ${e.message}`);
      }
    };
    const doExplain = (): void => {
      try {
        explain.hidden = false;
        explain.textContent = explainScript(parseScript(ta.value));
      } catch (e) {
        explain.textContent = e instanceof HyperTalkError ? `Fix this first. Line ${e.line}: ${e.message}` : String(e);
      }
    };
    const doTest = (): void => {
      this.clearError();
      this.rt.quiet = false;
      const target = this.scope === 'part' && part ? { kind: 'part' as const, id: part.id } : { kind: 'card' as const, id: card.id };
      const msg = (() => {
        const r = this.rt.parse(ta.value);
        if (r instanceof HyperTalkError) return 'mouseUp';
        const names = r.handlers.map((x) => x.name);
        return names.find((n) => n.toLowerCase() === 'mouseup') ?? names[0] ?? 'mouseUp';
      })();
      void this.rt.send(msg, target).then(() => { this.rt.quiet = this.mode === 'author'; this.queueRender(); });
    };

    sections.push(
      h('h3', { class: 'panel-title' }, `script · ${holder.label}`),
      tabs,
      h('div', { class: 'script-box' },
        h('div', { class: 'editor' }, gutter, ta),
        lint,
        h('div', { class: 'group' },
          h('button', { class: 'btn small', onClick: doFormat, title: 'Tidy up indentation' }, 'Format'),
          h('button', { class: 'btn small', onClick: doExplain, title: 'Explain this script in plain English' }, 'Explain'),
          h('button', { class: 'btn small', onClick: doTest, title: 'Run this script now' }, '▶ Run'),
          h('button', { class: 'btn small primary', onClick: () => this.openAi() }, '✨ AI')),
        explain),
    );

    this.inspector.replaceChildren(...sections.filter(Boolean));
    check_();
  }
}
