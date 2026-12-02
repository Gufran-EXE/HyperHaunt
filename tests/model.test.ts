import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { deserializeStack, newCard, newPart, parseStack, serializeStack, StackFormatError, type Stack } from '../src/runtime/model';
import { hauntedHouse } from '../src/stacks/haunted';

const color = fc.constantFrom('', '#000000', '#ff9a3c', '#abc');
const partArb = fc.record({
  kind: fc.constantFrom('button' as const, 'field' as const),
  name: fc.string({ maxLength: 12 }),
  text: fc.string({ maxLength: 30 }),
  x: fc.integer({ min: -500, max: 900 }),
  y: fc.integer({ min: -500, max: 900 }),
  w: fc.integer({ min: 8, max: 800 }),
  h: fc.integer({ min: 8, max: 800 }),
  visible: fc.boolean(),
  locked: fc.boolean(),
  textColor: color,
  bgColor: color,
  fontSize: fc.integer({ min: 6, max: 120 }),
  style: fc.constantFrom('solid' as const, 'outline' as const, 'plain' as const),
  script: fc.string({ maxLength: 40 }),
}).map((o) => newPart(o.kind, o));

const stackArb: fc.Arbitrary<Stack> = fc
  .record({
    name: fc.string({ minLength: 1, maxLength: 12 }),
    script: fc.string({ maxLength: 30 }),
    cards: fc.array(fc.record({ name: fc.string({ maxLength: 10 }), parts: fc.array(partArb, { maxLength: 4 }) }), { minLength: 1, maxLength: 4 }),
  })
  .map(({ name, script, cards }) => ({
    version: 1 as const, name, script,
    cards: cards.map((c) => newCard(c.name, { parts: c.parts, bgColor: '#123456' })),
  }));

describe('stack model', () => {
  it('property: serialize then deserialize is lossless', () => {
    fc.assert(
      fc.property(stackArb, (stack) => {
        expect(deserializeStack(serializeStack(stack))).toEqual(stack);
      }),
      { numRuns: 200 },
    );
  });

  it('property: parseStack never throws anything but StackFormatError, and results are always sane', () => {
    fc.assert(
      fc.property(fc.jsonValue(), (value) => {
        try {
          const s = parseStack(value);
          expect(s.cards.length).toBeGreaterThan(0);
          const ids = s.cards.flatMap((c) => [c.id, ...c.parts.map((p) => p.id)]);
          expect(new Set(ids).size).toBe(ids.length);
        } catch (e) {
          expect(e).toBeInstanceOf(StackFormatError);
        }
      }),
      { numRuns: 400 },
    );
  });

  it('clamps hostile values and strips bad colors', () => {
    const s = parseStack({
      cards: [{ parts: [{ kind: 'button', x: 1e12, w: -5, fontSize: 9999, textColor: 'url(javascript:alert(1))', bgColor: 'red; background:url(x)' }] }],
    });
    const p = s.cards[0].parts[0];
    expect(p.x).toBeLessThanOrEqual(4000);
    expect(p.w).toBeGreaterThanOrEqual(8);
    expect(p.fontSize).toBeLessThanOrEqual(200);
    expect(p.textColor).toMatch(/^#/);
    expect(p.bgColor).toMatch(/^(#[0-9a-f]{3,8})?$/i);
  });

  it('rejects non-stacks', () => {
    expect(() => deserializeStack('not json')).toThrow(StackFormatError);
    expect(() => parseStack({ cards: [] })).toThrow(StackFormatError);
    expect(() => parseStack(null)).toThrow(StackFormatError);
  });

  it('the demo stack round-trips', () => {
    const s = hauntedHouse();
    expect(deserializeStack(serializeStack(s))).toEqual(s);
  });
});
