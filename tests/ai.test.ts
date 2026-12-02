import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { translateOffline } from '../src/ai/offline';
import { translateWithAI, stripFences, type LlmConfig } from '../src/ai/llm';
import { explainScript } from '../src/ai/explain';
import { addToScript } from '../src/ai/merge';
import { parseScript } from '../src/lang/parser';

describe('offline translator', () => {
  const cases: Array<[string, RegExp[]]> = [
    ['When clicked, play the creak sound and go to the next card', [/on mouseUp/, /play "creak"/, /go to next card/]],
    ['Add 1 to the field "candles" and ring a bell', [/add 1 to field "candles"/, /play "bell"/]],
    ['When the card opens, thunder and shake the screen', [/on openCard/, /play "thunder"/, /visual effect "shake"/]],
    ['hide myself and say "Boo!"', [/hide me/, /answer "Boo!"/]],
    ['When the mouse hovers whisper and turn red', [/on mouseEnter/, /play "whisper"/, /set the backgroundColor of me to "red"/]],
    ['If field "candles" is at least 5, show the button "Ghost"', [/if field "candles" >= 5 then/, /show button "Ghost"/, /end if/]],
    ['go to a random card', [/go to card random\(the number of cards\)/]],
    ['wait 2 seconds then beep', [/wait 2 seconds/, /beep/]],
    ['go to card "Crypt"', [/go to card "Crypt"/]],
  ];
  for (const [text, patterns] of cases) {
    it(`understands: ${text}`, () => {
      const t = translateOffline(text);
      for (const p of patterns) expect(t.script).toMatch(p);
      expect(() => parseScript(t.script)).not.toThrow();
    });
  }

  it('says so when it does not understand', () => {
    const t = translateOffline('reticulate the splines');
    expect(t.warnings.join(' ')).toMatch(/didn't understand/);
    expect(() => parseScript(t.script)).not.toThrow();
  });

  it('property: output always parses, whatever the input', () => {
    fc.assert(
      fc.property(fc.oneof(fc.string({ maxLength: 80 }), fc.stringOf(fc.constantFrom('"', ' ', 'a', 'go', 'next', 'card', 'if', 'field', 'then', ',', '1', '\n', 'play', 'bell', '--'), { maxLength: 30 })), (text) => {
        const t = translateOffline(text);
        expect(() => parseScript(t.script)).not.toThrow();
        expect(t.script.endsWith('\n')).toBe(true);
      }),
      { numRuns: 500 },
    );
  });
});

describe('LLM translator (mock server)', () => {
  const cfg: LlmConfig = { baseUrl: 'http://x/v1', apiKey: 'k', model: 'm' };
  const reply = (content: string): Response => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });

  it('strips markdown fences', () => {
    expect(stripFences('```hypertalk\non a\nend a\n```')).toBe('on a\nend a\n');
  });

  it('accepts a valid script on the first try', async () => {
    const t = await translateWithAI('x', { parts: [] }, cfg, async () => reply('on mouseUp\n  beep\nend mouseUp'));
    expect(t.source).toBe('ai');
    expect(t.warnings).toEqual([]);
  });

  it('feeds parser errors back to the model for one repair', async () => {
    const bodies: string[] = [];
    const replies = ['```\non mouseUp\n  frobnicate\nend mouseUp\n```', 'on mouseUp\n  beep\nend mouseUp'];
    const t = await translateWithAI('x', { parts: [] }, cfg, async (_u, init) => {
      bodies.push(String(init.body));
      return reply(replies.shift()!);
    });
    expect(t.source).toBe('ai');
    expect(t.script).toContain('beep');
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toMatch(/error on line 2/);
  });

  it('falls back to the offline translator when the model keeps failing', async () => {
    const t = await translateWithAI('play the bell sound', { parts: [] }, cfg, async () => reply('this is not a script'));
    expect(t.source).toBe('offline');
    expect(t.script).toContain('play "bell"');
  });

  it('reports HTTP failures', async () => {
    await expect(translateWithAI('x', { parts: [] }, cfg, async () => new Response('no', { status: 401 }))).rejects.toThrow(/401/);
  });
});

describe('explain and merge', () => {
  it('explains a script in plain English', () => {
    const text = explainScript(parseScript('on mouseUp\n  add 1 to field "n"\n  if field "n" > 2 then play "bell"\nend mouseUp'));
    expect(text).toMatch(/When this is clicked/);
    expect(text).toMatch(/Add 1 to field "n"/);
    expect(text).toMatch(/If field "n" > 2/);
  });

  it('adds a new handler after existing ones, keeping comments', () => {
    const merged = addToScript('-- mine\non openCard\n  beep\nend openCard', 'on mouseUp\n  beep\nend mouseUp\n');
    expect(merged).toContain('-- mine');
    expect(parseScript(merged).handlers.map((h) => h.name)).toEqual(['openCard', 'mouseUp']);
  });

  it('merges bodies when the handler already exists', () => {
    const merged = addToScript('on mouseUp\n  beep\nend mouseUp', 'on mouseUp\n  play "bell"\nend mouseUp\n');
    const s = parseScript(merged);
    expect(s.handlers).toHaveLength(1);
    expect(s.handlers[0].body).toHaveLength(2);
  });
});
