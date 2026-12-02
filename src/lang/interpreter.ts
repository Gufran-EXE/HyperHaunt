import { AbortedError, HyperTalkError } from './errors';
import type { Expr, Handler, Loop, PartRef, Stmt, Target, Value } from './ast';

/** A reference with its id already evaluated. `me` is resolved before reaching the host. */
export interface ResolvedRef {
  kind: 'button' | 'field' | 'card';
  id?: Value;
}

/** Everything the interpreter needs from the outside world. */
export interface Host {
  getProp(ref: ResolvedRef, prop: string): Value;
  setProp(ref: ResolvedRef, prop: string, value: Value): void;
  goTo(dest: { rel: 'next' | 'prev' | 'first' | 'last' } | { card: Value }): void;
  answer(message: string): Promise<void>;
  ask(question: string, def: string): Promise<string | null>;
  play(sound: string): void;
  beep(): void;
  effect(name: string): void;
  wait(ms: number): Promise<void>;
  count(what: 'cards' | 'buttons' | 'fields'): number;
}

export interface RunResult {
  /** True when the handler ended with `pass`, so the message continues up the hierarchy. */
  passed: boolean;
  returned?: Value;
}

export interface InterpreterOptions {
  maxSteps?: number;
  /** Yield to the event loop every N steps so the UI stays responsive. */
  yieldEvery?: number;
  random?: () => number;
}

type Signal =
  | undefined
  | { s: 'exit' }
  | { s: 'exitRepeat' }
  | { s: 'next' }
  | { s: 'pass' }
  | { s: 'return'; value?: Value };

interface Scope {
  vars: Map<string, Value>;
  globals: Set<string>;
  me: ResolvedRef;
  handlerName: string;
}

export function toStr(v: Value): string {
  if (typeof v === 'number') return formatNumber(v);
  return String(v);
}

export function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  return String(Number(n.toPrecision(15)));
}

export function isNumeric(v: Value): boolean {
  if (typeof v === 'number') return Number.isFinite(v);
  if (typeof v === 'boolean') return false;
  return /^\s*-?(\d+\.?\d*|\.\d+)\s*$/.test(v);
}

export class Interpreter {
  private globals = new Map<string, Value>();
  private steps = 0;
  private aborted = false;
  private readonly maxSteps: number;
  private readonly yieldEvery: number;
  private readonly random: () => number;

  constructor(private host: Host, opts: InterpreterOptions = {}) {
    this.maxSteps = opts.maxSteps ?? 200_000;
    this.yieldEvery = opts.yieldEvery ?? 500;
    this.random = opts.random ?? Math.random;
  }

  /** Make any running handler stop at its next step. */
  abort(): void { this.aborted = true; }

  resetGlobals(): void { this.globals.clear(); }

  async run(handler: Handler, args: Value[], me: ResolvedRef): Promise<RunResult> {
    this.steps = 0;
    this.aborted = false;
    const scope: Scope = { vars: new Map(), globals: new Set(), me, handlerName: handler.name };
    handler.params.forEach((p, i) => scope.vars.set(p.toLowerCase(), args[i] ?? ''));
    scope.vars.set('it', '');
    const sig = await this.block(handler.body, scope);
    if (sig && sig.s === 'pass') return { passed: true };
    if (sig && sig.s === 'return') return { passed: false, returned: sig.value };
    return { passed: false };
  }

  // ---------- statements ----------
  private async block(stmts: Stmt[], sc: Scope): Promise<Signal> {
    for (const s of stmts) {
      const sig = await this.stmt(s, sc);
      if (sig) return sig;
    }
    return undefined;
  }

  private async tick(line: number | undefined): Promise<void> {
    if (this.aborted) throw new AbortedError();
    if (++this.steps > this.maxSteps) {
      throw this.err('This script ran for too long. Is there a repeat loop that never ends?', line);
    }
    if (this.steps % this.yieldEvery === 0) await new Promise<void>((r) => setTimeout(r, 0));
  }

  private err(message: string, line: number | undefined): HyperTalkError {
    return new HyperTalkError(message, line ?? 0, 'runtime');
  }

  private async stmt(s: Stmt, sc: Scope): Promise<Signal> {
    await this.tick(s.line);
    try {
      return await this.exec(s, sc);
    } catch (e) {
      if (e instanceof HyperTalkError && e.line === 0 && s.line) throw new HyperTalkError(e.message, s.line, e.phase);
      if (e instanceof HyperTalkError || e instanceof AbortedError) throw e;
      throw this.err(e instanceof Error ? e.message : String(e), s.line);
    }
  }

  private async exec(s: Stmt, sc: Scope): Promise<Signal> {
    switch (s.t) {
      case 'put': {
        const v = this.eval(s.value, sc);
        this.store(s.target, v, s.mode, sc);
        return;
      }
      case 'get':
        sc.vars.set('it', this.eval(s.value, sc));
        return;
      case 'set': {
        const ref = this.resolve(s.of, sc);
        this.host.setProp(ref, s.prop, this.eval(s.value, sc));
        return;
      }
      case 'go': {
        if (s.dest.t === 'rel') this.host.goTo({ rel: s.dest.which });
        else this.host.goTo({ card: this.eval(s.dest.id, sc) });
        return;
      }
      case 'show': this.host.setProp(this.resolve(s.target, sc), 'visible', true); return;
      case 'hide': this.host.setProp(this.resolve(s.target, sc), 'visible', false); return;
      case 'answer': await this.host.answer(toStr(this.eval(s.msg, sc))); return;
      case 'ask': {
        const def = s.def ? toStr(this.eval(s.def, sc)) : '';
        const answer = await this.host.ask(toStr(this.eval(s.question, sc)), def);
        sc.vars.set('it', answer ?? '');
        return;
      }
      case 'play': this.host.play(toStr(this.eval(s.sound, sc))); return;
      case 'beep': this.host.beep(); return;
      case 'effect': this.host.effect(toStr(this.eval(s.name, sc))); return;
      case 'wait': {
        const n = this.num(this.eval(s.amount, sc));
        const ms = s.unit === 'seconds' ? n * 1000 : s.unit === 'ticks' ? (n * 1000) / 60 : n;
        await this.host.wait(Math.max(0, Math.min(ms, 30_000)));
        return;
      }
      case 'arith': {
        const cur = this.num(this.read(s.target, sc));
        const v = this.num(this.eval(s.value, sc));
        let r: number;
        if (s.op === 'add') r = cur + v;
        else if (s.op === 'subtract') r = cur - v;
        else if (s.op === 'multiply') r = cur * v;
        else {
          if (v === 0) throw this.err("Can't divide by zero", s.line);
          r = cur / v;
        }
        this.store(s.target, r, 'into', sc);
        return;
      }
      case 'global':
        for (const n of s.names) sc.globals.add(n.toLowerCase());
        return;
      case 'exit': return s.what === 'repeat' ? { s: 'exitRepeat' } : { s: 'exit' };
      case 'next': return { s: 'next' };
      case 'pass': return { s: 'pass' };
      case 'return': return { s: 'return', value: s.value ? this.eval(s.value, sc) : undefined };
      case 'if': {
        const branch = this.truthy(this.eval(s.cond, sc)) ? s.then : s.else;
        return this.block(branch, sc);
      }
      case 'repeat': return this.repeat(s.loop, s.body, sc);
    }
  }

  private async repeat(loop: Loop, body: Stmt[], sc: Scope): Promise<Signal> {
    const iterate = async (): Promise<'continue' | 'break' | Signal> => {
      await this.tick(undefined);
      const sig = await this.block(body, sc);
      if (!sig) return 'continue';
      if (sig.s === 'exitRepeat') return 'break';
      if (sig.s === 'next') return 'continue';
      return sig;
    };
    const handle = (r: 'continue' | 'break' | Signal): { stop: boolean; out?: Signal } => {
      if (r === 'continue') return { stop: false };
      if (r === 'break') return { stop: true };
      return { stop: true, out: r };
    };

    switch (loop.kind) {
      case 'forever':
        for (;;) {
          const h = handle(await iterate());
          if (h.stop) return h.out;
        }
      case 'times': {
        const n = Math.floor(this.num(this.eval(loop.count, sc)));
        for (let i = 0; i < n; i++) {
          const h = handle(await iterate());
          if (h.stop) return h.out;
        }
        return;
      }
      case 'while':
        while (this.truthy(this.eval(loop.cond, sc))) {
          const h = handle(await iterate());
          if (h.stop) return h.out;
        }
        return;
      case 'until':
        while (!this.truthy(this.eval(loop.cond, sc))) {
          const h = handle(await iterate());
          if (h.stop) return h.out;
        }
        return;
      case 'with': {
        const from = Math.floor(this.num(this.eval(loop.from, sc)));
        const to = Math.floor(this.num(this.eval(loop.to, sc)));
        const key = loop.v.toLowerCase();
        const step = loop.down ? -1 : 1;
        for (let i = from; loop.down ? i >= to : i <= to; i += step) {
          this.setVar(key, i, sc);
          const h = handle(await iterate());
          if (h.stop) return h.out;
        }
        return;
      }
    }
  }

  // ---------- variables and containers ----------
  private setVar(key: string, v: Value, sc: Scope): void {
    if (sc.globals.has(key)) this.globals.set(key, v);
    else sc.vars.set(key, v);
  }

  private getVar(name: string, sc: Scope): Value {
    const key = name.toLowerCase();
    const map = sc.globals.has(key) ? this.globals : sc.vars;
    const v = map.get(key);
    if (v === undefined) {
      if (sc.globals.has(key)) return '';
      throw this.err(`I can't find a variable called "${name}". Did you mean the text "${name}" in quotes?`, undefined);
    }
    return v;
  }

  private read(t: Target, sc: Scope): Value {
    return t.t === 'var' ? this.getVar(t.name, sc) : this.host.getProp(this.resolve(t.ref, sc), 'text');
  }

  private store(t: Target, v: Value, mode: 'into' | 'before' | 'after', sc: Scope): void {
    let out = v;
    if (mode !== 'into') {
      const existing = t.t === 'var' ? this.safeVar(t.name, sc) : toStr(this.read(t, sc));
      out = mode === 'before' ? toStr(v) + toStr(existing) : toStr(existing) + toStr(v);
    }
    if (t.t === 'var') this.setVar(t.name.toLowerCase(), out, sc);
    else this.host.setProp(this.resolve(t.ref, sc), 'text', out);
  }

  private safeVar(name: string, sc: Scope): Value {
    const key = name.toLowerCase();
    const map = sc.globals.has(key) ? this.globals : sc.vars;
    return map.get(key) ?? '';
  }

  private resolve(r: PartRef, sc: Scope): ResolvedRef {
    if (r.kind === 'me') return sc.me;
    if (r.kind === 'card' && !r.id) return { kind: 'card' };
    return { kind: r.kind, id: r.id ? this.eval(r.id, sc) : undefined };
  }

  // ---------- expressions ----------
  private num(v: Value): number {
    if (typeof v === 'number') return v;
    if (isNumeric(v)) return Number(v);
    throw this.err(`I expected a number but got "${toStr(v)}"`, undefined);
  }

  private truthy(v: Value): boolean {
    if (typeof v === 'boolean') return v;
    const s = String(v).trim().toLowerCase();
    if (s === 'true') return true;
    if (s === 'false') return false;
    throw this.err(`I expected true or false but got "${toStr(v)}"`, undefined);
  }

  private compare(a: Value, b: Value): number {
    if (isNumeric(a) && isNumeric(b)) {
      const x = Number(a), y = Number(b);
      return x < y ? -1 : x > y ? 1 : 0;
    }
    const x = toStr(a).toLowerCase(), y = toStr(b).toLowerCase();
    return x < y ? -1 : x > y ? 1 : 0;
  }

  private eval(e: Expr, sc: Scope): Value {
    switch (e.t) {
      case 'num': return e.v;
      case 'str': return e.v;
      case 'bool': return e.v;
      case 'var': return this.getVar(e.name, sc);
      case 'un':
        if (e.op === '-') return -this.num(this.eval(e.e, sc));
        return !this.truthy(this.eval(e.e, sc));
      case 'count': return this.host.count(e.what);
      case 'part': return this.host.getProp(this.resolve(e.ref, sc), 'text');
      case 'prop': return this.host.getProp(this.resolve(e.of, sc), e.prop);
      case 'call': return this.call(e.name, e.args.map((a) => this.eval(a, sc)));
      case 'bin': {
        if (e.op === 'and') return this.truthy(this.eval(e.l, sc)) && this.truthy(this.eval(e.r, sc));
        if (e.op === 'or') return this.truthy(this.eval(e.l, sc)) || this.truthy(this.eval(e.r, sc));
        const l = this.eval(e.l, sc);
        const r = this.eval(e.r, sc);
        switch (e.op) {
          case '=': return this.compare(l, r) === 0;
          case '<>': return this.compare(l, r) !== 0;
          case '<': return this.compare(l, r) < 0;
          case '>': return this.compare(l, r) > 0;
          case '<=': return this.compare(l, r) <= 0;
          case '>=': return this.compare(l, r) >= 0;
          case 'contains': return toStr(l).toLowerCase().includes(toStr(r).toLowerCase());
          case '&': return toStr(l) + toStr(r);
          case '&&': return toStr(l) + ' ' + toStr(r);
          case '+': return this.num(l) + this.num(r);
          case '-': return this.num(l) - this.num(r);
          case '*': return this.num(l) * this.num(r);
          case '/': {
            const d = this.num(r);
            if (d === 0) throw this.err("Can't divide by zero", undefined);
            return this.num(l) / d;
          }
          case 'div': {
            const d = this.num(r);
            if (d === 0) throw this.err("Can't divide by zero", undefined);
            return Math.trunc(this.num(l) / d);
          }
          case 'mod': {
            const d = this.num(r);
            if (d === 0) throw this.err("Can't divide by zero", undefined);
            const a = this.num(l);
            return a - d * Math.floor(a / d);
          }
          case '^': return Math.pow(this.num(l), this.num(r));
        }
      }
    }
  }

  private call(name: string, a: Value[]): Value {
    const need = (n: number): void => {
      if (a.length !== n) throw this.err(`${name}() needs ${n} value${n === 1 ? '' : 's'}`, undefined);
    };
    switch (name) {
      case 'random': {
        need(1);
        const n = Math.floor(this.num(a[0]));
        if (n < 1) throw this.err('random() needs a number of at least 1', undefined);
        return Math.floor(this.random() * n) + 1;
      }
      case 'length': need(1); return toStr(a[0]).length;
      case 'round': need(1); return Math.round(this.num(a[0]));
      case 'trunc': need(1); return Math.trunc(this.num(a[0]));
      case 'abs': need(1); return Math.abs(this.num(a[0]));
      case 'sqrt': {
        need(1);
        const n = this.num(a[0]);
        if (n < 0) throw this.err("Can't take the square root of a negative number", undefined);
        return Math.sqrt(n);
      }
      case 'min': need(2); return Math.min(this.num(a[0]), this.num(a[1]));
      case 'max': need(2); return Math.max(this.num(a[0]), this.num(a[1]));
      case 'upper': need(1); return toStr(a[0]).toUpperCase();
      case 'lower': need(1); return toStr(a[0]).toLowerCase();
      default:
        throw this.err(`I don't know a function called "${name}"`, undefined);
    }
  }
}
