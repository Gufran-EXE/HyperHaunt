import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { parseScript } from '../src/lang/parser';
import { printScript, printExpr } from '../src/lang/printer';
import { stripLines, type Expr, type Handler, type PartRef, type Script, type Stmt } from '../src/lang/ast';
import { HyperTalkError } from '../src/lang/errors';
import { makeRuntime } from './helpers';

// ---------- generators for random but valid ASTs ----------
const names = fc.constantFrom('x', 'y', 'total', 'Count', 'a1');
const strs = fc.stringOf(fc.constantFrom('a', 'b', ' ', '"', 'Z', '1', '!', '\t', '\n'), { maxLength: 6 });
const partNames = fc.constantFrom('Open', 'door', 'score', 'a b');
const leaf = fc.oneof<Expr>(
  fc.nat({ max: 1000 }).map((v) => ({ t: 'num', v })),
  fc.constantFrom(0.5, 2.25, 10.125).map((v) => ({ t: 'num', v } as Expr)),
  strs.map((v) => ({ t: 'str', v })),
  fc.boolean().map((v) => ({ t: 'bool', v })),
  names.map((name) => ({ t: 'var', name })),
  fc.constantFrom('cards', 'buttons', 'fields').map((what) => ({ t: 'count', what } as Expr)),
);
const refArb: fc.Arbitrary<PartRef> = fc.oneof(
  fc.constant<PartRef>({ kind: 'me' }),
  fc.constant<PartRef>({ kind: 'card' }),
  partNames.map((n) => ({ kind: 'button', id: { t: 'str', v: n } }) as PartRef),
  fc.nat({ max: 5 }).map((n) => ({ kind: 'field', id: { t: 'num', v: n } }) as PartRef),
);
const binOps = ['or', 'and', '=', '<>', '<', '>', '<=', '>=', 'contains', '&', '&&', '+', '-', '*', '/', 'div', 'mod', '^'] as const;
const exprArb: fc.Arbitrary<Expr> = fc.letrec<{ e: Expr }>((tie) => ({
  e: fc.oneof(
    { depthSize: 'small', maxDepth: 4 },
    leaf,
    fc.record({ t: fc.constant('bin' as const), op: fc.constantFrom(...binOps), l: tie('e'), r: tie('e') }),
    fc.record({ t: fc.constant('un' as const), op: fc.constantFrom('-' as const, 'not' as const), e: tie('e') }),
    fc.record({ t: fc.constant('call' as const), name: fc.constantFrom('random', 'abs', 'min'), args: fc.array(tie('e'), { maxLength: 2 }) }),
    fc.record({ t: fc.constant('prop' as const), prop: fc.constantFrom('visible', 'text', 'left'), of: refArb }),
    refArb.map((ref) => ({ t: 'part', ref }) as Expr),
  ),
})).e;

const stmtArb: fc.Arbitrary<Stmt> = fc.letrec<{ s: Stmt }>((tie) => ({
  s: fc.oneof(
    { depthSize: 'small', maxDepth: 2 },
    fc.record({ t: fc.constant('put' as const), value: exprArb, mode: fc.constantFrom('into' as const, 'before' as const, 'after' as const), target: fc.oneof(names.map((name) => ({ t: 'var' as const, name })), refArb.map((ref) => ({ t: 'part' as const, ref }))) }),
    fc.record({ t: fc.constant('get' as const), value: exprArb }),
    fc.record({ t: fc.constant('set' as const), prop: fc.constantFrom('visible', 'text', 'left'), of: refArb, value: exprArb }),
    fc.constantFrom('next', 'prev', 'first', 'last').map((which) => ({ t: 'go', dest: { t: 'rel', which } }) as Stmt),
    exprArb.map((id) => ({ t: 'go', dest: { t: 'card', id } }) as Stmt),
    refArb.map((target) => ({ t: 'show', target }) as Stmt),
    refArb.map((target) => ({ t: 'hide', target }) as Stmt),
    exprArb.map((msg) => ({ t: 'answer', msg }) as Stmt),
    fc.record({ t: fc.constant('ask' as const), question: exprArb, def: fc.option(exprArb, { nil: undefined }) }).map((s) => (s.def ? s : { t: 'ask', question: s.question }) as Stmt),
    exprArb.map((sound) => ({ t: 'play', sound }) as Stmt),
    fc.constant<Stmt>({ t: 'beep' }),
    fc.record({ t: fc.constant('wait' as const), amount: exprArb, unit: fc.constantFrom('ticks' as const, 'seconds' as const, 'milliseconds' as const) }),
    fc.record({ t: fc.constant('arith' as const), op: fc.constantFrom('add' as const, 'subtract' as const, 'multiply' as const, 'divide' as const), value: exprArb, target: names.map((name) => ({ t: 'var' as const, name })) }),
    exprArb.map((name) => ({ t: 'effect', name }) as Stmt),
    fc.record({ t: fc.constant('if' as const), cond: exprArb, then: fc.array(tie('s'), { maxLength: 2 }), else: fc.array(tie('s'), { maxLength: 2 }) }),
    fc.record({
      t: fc.constant('repeat' as const),
      loop: fc.oneof<fc.Arbitrary<import('../src/lang/ast').Loop>>(
        fc.constant({ kind: 'forever' as const }),
        exprArb.map((count) => ({ kind: 'times' as const, count })),
        exprArb.map((cond) => ({ kind: 'while' as const, cond })),
        exprArb.map((cond) => ({ kind: 'until' as const, cond })),
        fc.record({ kind: fc.constant('with' as const), v: names, from: exprArb, to: exprArb, down: fc.boolean() }),
      ),
      body: fc.array(tie('s'), { maxLength: 2 }),
    }),
    fc.record({ t: fc.constant('global' as const), names: fc.array(names, { minLength: 1, maxLength: 2 }) }),
    fc.constantFrom<Stmt>({ t: 'exit', what: 'handler' }, { t: 'exit', what: 'repeat' }, { t: 'next' }, { t: 'pass' }, { t: 'return' }),
    exprArb.map((value) => ({ t: 'return', value }) as Stmt),
  ),
})).s;

const handlerArb: fc.Arbitrary<Handler> = fc.record({
  name: fc.constantFrom('mouseUp', 'openCard', 'doIt'),
  params: fc.array(names, { maxLength: 2 }),
  body: fc.array(stmtArb, { maxLength: 4 }),
});
const scriptArb: fc.Arbitrary<Script> = fc.array(handlerArb, { maxLength: 3 }).map((handlers) => ({ handlers }));

describe('parser/printer (property-based)', () => {
  it('print then parse returns the same AST', () => {
    fc.assert(
      fc.property(scriptArb, (script) => {
        const text = printScript(script);
        const back = parseScript(text);
        expect(stripLines(back)).toEqual(stripLines(script));
      }),
      { numRuns: 400 },
    );
  });

  it('formatting is idempotent', () => {
    fc.assert(
      fc.property(scriptArb, (script) => {
        const once = printScript(parseScript(printScript(script)));
        expect(printScript(parseScript(once))).toBe(once);
      }),
      { numRuns: 200 },
    );
  });

  it('the parser never throws anything but HyperTalkError on arbitrary text', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 120 }), (src) => {
        try {
          parseScript(src);
        } catch (e) {
          expect(e).toBeInstanceOf(HyperTalkError);
        }
      }),
      { numRuns: 500 },
    );
  });
});

describe('parser', () => {
  it('parses single-line and multi-line if, else-if chains', () => {
    const s = parseScript(`on mouseUp
  if 1 < 2 then answer "a" else answer "b"
  if x = 1 then
    beep
  else if x = 2 then
    play "bell"
  else
    answer "c"
  end if
end mouseUp`);
    expect(s.handlers[0].body).toHaveLength(2);
  });

  it('reports the line of a syntax error', () => {
    try {
      parseScript('on mouseUp\n  answer "ok"\n  frobnicate\nend mouseUp');
      throw new Error('should fail');
    } catch (e) {
      expect(e).toBeInstanceOf(HyperTalkError);
      expect((e as HyperTalkError).line).toBe(3);
    }
  });

  it('handles comments, line continuation, and doubled quotes', () => {
    const s = parseScript('on a -- comment\n  answer "say ""hi""" & ¬\n    "!"\nend a');
    expect(printExpr((s.handlers[0].body[0] as { msg: Expr }).msg)).toBe('"say ""hi""" & "!"');
  });

  it('requires matching end names', () => {
    expect(() => parseScript('on a\nend b')).toThrow(HyperTalkError);
  });
});

// ---------- interpreter ----------
async function evalExpr(expr: string, random?: () => number): Promise<unknown> {
  const { rt, rec } = makeRuntime(undefined, random);
  rt.stack.cards[0].script = `on mouseUp\n  put ${expr} into field "score"\nend mouseUp`;
  await rt.send('mouseUp', { kind: 'card', id: rt.stack.cards[0].id });
  if (rec.errors.length) throw rec.errors[0].err;
  return rt.stack.cards[0].parts[0].text;
}

describe('interpreter', () => {
  it('does arithmetic with precedence', async () => {
    expect(await evalExpr('2 + 3 * 4')).toBe('14');
    expect(await evalExpr('(2 + 3) * 4')).toBe('20');
    expect(await evalExpr('2 ^ 3 ^ 2')).toBe('64');
    expect(await evalExpr('-2 ^ 2')).toBe('-4');
    expect(await evalExpr('17 mod 5')).toBe('2');
    expect(await evalExpr('17 div 5')).toBe('3');
    expect(await evalExpr('0.1 + 0.2')).toBe('0.3');
  });

  it('concatenates and compares strings case-insensitively', async () => {
    expect(await evalExpr('"a" & "b"')).toBe('ab');
    expect(await evalExpr('"a" && "b"')).toBe('a b');
    expect(await evalExpr('"Boo" = "boo"')).toBe('true');
    expect(await evalExpr('"haunted house" contains "HOUSE"')).toBe('true');
    expect(await evalExpr('10 > 9')).toBe('true');
    expect(await evalExpr('"10" > "9"')).toBe('true'); // numeric strings compare as numbers
  });

  it('property: integer arithmetic matches JavaScript', async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: -500, max: 500 }), fc.integer({ min: -500, max: 500 }), fc.integer({ min: 1, max: 50 }), async (a, b, c) => {
        const lit = (n: number): string => (n < 0 ? `(${n})` : String(n));
        expect(await evalExpr(`${lit(a)} + ${lit(b)} * ${c}`)).toBe(String(a + b * c));
        expect(await evalExpr(`(${lit(a)} - ${lit(b)}) div ${c}`)).toBe(String(Math.trunc((a - b) / c)));
      }),
      { numRuns: 60 },
    );
  });

  it('property: mod result is within [0, n) for positive n', async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: -300, max: 300 }), fc.integer({ min: 1, max: 40 }), async (a, n) => {
        const r = Number(await evalExpr(`(${a}) mod ${n}`));
        expect(r).toBeGreaterThanOrEqual(0);
        expect(r).toBeLessThan(n);
        expect((a - r) % n === 0).toBe(true);
      }),
      { numRuns: 60 },
    );
  });

  it('random(n) stays in 1..n', async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 20 }), fc.double({ min: 0, max: 0.999999, noNaN: true }), async (n, r) => {
        const v = Number(await evalExpr(`random(${n})`, () => r));
        expect(v).toBeGreaterThanOrEqual(1);
        expect(v).toBeLessThanOrEqual(n);
      }),
      { numRuns: 60 },
    );
  });

  it('runs loops, conditionals, handlers params and globals', async () => {
    const { rt, rec } = makeRuntime();
    const c = rt.stack.cards[0];
    c.script = `on mouseUp
  put 0 into total
  repeat with i = 1 to 10
    if i mod 2 = 0 then next repeat
    add i to total
  end repeat
  repeat 3 times
    add 1 to total
  end repeat
  put total into field "score"
  global g
  put "set" into g
  answer g
end mouseUp`;
    await rt.send('mouseUp', { kind: 'card', id: c.id });
    expect(rec.errors).toEqual([]);
    expect(c.parts[0].text).toBe('28'); // 1+3+5+7+9 = 25, plus 3
    expect(rec.answers).toEqual(['set']);
  });

  it('exit repeat and repeat until work', async () => {
    const { rt, rec } = makeRuntime();
    const c = rt.stack.cards[0];
    c.script = `on mouseUp
  put 0 into n
  repeat forever
    add 1 to n
    if n >= 7 then exit repeat
  end repeat
  repeat until n >= 20
    add 5 to n
  end repeat
  put n into field "score"
end mouseUp`;
    await rt.send('mouseUp', { kind: 'card', id: c.id });
    expect(rec.errors).toEqual([]);
    expect(c.parts[0].text).toBe('22');
  });

  it('gives friendly runtime errors with line numbers', async () => {
    const { rt, rec } = makeRuntime();
    const c = rt.stack.cards[0];
    c.script = 'on mouseUp\n  answer "hi"\n  put 1 / 0 into x\nend mouseUp';
    await rt.send('mouseUp', { kind: 'card', id: c.id });
    expect(rec.errors).toHaveLength(1);
    expect(rec.errors[0].err.line).toBe(3);
    expect(rec.errors[0].err.message).toMatch(/divide by zero/i);
  });

  it('stops runaway loops instead of hanging', async () => {
    const { rt, rec } = makeRuntime();
    const c = rt.stack.cards[0];
    c.script = 'on mouseUp\n  repeat forever\n    add 1 to n\n  end repeat\nend mouseUp';
    await rt.send('mouseUp', { kind: 'card', id: c.id });
    expect(rec.errors).toHaveLength(1);
  });

  it('bubbles messages from button to card to stack, and honors pass', async () => {
    const { rt, rec } = makeRuntime();
    const card = rt.stack.cards[0];
    const btn = card.parts[1];
    btn.script = 'on mouseUp\n  answer "button"\n  pass mouseUp\nend mouseUp';
    card.script = 'on mouseUp\n  answer "card"\nend mouseUp';
    rt.stack.script = 'on mouseUp\n  answer "stack"\nend mouseUp';
    await rt.send('mouseUp', { kind: 'part', id: btn.id });
    expect(rec.answers).toEqual(['button', 'card']);
  });

  it('navigates and fires closeCard/openCard', async () => {
    const { rt, rec } = makeRuntime();
    const [a, b] = rt.stack.cards;
    a.script = 'on closeCard\n  answer "bye"\nend closeCard\n\non mouseUp\n  go to next card\nend mouseUp';
    b.script = 'on openCard\n  answer "hello"\nend openCard';
    await rt.send('mouseUp', { kind: 'card', id: a.id });
    expect(rt.cardIndex).toBe(1);
    expect(rec.answers).toEqual(['bye', 'hello']);
    await rt.runMessageBox('go to card "Three"');
    expect(rt.cardIndex).toBe(2);
    await rt.runMessageBox('go to card 99');
    expect(rec.errors.at(-1)?.err.message).toMatch(/Can't find card/);
  });

  it('sets and reads properties through me', async () => {
    const { rt, rec } = makeRuntime();
    const btn = rt.stack.cards[0].parts[1];
    btn.script = 'on mouseUp\n  set the textColor of me to "red"\n  set the left of me to the left of me + 10\n  put the name of me into field "score"\n  hide me\nend mouseUp';
    const left = btn.x;
    await rt.send('mouseUp', { kind: 'part', id: btn.id });
    expect(rec.errors).toEqual([]);
    expect(btn.x).toBe(left + 10);
    expect(btn.visible).toBe(false);
    expect(rt.stack.cards[0].parts[0].text).toBe('go');
  });
});
