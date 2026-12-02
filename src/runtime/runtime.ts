import { AbortedError, HyperTalkError } from '../lang/errors';
import { Interpreter, type Host, type ResolvedRef } from '../lang/interpreter';
import { parseScript } from '../lang/parser';
import type { Handler, Script, Value } from '../lang/ast';
import { isNumeric, toStr } from '../lang/interpreter';
import type { Card, Part, Stack } from './model';

/** Everything the runtime needs from the UI. Tests supply a fake. */
export interface RuntimeIO {
  changed(): void;
  answer(message: string): Promise<void>;
  ask(question: string, def: string): Promise<string | null>;
  play(sound: string): void;
  beep(): void;
  effect(name: string): void;
  wait(ms: number): Promise<void>;
  error(err: HyperTalkError, where: string): void;
}

export type Target =
  | { kind: 'part'; id: string }
  | { kind: 'card'; id: string }
  | { kind: 'stack' };

const NAV_LIMIT = 25;

export class Runtime implements Host {
  cardIndex = 0;
  private interp: Interpreter;
  private cache = new Map<string, Script | HyperTalkError>();
  private navQueue: Array<{ fromId: string; toId: string }> = [];
  private depth = 0;

  constructor(public stack: Stack, private io: RuntimeIO, random?: () => number) {
    this.interp = new Interpreter(this, { random });
  }

  setStack(stack: Stack): void {
    this.stack = stack;
    this.cardIndex = 0;
    this.interp.resetGlobals();
    this.cache.clear();
  }

  get card(): Card { return this.stack.cards[this.cardIndex]; }

  stop(): void { this.interp.abort(); }

  // ---------- script parsing with cache ----------
  parse(src: string): Script | HyperTalkError {
    const hit = this.cache.get(src);
    if (hit) return hit;
    let result: Script | HyperTalkError;
    try {
      result = parseScript(src);
    } catch (e) {
      result = e instanceof HyperTalkError ? e : new HyperTalkError(String(e), 0);
    }
    if (this.cache.size > 500) this.cache.clear();
    this.cache.set(src, result);
    return result;
  }

  // ---------- finding things ----------
  findPartById(id: string): { part: Part; card: Card } | undefined {
    for (const card of this.stack.cards) {
      const part = card.parts.find((p) => p.id === id);
      if (part) return { part, card };
    }
    return undefined;
  }

  private findPart(ref: ResolvedRef): Part {
    const kind = ref.kind as 'button' | 'field';
    if (typeof ref.id === 'string' && ref.id.startsWith('#')) {
      const hit = this.findPartById(ref.id.slice(1));
      if (hit) return hit.part;
      throw new HyperTalkError(`That ${kind} no longer exists`, 0, 'runtime');
    }
    const ofKind = this.card.parts.filter((p) => p.kind === kind);
    const id = ref.id;
    if (typeof id === 'number' || (typeof id === 'string' && isNumeric(id))) {
      const p = ofKind[Number(id) - 1];
      if (p) return p;
    }
    const wanted = toStr(id ?? '').toLowerCase();
    const byName = ofKind.find((p) => p.name.toLowerCase() === wanted);
    if (byName) return byName;
    throw new HyperTalkError(`Can't find ${kind} "${toStr(id ?? '')}" on this card`, 0, 'runtime');
  }

  private findCard(ref: ResolvedRef): Card {
    if (ref.id === undefined) return this.card;
    if (typeof ref.id === 'string' && ref.id.startsWith('#')) {
      const c = this.stack.cards.find((x) => x.id === ref.id);
      if (c) return c;
    }
    return this.stack.cards[this.cardIndexFor(ref.id)];
  }

  private cardIndexFor(id: Value): number {
    if (typeof id === 'string' && id.startsWith('#')) {
      const i = this.stack.cards.findIndex((c) => '#' + c.id === id);
      if (i >= 0) return i;
    }
    if (typeof id === 'number' || (typeof id === 'string' && isNumeric(id))) {
      const i = Number(id) - 1;
      if (i >= 0 && i < this.stack.cards.length) return i;
    }
    const wanted = toStr(id).toLowerCase();
    const i = this.stack.cards.findIndex((c) => c.name.toLowerCase() === wanted);
    if (i >= 0) return i;
    throw new HyperTalkError(`Can't find card "${toStr(id)}"`, 0, 'runtime');
  }

  // ---------- Host implementation ----------
  getProp(ref: ResolvedRef, prop: string): Value {
    if (ref.kind === 'card') {
      const c = this.findCard(ref);
      switch (prop) {
        case 'name': case 'text': return c.name;
        case 'backgroundcolor': return c.bgColor;
        case 'number': return this.stack.cards.indexOf(c) + 1;
        default: throw new HyperTalkError(`A card has no property "${prop}"`, 0, 'runtime');
      }
    }
    const p = this.findPart(ref);
    switch (prop) {
      case 'text': return p.text;
      case 'name': return p.name;
      case 'visible': return p.visible;
      case 'left': return p.x;
      case 'top': return p.y;
      case 'width': return p.w;
      case 'height': return p.h;
      case 'textcolor': return p.textColor;
      case 'backgroundcolor': return p.bgColor;
      case 'fontsize': return p.fontSize;
      case 'locked': return p.locked;
      case 'number': return this.card.parts.filter((q) => q.kind === p.kind).indexOf(p) + 1;
      default: throw new HyperTalkError(`Unknown property "${prop}"`, 0, 'runtime');
    }
  }

  setProp(ref: ResolvedRef, prop: string, value: Value): void {
    const asNum = (): number => {
      if (typeof value === 'number') return value;
      if (isNumeric(value)) return Number(value);
      throw new HyperTalkError(`The ${prop} must be a number, not "${toStr(value)}"`, 0, 'runtime');
    };
    const asBool = (): boolean => {
      const s = toStr(value).toLowerCase();
      if (s === 'true') return true;
      if (s === 'false') return false;
      throw new HyperTalkError(`The ${prop} must be true or false, not "${toStr(value)}"`, 0, 'runtime');
    };
    const asColor = (): string => {
      const s = toStr(value).trim();
      const named: Record<string, string> = {
        red: '#ff3b3b', orange: '#ff9a3c', yellow: '#ffe14a', green: '#47e08a', blue: '#4aa3ff',
        purple: '#9b5cff', pink: '#ff6fb5', black: '#000000', white: '#ffffff', gray: '#888888',
        transparent: '',
      };
      if (s.toLowerCase() in named) return named[s.toLowerCase()];
      if (/^#[0-9a-fA-F]{3,8}$/.test(s)) return s;
      throw new HyperTalkError(`"${s}" is not a color. Use a name like red or a code like #ff0000`, 0, 'runtime');
    };

    if (ref.kind === 'card') {
      const c = this.findCard(ref);
      if (prop === 'name') c.name = toStr(value);
      else if (prop === 'backgroundcolor') c.bgColor = asColor() || c.bgColor;
      else throw new HyperTalkError(`A card's ${prop} can't be set`, 0, 'runtime');
      this.io.changed();
      return;
    }
    const p = this.findPart(ref);
    switch (prop) {
      case 'text': p.text = toStr(value).slice(0, 20_000); break;
      case 'name': p.name = toStr(value).slice(0, 200); break;
      case 'visible': p.visible = asBool(); break;
      case 'locked': p.locked = asBool(); break;
      case 'left': p.x = asNum(); break;
      case 'top': p.y = asNum(); break;
      case 'width': p.w = Math.max(8, asNum()); break;
      case 'height': p.h = Math.max(8, asNum()); break;
      case 'fontsize': p.fontSize = Math.min(200, Math.max(6, asNum())); break;
      case 'textcolor': p.textColor = asColor(); break;
      case 'backgroundcolor': p.bgColor = asColor(); break;
      default: throw new HyperTalkError(`The ${prop} of a ${p.kind} can't be set`, 0, 'runtime');
    }
    this.io.changed();
  }

  goTo(dest: { rel: 'next' | 'prev' | 'first' | 'last' } | { card: Value }): void {
    const n = this.stack.cards.length;
    let idx = this.cardIndex;
    if ('rel' in dest) {
      if (dest.rel === 'next') idx = (idx + 1) % n;
      else if (dest.rel === 'prev') idx = (idx - 1 + n) % n;
      else if (dest.rel === 'first') idx = 0;
      else idx = n - 1;
    } else {
      idx = this.cardIndexFor(dest.card);
    }
    this.navigate(idx);
  }

  /** Move to a card and queue closeCard/openCard messages. */
  navigate(idx: number): void {
    if (idx === this.cardIndex) return;
    const from = this.card;
    this.cardIndex = idx;
    this.navQueue.push({ fromId: from.id, toId: this.card.id });
    this.io.changed();
  }

  answer(m: string): Promise<void> { return this.io.answer(m); }
  ask(q: string, d: string): Promise<string | null> { return this.io.ask(q, d); }
  play(s: string): void { this.io.play(s); }
  beep(): void { this.io.beep(); }
  effect(n: string): void { this.io.effect(n); }
  wait(ms: number): Promise<void> { return this.io.wait(ms); }

  count(what: 'cards' | 'buttons' | 'fields'): number {
    if (what === 'cards') return this.stack.cards.length;
    return this.card.parts.filter((p) => p.kind === (what === 'buttons' ? 'button' : 'field')).length;
  }

  // ---------- messages ----------
  private chain(target: Target): Array<{ src: string; me: ResolvedRef; label: string }> {
    const cardMe = (c: Card): ResolvedRef => ({ kind: 'card', id: '#' + c.id });
    const out: Array<{ src: string; me: ResolvedRef; label: string }> = [];
    if (target.kind === 'part') {
      const hit = this.findPartById(target.id);
      if (hit) {
        out.push({ src: hit.part.script, me: { kind: hit.part.kind, id: '#' + hit.part.id }, label: `${hit.part.kind} "${hit.part.name}"` });
        out.push({ src: hit.card.script, me: cardMe(hit.card), label: `card "${hit.card.name}"` });
      }
    } else if (target.kind === 'card') {
      const c = this.stack.cards.find((x) => x.id === target.id);
      if (c) out.push({ src: c.script, me: cardMe(c), label: `card "${c.name}"` });
    }
    out.push({ src: this.stack.script, me: cardMe(this.card), label: `stack "${this.stack.name}"` });
    return out;
  }

  /** When true (author mode), moving between cards does not fire closeCard/openCard. */
  quiet = false;

  private async drainNav(): Promise<void> {
    let guard = 0;
    while (this.navQueue.length && guard++ < NAV_LIMIT) {
      const nav = this.navQueue.shift()!;
      if (this.quiet) continue;
      await this.dispatch('closeCard', { kind: 'card', id: nav.fromId }, []);
      await this.dispatch('openCard', { kind: 'card', id: nav.toId }, []);
    }
    this.navQueue.length = 0;
  }

  /** Send a message up the hierarchy: part, card, stack. Errors are reported through io.error. */
  async send(message: string, target: Target, args: Value[] = []): Promise<void> {
    if (this.depth > 0) return; // ignore events while another script is running
    this.depth++;
    try {
      await this.dispatch(message, target, args);
      await this.drainNav();
    } finally {
      this.depth--;
    }
  }

  /** Called by the UI for arrows and the card strip. */
  async gotoCard(idx: number): Promise<void> {
    if (this.depth > 0) return;
    this.depth++;
    try {
      this.navigate(idx);
      await this.drainNav();
    } finally {
      this.depth--;
    }
  }

  /** Fire openStack and the first openCard. */
  async startup(): Promise<void> {
    if (this.depth > 0 || this.quiet) return;
    this.depth++;
    try {
      await this.dispatch('openStack', { kind: 'stack' }, []);
      await this.dispatch('openCard', { kind: 'card', id: this.card.id }, []);
      await this.drainNav();
    } finally {
      this.depth--;
    }
  }

  private async dispatch(message: string, target: Target, args: Value[]): Promise<void> {
    const wanted = message.toLowerCase();
    for (const link of this.chain(target)) {
      if (!link.src.trim()) continue;
      const parsed = this.parse(link.src);
      if (parsed instanceof HyperTalkError) {
        // Only complain when the broken script could have handled this message.
        if (new RegExp(`\\bon\\s+${wanted}\\b`, 'i').test(link.src)) this.io.error(parsed, link.label);
        continue;
      }
      const handler: Handler | undefined = parsed.handlers.find((h) => h.name.toLowerCase() === wanted);
      if (!handler) continue;
      try {
        const res = await this.interp.run(handler, args, link.me);
        if (!res.passed) return;
      } catch (e) {
        if (e instanceof AbortedError) return;
        if (e instanceof HyperTalkError) { this.io.error(e, link.label); return; }
        throw e;
      }
    }
  }

  /** Run one line typed into the message box. */
  async runMessageBox(line: string): Promise<void> {
    const src = `on messageBox\n${line}\nend messageBox`;
    const parsed = this.parse(src);
    if (parsed instanceof HyperTalkError) {
      this.io.error(new HyperTalkError(parsed.message, Math.max(1, parsed.line - 1)), 'message box');
      return;
    }
    if (this.depth > 0) return;
    this.depth++;
    try {
      await this.interp.run(parsed.handlers[0], [], { kind: 'card', id: '#' + this.card.id });
      await this.drainNav();
    } catch (e) {
      if (e instanceof AbortedError) return;
      if (e instanceof HyperTalkError) this.io.error(new HyperTalkError(e.message, Math.max(1, e.line - 1), e.phase), 'message box');
      else throw e;
    } finally {
      this.navQueue.length = 0;
      this.depth--;
    }
  }
}
