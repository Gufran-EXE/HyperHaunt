import { HyperTalkError } from './errors';
import { lex, type Token } from './lexer';
import type {
  BinOp, Expr, GoDest, Handler, Loop, PartRef, Script, Stmt, StmtBody, Target,
} from './ast';

const CONSTANTS: Record<string, string> = {
  empty: '',
  space: ' ',
  quote: '"',
  tab: '\t',
  cr: '\n',
};

/** Words that may follow a bare `card` reference and so can't be a card-name variable. */
const CARD_STOP_WORDS = [
  'to', 'into', 'before', 'after', 'by', 'from', 'then', 'else', 'and', 'or',
  'is', 'contains', 'mod', 'div', 'with', 'of',
];

const WAIT_UNITS: Record<string, 'ticks' | 'seconds' | 'milliseconds'> = {
  tick: 'ticks', ticks: 'ticks',
  second: 'seconds', seconds: 'seconds', sec: 'seconds', secs: 'seconds',
  millisecond: 'milliseconds', milliseconds: 'milliseconds', ms: 'milliseconds',
};

export function parseScript(src: string): Script {
  return new Parser(lex(src)).script();
}

class Parser {
  private pos = 0;
  constructor(private toks: Token[]) {}

  // ---------- token helpers ----------
  private get cur(): Token { return this.toks[this.pos]; }
  private peek(offset = 1): Token { return this.toks[Math.min(this.pos + offset, this.toks.length - 1)]; }
  private advance(): Token { return this.toks[this.pos++]; }
  private get line(): number { return this.cur.line; }

  private isId(lc: string): boolean { return this.cur.k === 'id' && this.cur.lc === lc; }
  private isOp(v: string): boolean { return this.cur.k === 'op' && this.cur.v === v; }
  private matchId(lc: string): boolean {
    if (this.isId(lc)) { this.pos++; return true; }
    return false;
  }
  private matchOp(v: string): boolean {
    if (this.isOp(v)) { this.pos++; return true; }
    return false;
  }
  private expectId(lc: string, hint?: string): void {
    if (!this.matchId(lc)) this.fail(`Expected "${lc}"${hint ? ' ' + hint : ''} but found ${this.describe(this.cur)}`);
  }
  private expectOp(v: string): void {
    if (!this.matchOp(v)) this.fail(`Expected "${v}" but found ${this.describe(this.cur)}`);
  }
  private describe(t: Token): string {
    switch (t.k) {
      case 'nl': return 'end of line';
      case 'eof': return 'end of script';
      case 'str': return `"${t.v}"`;
      case 'num': return String(t.v);
      case 'id': return `"${t.v}"`;
      case 'op': return `"${t.v}"`;
    }
  }
  private fail(msg: string, line = this.line): never {
    throw new HyperTalkError(msg, line);
  }
  private skipNewlines(): void {
    while (this.cur.k === 'nl') this.pos++;
  }
  private endOfStatement(): void {
    if (this.cur.k === 'nl') { this.pos++; return; }
    if (this.cur.k === 'eof') return;
    this.fail(`Unexpected ${this.describe(this.cur)} at the end of the command`);
  }
  private atBoundary(): boolean {
    return this.cur.k === 'nl' || this.cur.k === 'eof';
  }
  private identifier(what: string): string {
    if (this.cur.k !== 'id') this.fail(`Expected ${what} but found ${this.describe(this.cur)}`);
    return (this.advance() as Extract<Token, { k: 'id' }>).v;
  }

  // ---------- script / handlers ----------
  script(): Script {
    const handlers: Handler[] = [];
    this.skipNewlines();
    while (this.cur.k !== 'eof') {
      handlers.push(this.handler());
      this.skipNewlines();
    }
    return { handlers };
  }

  private handler(): Handler {
    const line = this.line;
    if (!this.isId('on')) this.fail(`A script is made of handlers: start with "on <message>" (found ${this.describe(this.cur)})`);
    this.pos++;
    const name = this.identifier('a message name after "on"');
    const params: string[] = [];
    if (this.cur.k === 'id') {
      params.push(this.identifier('a parameter name'));
      while (this.matchOp(',')) params.push(this.identifier('a parameter name'));
    }
    this.endOfStatement();
    const body = this.block(['end']);
    this.expectId('end');
    if (this.cur.k !== 'id' || this.cur.lc !== name.toLowerCase()) {
      this.fail(`Expected "end ${name}" to close the handler that started on line ${line}`);
    }
    this.pos++;
    this.endOfStatement();
    return { name, params, body, line };
  }

  private block(stops: string[]): Stmt[] {
    const out: Stmt[] = [];
    for (;;) {
      this.skipNewlines();
      if (this.cur.k === 'eof') this.fail('Unexpected end of script. A block is missing its "end"');
      if (this.cur.k === 'id' && stops.includes(this.cur.lc)) return out;
      out.push(this.statement());
    }
  }

  // ---------- statements ----------
  private statement(): Stmt {
    const line = this.line;
    const body = this.statementBody(false);
    return { ...body, line };
  }

  /** `inline` means a single-line `if ... then <cmd>`: no trailing newline is consumed. */
  private statementBody(inline: boolean): StmtBody {
    if (this.cur.k !== 'id') this.fail(`Expected a command but found ${this.describe(this.cur)}`);
    const word = this.cur.lc;
    const finish = (): void => { if (!inline) this.endOfStatement(); };

    switch (word) {
      case 'if': return this.ifStmt(inline);
      case 'repeat': return this.repeatStmt();
      case 'put': {
        this.pos++;
        const value = this.expr();
        let mode: 'into' | 'before' | 'after';
        if (this.matchId('into')) mode = 'into';
        else if (this.matchId('before')) mode = 'before';
        else if (this.matchId('after')) mode = 'after';
        else this.fail(`Expected "into", "before" or "after" in the put command but found ${this.describe(this.cur)}`);
        const target = this.target();
        finish();
        return { t: 'put', value, mode, target };
      }
      case 'get': {
        this.pos++;
        const value = this.expr();
        finish();
        return { t: 'get', value };
      }
      case 'set': {
        this.pos++;
        this.matchId('the');
        const prop = this.identifier('a property name').toLowerCase();
        this.expectId('of', '(for example: set the visible of button "x" to false)');
        const of = this.partRef();
        this.expectId('to');
        const value = this.expr();
        finish();
        return { t: 'set', prop, of, value };
      }
      case 'go': {
        this.pos++;
        this.matchId('to');
        const dest = this.goDest();
        finish();
        return { t: 'go', dest };
      }
      case 'show':
      case 'hide': {
        this.pos++;
        const target = this.partRef();
        finish();
        return { t: word, target };
      }
      case 'answer': {
        this.pos++;
        const msg = this.expr();
        finish();
        return { t: 'answer', msg };
      }
      case 'ask': {
        this.pos++;
        const question = this.expr();
        let def: Expr | undefined;
        if (this.matchId('with')) def = this.expr();
        finish();
        return def ? { t: 'ask', question, def } : { t: 'ask', question };
      }
      case 'play': {
        this.pos++;
        const sound = this.expr();
        finish();
        return { t: 'play', sound };
      }
      case 'beep':
        this.pos++;
        finish();
        return { t: 'beep' };
      case 'wait': {
        this.pos++;
        const amount = this.expr();
        let unit: 'ticks' | 'seconds' | 'milliseconds' = 'ticks';
        if (this.cur.k === 'id' && WAIT_UNITS[this.cur.lc]) unit = WAIT_UNITS[(this.advance() as Extract<Token, { k: 'id' }>).lc];
        finish();
        return { t: 'wait', amount, unit };
      }
      case 'add': {
        this.pos++;
        const value = this.expr();
        this.expectId('to');
        const target = this.target();
        finish();
        return { t: 'arith', op: 'add', value, target };
      }
      case 'subtract': {
        this.pos++;
        const value = this.expr();
        this.expectId('from');
        const target = this.target();
        finish();
        return { t: 'arith', op: 'subtract', value, target };
      }
      case 'multiply':
      case 'divide': {
        this.pos++;
        const target = this.target();
        this.expectId('by');
        const value = this.expr();
        finish();
        return { t: 'arith', op: word, value, target };
      }
      case 'visual': {
        this.pos++;
        this.expectId('effect');
        const name = this.expr();
        finish();
        return { t: 'effect', name };
      }
      case 'global': {
        this.pos++;
        const names = [this.identifier('a variable name')];
        while (this.matchOp(',')) names.push(this.identifier('a variable name'));
        finish();
        return { t: 'global', names };
      }
      case 'exit': {
        this.pos++;
        if (this.matchId('repeat')) { finish(); return { t: 'exit', what: 'repeat' }; }
        // "exit <handlerName>" or bare "exit"
        if (this.cur.k === 'id' && this.cur.lc !== 'else') this.pos++;
        finish();
        return { t: 'exit', what: 'handler' };
      }
      case 'next': {
        this.pos++;
        this.expectId('repeat');
        finish();
        return { t: 'next' };
      }
      case 'return': {
        this.pos++;
        let value: Expr | undefined;
        if (!this.atBoundary() && !this.isId('else')) value = this.expr();
        finish();
        return value ? { t: 'return', value } : { t: 'return' };
      }
      case 'pass': {
        this.pos++;
        if (this.cur.k === 'id' && this.cur.lc !== 'else') this.pos++;
        finish();
        return { t: 'pass' };
      }
      default:
        return this.fail(`I don't know the command "${this.cur.k === 'id' ? this.cur.v : ''}"`);
    }
  }

  private ifStmt(inline: boolean): StmtBody {
    this.expectId('if');
    const cond = this.expr();
    this.expectId('then');

    // Single-line form: if c then <command> [else <command>]
    if (!this.atBoundary()) {
      const thenStmt = this.inlineStmt();
      let elseStmts: Stmt[] = [];
      if (this.matchId('else')) elseStmts = [this.inlineStmt()];
      if (!inline) this.endOfStatement();
      return { t: 'if', cond, then: [thenStmt], else: elseStmts };
    }

    // Multi-line form
    this.endOfStatement();
    const thenBlock = this.block(['else', 'end']);
    let elseBlock: Stmt[] = [];
    if (this.matchId('else')) {
      if (this.isId('if')) {
        // else-if chain: the nested if consumes the shared "end if"
        const line = this.line;
        const nested = this.ifStmt(false);
        return { t: 'if', cond, then: thenBlock, else: [{ ...nested, line }] };
      }
      this.endOfStatement();
      elseBlock = this.block(['end']);
    }
    this.expectId('end');
    this.expectId('if', '(to close the if block)');
    if (!inline) this.endOfStatement();
    return { t: 'if', cond, then: thenBlock, else: elseBlock };
  }

  private inlineStmt(): Stmt {
    const line = this.line;
    const body = this.statementBody(true);
    return { ...body, line };
  }

  private repeatStmt(): StmtBody {
    this.expectId('repeat');
    let loop: Loop;
    if (this.matchId('forever')) loop = { kind: 'forever' };
    else if (this.matchId('while')) loop = { kind: 'while', cond: this.expr() };
    else if (this.matchId('until')) loop = { kind: 'until', cond: this.expr() };
    else if (this.matchId('with')) {
      const v = this.identifier('a counter variable');
      this.expectOp('=');
      const from = this.expr();
      const down = this.matchId('down');
      this.expectId('to');
      const to = this.expr();
      loop = { kind: 'with', v, from, to, down };
    } else {
      this.matchId('for');
      const count = this.expr();
      this.matchId('times');
      loop = { kind: 'times', count };
    }
    this.endOfStatement();
    const body = this.block(['end']);
    this.expectId('end');
    this.expectId('repeat', '(to close the repeat block)');
    this.endOfStatement();
    return { t: 'repeat', loop, body };
  }

  private goDest(): GoDest {
    const rel: Record<string, 'next' | 'prev' | 'first' | 'last'> = {
      next: 'next', prev: 'prev', previous: 'prev', first: 'first', last: 'last',
    };
    if (this.cur.k === 'id' && rel[this.cur.lc] && this.peek().k !== 'op') {
      const which = rel[(this.advance() as Extract<Token, { k: 'id' }>).lc];
      this.matchId('card');
      return { t: 'rel', which };
    }
    this.matchId('card');
    return { t: 'card', id: this.expr() };
  }

  private target(): Target {
    if (this.startsPartRef()) return { t: 'part', ref: this.partRef() };
    const name = this.identifier('a variable or a part (button/field) to put the value in');
    return { t: 'var', name };
  }

  // ---------- part references ----------
  private startsPartRef(): boolean {
    if (this.cur.k !== 'id') return false;
    const w = this.cur.lc;
    if (w === 'me' || w === 'button' || w === 'field') return true;
    if (w === 'card') return true;
    if (w === 'this' && this.peek().k === 'id' && (this.peek() as Extract<Token, { k: 'id' }>).lc === 'card') return true;
    return false;
  }

  private partRef(): PartRef {
    if (this.cur.k !== 'id') this.fail(`Expected button, field, card or me but found ${this.describe(this.cur)}`);
    const w = this.cur.lc;
    if (w === 'me') { this.pos++; return { kind: 'me' }; }
    if (w === 'this') {
      this.pos++;
      this.expectId('card');
      return { kind: 'card' };
    }
    if (w === 'button' || w === 'field') {
      this.pos++;
      return { kind: w, id: this.atom() };
    }
    if (w === 'card') {
      this.pos++;
      // "card field x" and "card button x" refer to parts on the current card
      if (this.isId('field') || this.isId('button')) return this.partRef();
      const next: Token = this.toks[this.pos];
      if (next.k === 'nl' || next.k === 'eof' || (next.k === 'op' && next.v !== '(')) return { kind: 'card' };
      if (next.k === 'id' && CARD_STOP_WORDS.includes(next.lc)) return { kind: 'card' };
      return { kind: 'card', id: this.atom() };
    }
    return this.fail(`Expected button, field, card or me but found ${this.describe(this.cur)}`);
  }

  /** A restricted expression: literal, variable or parenthesised expression. */
  private atom(): Expr {
    const t = this.cur;
    if (t.k === 'num') { this.pos++; return { t: 'num', v: t.v }; }
    if (t.k === 'str') { this.pos++; return { t: 'str', v: t.v }; }
    if (t.k === 'id' && !(t.lc in CONSTANTS) && t.lc !== 'true' && t.lc !== 'false') {
      this.pos++;
      return { t: 'var', name: t.v };
    }
    if (this.matchOp('(')) {
      const e = this.expr();
      this.expectOp(')');
      return e;
    }
    return this.fail(`Expected a name or number but found ${this.describe(t)}. Use quotes for names, like button "Open"`);
  }

  // ---------- expressions ----------
  expr(): Expr { return this.orExpr(); }

  private orExpr(): Expr {
    let l = this.andExpr();
    while (this.matchId('or')) l = { t: 'bin', op: 'or', l, r: this.andExpr() };
    return l;
  }

  private andExpr(): Expr {
    let l = this.notExpr();
    while (this.matchId('and')) l = { t: 'bin', op: 'and', l, r: this.notExpr() };
    return l;
  }

  private notExpr(): Expr {
    if (this.matchId('not')) return { t: 'un', op: 'not', e: this.notExpr() };
    return this.cmpExpr();
  }

  private cmpExpr(): Expr {
    let l = this.concatExpr();
    for (;;) {
      let op: BinOp | null = null;
      if (this.cur.k === 'op' && ['=', '<>', '<', '>', '<=', '>='].includes(this.cur.v)) {
        op = (this.advance() as Extract<Token, { k: 'op' }>).v as BinOp;
      } else if (this.isId('is')) {
        this.pos++;
        op = this.matchId('not') ? '<>' : '=';
      } else if (this.matchId('contains')) {
        op = 'contains';
      }
      if (!op) return l;
      l = { t: 'bin', op, l, r: this.concatExpr() };
    }
  }

  private concatExpr(): Expr {
    let l = this.addExpr();
    for (;;) {
      if (this.matchOp('&&')) l = { t: 'bin', op: '&&', l, r: this.addExpr() };
      else if (this.matchOp('&')) l = { t: 'bin', op: '&', l, r: this.addExpr() };
      else return l;
    }
  }

  private addExpr(): Expr {
    let l = this.mulExpr();
    for (;;) {
      if (this.matchOp('+')) l = { t: 'bin', op: '+', l, r: this.mulExpr() };
      else if (this.matchOp('-')) l = { t: 'bin', op: '-', l, r: this.mulExpr() };
      else return l;
    }
  }

  private mulExpr(): Expr {
    let l = this.unaryExpr();
    for (;;) {
      if (this.matchOp('*')) l = { t: 'bin', op: '*', l, r: this.unaryExpr() };
      else if (this.matchOp('/')) l = { t: 'bin', op: '/', l, r: this.unaryExpr() };
      else if (this.matchId('div')) l = { t: 'bin', op: 'div', l, r: this.unaryExpr() };
      else if (this.matchId('mod')) l = { t: 'bin', op: 'mod', l, r: this.unaryExpr() };
      else return l;
    }
  }

  private unaryExpr(): Expr {
    if (this.matchOp('-')) return { t: 'un', op: '-', e: this.unaryExpr() };
    return this.powExpr();
  }

  private powExpr(): Expr {
    let l = this.primary();
    while (this.matchOp('^')) l = { t: 'bin', op: '^', l, r: this.primary() };
    return l;
  }

  private primary(): Expr {
    const t = this.cur;
    switch (t.k) {
      case 'num': this.pos++; return { t: 'num', v: t.v };
      case 'str': this.pos++; return { t: 'str', v: t.v };
      case 'op':
        if (t.v === '(') {
          this.pos++;
          const e = this.expr();
          this.expectOp(')');
          return e;
        }
        return this.fail(`Expected a value but found "${t.v}"`);
      case 'nl':
      case 'eof':
        return this.fail('Expected a value but the line ended');
      case 'id': {
        const w = t.lc;
        if (w === 'true') { this.pos++; return { t: 'bool', v: true }; }
        if (w === 'false') { this.pos++; return { t: 'bool', v: false }; }
        if (w in CONSTANTS) { this.pos++; return { t: 'str', v: CONSTANTS[w] }; }
        if (w === 'the') return this.theExpr();
        if (this.startsPartRef()) return { t: 'part', ref: this.partRef() };
        this.pos++;
        if (this.isOp('(')) {
          this.pos++;
          const args: Expr[] = [];
          if (!this.isOp(')')) {
            args.push(this.expr());
            while (this.matchOp(',')) args.push(this.expr());
          }
          this.expectOp(')');
          return { t: 'call', name: t.lc, args };
        }
        return { t: 'var', name: t.v };
      }
    }
  }

  private theExpr(): Expr {
    this.expectId('the');
    const word = this.identifier('a property after "the"').toLowerCase();
    this.expectId('of', `(for example: the visible of button "x")`);
    if (word === 'number' && this.cur.k === 'id' && ['cards', 'buttons', 'fields'].includes(this.cur.lc)) {
      const what = (this.advance() as Extract<Token, { k: 'id' }>).lc as 'cards' | 'buttons' | 'fields';
      return { t: 'count', what };
    }
    return { t: 'prop', prop: word, of: this.partRef() };
  }
}
