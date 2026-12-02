import { HyperTalkError } from '../src/lang/errors';
import { Runtime, type RuntimeIO } from '../src/runtime/runtime';
import { newCard, newPart, newStack, type Stack } from '../src/runtime/model';

export interface Recorder {
  io: RuntimeIO;
  answers: string[];
  sounds: string[];
  effects: string[];
  errors: Array<{ err: HyperTalkError; where: string }>;
  asks: string[];
  askReply: string | null;
}

export function recorder(): Recorder {
  const r: Recorder = {
    answers: [], sounds: [], effects: [], errors: [], asks: [], askReply: 'reply',
    io: undefined as unknown as RuntimeIO,
  };
  r.io = {
    changed() {},
    async answer(m) { r.answers.push(m); },
    async ask(q) { r.asks.push(q); return r.askReply; },
    play(s) { r.sounds.push(s); },
    beep() { r.sounds.push('beep'); },
    effect(n) { r.effects.push(n); },
    async wait() {},
    error(err, where) { r.errors.push({ err, where }); },
  };
  return r;
}

export function testStack(): Stack {
  const s = newStack('Test');
  s.cards = [newCard('One'), newCard('Two'), newCard('Three')];
  s.cards[0].parts = [
    newPart('field', { name: 'score', text: '0' }),
    newPart('button', { name: 'go', text: 'Go' }),
  ];
  return s;
}

export function makeRuntime(stack = testStack(), random?: () => number) {
  const rec = recorder();
  const rt = new Runtime(stack, rec.io, random);
  return { rt, rec };
}
