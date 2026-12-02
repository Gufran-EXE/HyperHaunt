/** Deterministic, offline "explain this script in plain English". */
import type { Expr, Handler, Loop, PartRef, Script, Stmt, Target } from '../lang/ast';
import { printExpr, printRef } from '../lang/printer';

const WHEN: Record<string, string> = {
  mouseup: 'When this is clicked',
  mouseenter: 'When the mouse moves over this',
  mouseleave: 'When the mouse leaves this',
  opencard: 'When you arrive on this card',
  closecard: 'When you leave this card',
  openstack: 'When the stack opens',
};

function ref(r: PartRef): string {
  return r.kind === 'me' ? 'this part' : printRef(r);
}
function tgt(t: Target): string {
  return t.t === 'var' ? `the variable ${t.name}` : ref(t.ref);
}
function ex(e: Expr): string {
  return printExpr(e);
}
function loopText(l: Loop): string {
  switch (l.kind) {
    case 'forever': return 'Repeat forever (until something says exit repeat)';
    case 'times': return `Repeat ${ex(l.count)} times`;
    case 'while': return `Keep repeating while ${ex(l.cond)}`;
    case 'until': return `Keep repeating until ${ex(l.cond)}`;
    case 'with': return `Count ${l.v} from ${ex(l.from)} ${l.down ? 'down ' : ''}to ${ex(l.to)}, repeating each time`;
  }
}

function stmts(list: Stmt[], depth: number, out: string[]): void {
  const pad = '  '.repeat(depth);
  const line = (t: string): void => { out.push(`${pad}• ${t}`); };
  for (const s of list) {
    switch (s.t) {
      case 'put':
        line(s.mode === 'into' ? `Put ${ex(s.value)} into ${tgt(s.target)}` : `Put ${ex(s.value)} ${s.mode} what is already in ${tgt(s.target)}`);
        break;
      case 'get': line(`Work out ${ex(s.value)} and keep it in "it"`); break;
      case 'set': line(`Change the ${s.prop} of ${ref(s.of)} to ${ex(s.value)}`); break;
      case 'go':
        line(s.dest.t === 'rel' ? `Go to the ${s.dest.which === 'prev' ? 'previous' : s.dest.which} card` : `Go to card ${ex(s.dest.id)}`);
        break;
      case 'show': line(`Show ${ref(s.target)}`); break;
      case 'hide': line(`Hide ${ref(s.target)}`); break;
      case 'answer': line(`Pop up a message: ${ex(s.msg)}`); break;
      case 'ask': line(`Ask the visitor ${ex(s.question)} and keep the reply in "it"`); break;
      case 'play': line(`Play the sound ${ex(s.sound)}`); break;
      case 'beep': line('Beep'); break;
      case 'wait': line(`Wait ${ex(s.amount)} ${s.unit}`); break;
      case 'arith': {
        const v = ex(s.value);
        const t = tgt(s.target);
        line(s.op === 'add' ? `Add ${v} to ${t}` : s.op === 'subtract' ? `Subtract ${v} from ${t}` : s.op === 'multiply' ? `Multiply ${t} by ${v}` : `Divide ${t} by ${v}`);
        break;
      }
      case 'effect': line(`Play the visual effect ${ex(s.name)}`); break;
      case 'global': line(`Share ${s.names.join(', ')} with every script (global)`); break;
      case 'exit': line(s.what === 'repeat' ? 'Leave the loop' : 'Stop this script'); break;
      case 'next': line('Skip to the next round of the loop'); break;
      case 'pass': line('Pass the message on to the next level (card, then stack)'); break;
      case 'return': line(s.value ? `Stop and give back ${ex(s.value)}` : 'Stop here'); break;
      case 'if':
        line(`If ${ex(s.cond)}:`);
        stmts(s.then, depth + 1, out);
        if (s.else.length) {
          out.push(`${pad}  otherwise:`);
          stmts(s.else, depth + 1, out);
        }
        break;
      case 'repeat':
        line(`${loopText(s.loop)}:`);
        stmts(s.body, depth + 1, out);
        break;
    }
  }
}

function handler(h: Handler, out: string[]): void {
  const when = WHEN[h.name.toLowerCase()] ?? `When the "${h.name}" message arrives`;
  out.push(`${when}:`);
  if (!h.body.length) out.push('  • (does nothing yet)');
  stmts(h.body, 1, out);
}

export function explainScript(script: Script): string {
  if (!script.handlers.length) return 'This script is empty.';
  const out: string[] = [];
  script.handlers.forEach((h, i) => {
    if (i) out.push('');
    handler(h, out);
  });
  return out.join('\n');
}
