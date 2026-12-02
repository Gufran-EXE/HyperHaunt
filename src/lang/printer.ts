import type { BinOp, Expr, Handler, Loop, PartRef, Script, Stmt, Target } from './ast';
import { PROP_DISPLAY } from './ast';

const PREC: Record<BinOp, number> = {
  or: 1, and: 2,
  '=': 4, '<>': 4, '<': 4, '>': 4, '<=': 4, '>=': 4, contains: 4,
  '&': 5, '&&': 5,
  '+': 6, '-': 6,
  '*': 7, '/': 7, div: 7, mod: 7,
  '^': 9,
};
const P_NOT = 3;
const P_UNARY = 8;
const P_ATOM = 10;

function prec(e: Expr): number {
  switch (e.t) {
    case 'bin': return PREC[e.op];
    case 'un': return e.op === 'not' ? P_NOT : P_UNARY;
    default: return P_ATOM;
  }
}

const STR_KEYWORDS: Record<string, string> = { '': 'empty', ' ': 'space', '"': 'quote', '\t': 'tab', '\n': 'cr' };

export function printString(s: string): string {
  if (s in STR_KEYWORDS) return STR_KEYWORDS[s];
  return `"${s.replace(/"/g, '""')}"`;
}

export function printExpr(e: Expr): string {
  switch (e.t) {
    case 'num': return String(e.v);
    case 'str': return printString(e.v);
    case 'bool': return e.v ? 'true' : 'false';
    case 'var': return e.name;
    case 'call': return `${e.name}(${e.args.map(printExpr).join(', ')})`;
    case 'count': return `the number of ${e.what}`;
    case 'part': return printRef(e.ref);
    case 'prop': return `the ${PROP_DISPLAY[e.prop] ?? e.prop} of ${printRef(e.of)}`;
    case 'un': {
      const inner = e.e;
      if (e.op === 'not') return `not ${prec(inner) < P_NOT ? `(${printExpr(inner)})` : printExpr(inner)}`;
      const needParens = prec(inner) < P_UNARY || (inner.t === 'un' && inner.op === '-');
      return `-${needParens ? `(${printExpr(inner)})` : printExpr(inner)}`;
    }
    case 'bin': {
      const p = PREC[e.op];
      const l = prec(e.l) < p ? `(${printExpr(e.l)})` : printExpr(e.l);
      const r = prec(e.r) <= p ? `(${printExpr(e.r)})` : printExpr(e.r);
      return `${l} ${e.op} ${r}`;
    }
  }
}

function printAtom(e: Expr): string {
  if (e.t === 'num' || e.t === 'str' || e.t === 'var') return printExpr(e);
  return `(${printExpr(e)})`;
}

export function printRef(r: PartRef): string {
  switch (r.kind) {
    case 'me': return 'me';
    case 'card': return r.id ? `card ${printAtom(r.id)}` : 'this card';
    default: return `${r.kind} ${printAtom(r.id ?? { t: 'str', v: '' })}`;
  }
}

function printTarget(t: Target): string {
  return t.t === 'var' ? t.name : printRef(t.ref);
}

function printLoop(l: Loop): string {
  switch (l.kind) {
    case 'forever': return 'repeat forever';
    case 'times': return `repeat ${printExpr(l.count)} times`;
    case 'while': return `repeat while ${printExpr(l.cond)}`;
    case 'until': return `repeat until ${printExpr(l.cond)}`;
    case 'with': return `repeat with ${l.v} = ${printExpr(l.from)} ${l.down ? 'down ' : ''}to ${printExpr(l.to)}`;
  }
}

function printStmts(stmts: Stmt[], indent: number, out: string[]): void {
  const pad = '  '.repeat(indent);
  for (const s of stmts) {
    switch (s.t) {
      case 'put': out.push(`${pad}put ${printExpr(s.value)} ${s.mode} ${printTarget(s.target)}`); break;
      case 'get': out.push(`${pad}get ${printExpr(s.value)}`); break;
      case 'set': out.push(`${pad}set the ${PROP_DISPLAY[s.prop] ?? s.prop} of ${printRef(s.of)} to ${printExpr(s.value)}`); break;
      case 'go':
        out.push(`${pad}go to ${s.dest.t === 'rel' ? `${s.dest.which === 'prev' ? 'previous' : s.dest.which} card` : `card ${printAtom(s.dest.id)}`}`);
        break;
      case 'show': out.push(`${pad}show ${printRef(s.target)}`); break;
      case 'hide': out.push(`${pad}hide ${printRef(s.target)}`); break;
      case 'answer': out.push(`${pad}answer ${printExpr(s.msg)}`); break;
      case 'ask': out.push(`${pad}ask ${printExpr(s.question)}${s.def ? ` with ${printExpr(s.def)}` : ''}`); break;
      case 'play': out.push(`${pad}play ${printExpr(s.sound)}`); break;
      case 'beep': out.push(`${pad}beep`); break;
      case 'wait': out.push(`${pad}wait ${printExpr(s.amount)} ${s.unit}`); break;
      case 'arith': {
        const v = printExpr(s.value);
        const t = printTarget(s.target);
        if (s.op === 'add') out.push(`${pad}add ${v} to ${t}`);
        else if (s.op === 'subtract') out.push(`${pad}subtract ${v} from ${t}`);
        else out.push(`${pad}${s.op} ${t} by ${v}`);
        break;
      }
      case 'effect': out.push(`${pad}visual effect ${printExpr(s.name)}`); break;
      case 'global': out.push(`${pad}global ${s.names.join(', ')}`); break;
      case 'exit': out.push(`${pad}exit ${s.what}`); break;
      case 'next': out.push(`${pad}next repeat`); break;
      case 'return': out.push(`${pad}return${s.value ? ' ' + printExpr(s.value) : ''}`); break;
      case 'pass': out.push(`${pad}pass`); break;
      case 'if':
        out.push(`${pad}if ${printExpr(s.cond)} then`);
        printStmts(s.then, indent + 1, out);
        if (s.else.length) {
          out.push(`${pad}else`);
          printStmts(s.else, indent + 1, out);
        }
        out.push(`${pad}end if`);
        break;
      case 'repeat':
        out.push(`${pad}${printLoop(s.loop)}`);
        printStmts(s.body, indent + 1, out);
        out.push(`${pad}end repeat`);
        break;
    }
  }
}

function printHandler(h: Handler, out: string[]): void {
  out.push(`on ${h.name}${h.params.length ? ' ' + h.params.join(', ') : ''}`);
  printStmts(h.body, 1, out);
  out.push(`end ${h.name}`);
}

/** Canonical formatting of a script. */
export function printScript(script: Script): string {
  const out: string[] = [];
  script.handlers.forEach((h, i) => {
    if (i > 0) out.push('');
    printHandler(h, out);
  });
  return out.join('\n') + (out.length ? '\n' : '');
}
