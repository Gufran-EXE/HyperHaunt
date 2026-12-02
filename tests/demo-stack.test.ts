import { describe, expect, it } from 'vitest';
import { HyperTalkError } from '../src/lang/errors';
import { parseScript } from '../src/lang/parser';
import { printScript } from '../src/lang/printer';
import { stripLines } from '../src/lang/ast';
import { hauntedHouse } from '../src/stacks/haunted';
import { makeRuntime } from './helpers';

describe('demo stack: The Haunted House', () => {
  const stack = hauntedHouse();
  const scripts = [
    { where: 'stack', src: stack.script },
    ...stack.cards.flatMap((c) => [
      { where: `card ${c.name}`, src: c.script },
      ...c.parts.map((p) => ({ where: `${c.name}/${p.name}`, src: p.script })),
    ]),
  ].filter((s) => s.src.trim());

  it('every script parses, and formatting keeps its meaning', () => {
    expect(scripts.length).toBeGreaterThan(10);
    for (const s of scripts) {
      let ast;
      try { ast = parseScript(s.src); } catch (e) { throw new Error(`${s.where}: ${(e as HyperTalkError).message}`); }
      expect(stripLines(parseScript(printScript(ast))), s.where).toEqual(stripLines(ast));
    }
  });

  it('plays through the whole story without a single script error', async () => {
    const { rt, rec } = makeRuntime(hauntedHouse(), () => 0.1);
    await rt.startup();
    const click = async (cardName: string, partName: string): Promise<void> => {
      const idx = rt.stack.cards.findIndex((c) => c.name === cardName);
      if (rt.cardIndex !== idx) await rt.gotoCard(idx);
      const part = rt.card.parts.find((p) => p.name === partName)!;
      expect(part, `${cardName}/${partName}`).toBeDefined();
      await rt.send('mouseUp', { kind: 'part', id: part.id });
    };

    await click('Title', 'Enter');
    expect(rt.card.name).toBe('Foyer');
    expect(rt.card.parts.find((p) => p.name === 'status')!.text).toBe('Times you have entered the foyer: 1');

    await click('Foyer', 'Right Door'); // random() = 1 -> crypt
    expect(rt.card.name).toBe('Crypt');
    await click('Crypt', 'Coffin');
    expect(rt.card.parts.find((p) => p.name === 'result')!.text).toMatch(/empty/);
    expect(rec.effects).toContain('glitch');
    await click('Crypt', 'Run');
    expect(rt.card.name).toBe('Foyer');
    expect(rt.card.parts.find((p) => p.name === 'status')!.text).toBe('Times you have entered the foyer: 2');

    await click('Foyer', 'Left Door');
    expect(rt.card.name).toBe('Seance');
    const ghost = rt.card.parts.find((p) => p.name === 'Ghost')!;
    expect(ghost.visible).toBe(false);
    for (let i = 0; i < 5; i++) await click('Seance', 'Light a candle');
    expect(ghost.visible).toBe(true);
    // the ghost dodges three times, then can be caught
    for (let i = 0; i < 4; i++) await rt.send('mouseEnter', { kind: 'part', id: ghost.id });
    expect(rt.card.parts.find((p) => p.name === 'dodges')!.text).toBe('3');
    await click('Seance', 'Ghost');
    expect(rt.card.name).toBe('Foyer');

    await rt.gotoCard(0);
    await click('Title', 'Workshop');
    expect(rt.card.name).toBe('Workshop');
    await click('Workshop', 'Start');
    expect(rt.cardIndex).toBe(0);

    expect(rec.errors.map((e) => `${e.where}: ${e.err.message}`)).toEqual([]);
    expect(rec.sounds.length).toBeGreaterThan(5);
  });
});
