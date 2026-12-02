/** The data model of a stack, plus safe (de)serialisation. */

export const CARD_W = 640;
export const CARD_H = 400;

export type PartKind = 'button' | 'field';
export type ButtonStyle = 'solid' | 'outline' | 'plain';

export interface Part {
  id: string;
  kind: PartKind;
  name: string;
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  visible: boolean;
  locked: boolean; // fields only: locked fields can't be typed into in browse mode
  textColor: string;
  bgColor: string; // '' = transparent
  fontSize: number;
  style: ButtonStyle;
  script: string;
}

export interface Card {
  id: string;
  name: string;
  bgColor: string;
  script: string;
  parts: Part[];
}

export interface Stack {
  version: 1;
  name: string;
  script: string;
  cards: Card[];
}

let counter = 0;
export function uid(prefix = 'id'): string {
  counter++;
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function newPart(kind: PartKind, over: Partial<Part> = {}): Part {
  const base: Part = {
    id: uid('p'),
    kind,
    name: kind === 'button' ? 'New Button' : 'New Field',
    text: kind === 'button' ? 'Click me' : '',
    x: 40,
    y: 40,
    w: kind === 'button' ? 120 : 200,
    h: kind === 'button' ? 36 : 60,
    visible: true,
    locked: kind === 'button',
    textColor: kind === 'button' ? '#1b1024' : '#b6ffcb',
    bgColor: kind === 'button' ? '#ff9a3c' : '',
    fontSize: 16,
    style: 'solid',
    script: '',
  };
  return { ...base, ...over };
}

export function newCard(name = 'Untitled card', over: Partial<Card> = {}): Card {
  return { id: uid('c'), name, bgColor: '#140b1e', script: '', parts: [], ...over };
}

export function newStack(name = 'Untitled stack'): Stack {
  return { version: 1, name, script: '', cards: [newCard('Card 1')] };
}

// ---------- validation ----------
const str = (v: unknown, d: string, max = 20_000): string => (typeof v === 'string' ? v.slice(0, max) : d);
const bool = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d);
const num = (v: unknown, d: number, lo: number, hi: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
const color = (v: unknown, d: string): string => (typeof v === 'string' && /^(#[0-9a-fA-F]{3,8}|)$/.test(v) ? v : d);

export class StackFormatError extends Error {}

/** Turn untrusted JSON (an imported file, localStorage) into a valid Stack, or throw StackFormatError. */
export function parseStack(input: unknown): Stack {
  if (!input || typeof input !== 'object') throw new StackFormatError('That file is not a stack.');
  const o = input as Record<string, unknown>;
  if (!Array.isArray(o.cards) || o.cards.length === 0) throw new StackFormatError('A stack needs at least one card.');
  if (o.cards.length > 500) throw new StackFormatError('Too many cards (limit 500).');

  const seen = new Set<string>();
  const unique = (id: string, prefix: string): string => {
    let v = id || uid(prefix);
    while (seen.has(v)) v = uid(prefix);
    seen.add(v);
    return v;
  };

  const cards: Card[] = o.cards.map((raw, ci) => {
    const c = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const partsRaw = Array.isArray(c.parts) ? c.parts.slice(0, 200) : [];
    const parts: Part[] = partsRaw.map((pr) => {
      const p = (pr && typeof pr === 'object' ? pr : {}) as Record<string, unknown>;
      const kind: PartKind = p.kind === 'field' ? 'field' : 'button';
      const d = newPart(kind);
      const style: ButtonStyle = p.style === 'outline' || p.style === 'plain' ? p.style : 'solid';
      return {
        id: unique(str(p.id, '', 100), 'p'),
        kind,
        name: str(p.name, d.name, 200),
        text: str(p.text, d.text),
        x: num(p.x, d.x, -2000, 4000),
        y: num(p.y, d.y, -2000, 4000),
        w: num(p.w, d.w, 8, 4000),
        h: num(p.h, d.h, 8, 4000),
        visible: bool(p.visible, true),
        locked: bool(p.locked, d.locked),
        textColor: color(p.textColor, d.textColor),
        bgColor: color(p.bgColor, d.bgColor),
        fontSize: num(p.fontSize, 16, 6, 200),
        style,
        script: str(p.script, ''),
      };
    });
    return {
      id: unique(str(c.id, '', 100), 'c'),
      name: str(c.name, `Card ${ci + 1}`, 200),
      bgColor: color(c.bgColor, '#140b1e') || '#140b1e',
      script: str(c.script, ''),
      parts,
    };
  });

  return { version: 1, name: str(o.name, 'Imported stack', 200), script: str(o.script, ''), cards };
}

export function serializeStack(s: Stack): string {
  return JSON.stringify(s, null, 2);
}

export function deserializeStack(json: string): Stack {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new StackFormatError('That file is not valid JSON.');
  }
  return parseStack(data);
}
