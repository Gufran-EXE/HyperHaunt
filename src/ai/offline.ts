/**
 * Offline "English to HyperTalk" translator. It needs no network and no API key,
 * so the app is fully usable without credentials. It understands a practical set of
 * phrases and says so when it does not understand one.
 */
import { parseScript } from '../lang/parser';
import { EFFECTS, SOUNDS } from '../lang/ast';

export type Trigger = 'mouseUp' | 'mouseEnter' | 'openCard';

export interface Translation {
  script: string;
  trigger: Trigger;
  warnings: string[];
  source: 'offline' | 'ai';
}

const COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'black', 'white', 'gray'];

const q = (s: string): string => `"${s.replace(/"/g, '""')}"`;
const clean = (s: string): string => s.replace(/[\r\n]+/g, ' ').trim();

function detectTrigger(t: string): { trigger: Trigger; rest: string } {
  const open = /\b(when|as soon as|once|each time|every time|whenever)?\s*(the |this )?(card|page|screen|room)\s+(opens|is opened|loads|appears|is entered|is shown)\b|\b(on|upon|when)\s+(entering|arriving|arrival|entry)\b|\bwhen (i|you|we|someone|the player) (enter|arrive|get here|come in|visit)\b/;
  const hover = /\b(when|if|as)?\s*(the )?(mouse|cursor|pointer)\s+(hovers?|goes over|moves over|enters|is over|rolls over)\b|\bon (hover|mouse ?over)\b|\bwhen hovered\b|\bwhen (i|you) hover\b/;
  const click = /\b(when|if|once|each time|every time|whenever)?\s*(the )?(button |it |this )?(is )?(clicked|pressed|tapped|click(s)?)\b|\bon click\b/;
  for (const [re, trigger] of [[open, 'openCard'], [hover, 'mouseEnter'], [click, 'mouseUp']] as const) {
    if (re.test(t)) return { trigger, rest: t.replace(re, ' ').replace(/^[\s,:;-]+|[\s,:;-]+$/g, '') };
  }
  return { trigger: 'mouseUp', rest: t };
}

type Quoted = { text: string; items: string[] };

/** Replace quoted strings with placeholders so splitting on "and" never cuts them. */
function protect(s: string): Quoted {
  const items: string[] = [];
  const text = s.replace(/"([^"]*)"|“([^”]*)”|'([^']{2,})'/g, (_m, a, b, c) => {
    items.push(a ?? b ?? c ?? '');
    return `§${items.length - 1}§`;
  });
  return { text, items };
}

const restore = (s: string, items: string[]): string => s.replace(/§(\d+)§/g, (_m, i) => items[Number(i)] ?? '');

function firstQuoted(s: string, items: string[]): string | undefined {
  const m = s.match(/§(\d+)§/);
  return m ? items[Number(m[1])] : undefined;
}

interface Ctx { items: string[]; warnings: string[]; }

function partRef(s: string, c: Ctx): string | undefined {
  if (/\b(myself|itself|me|this (button|one|field)|it)\b/.test(s) && !/§/.test(s)) return 'me';
  const kind = /\bfield\b|\bcounter\b|\bscore\b|\btext\b|\blabel\b/.test(s) ? 'field' : 'button';
  const name = firstQuoted(s, c.items);
  return name ? `${kind} ${q(name)}` : undefined;
}

function sentence(raw: string, c: Ctx): string[] {
  const s = raw.trim().replace(/^(then|and|also|please|just|to)\s+/, '').replace(/[.!]+$/, '').trim();
  if (!s) return [];
  const lines: string[] = [];
  const quoted = firstQuoted(s, c.items);

  // conditional: if field "x" is at least 3 then ...
  const cond = s.match(/^(?:if|when)\s+(?:the\s+)?(?:(field|counter|score)\s+)?§(\d+)§\s*(?:is\s+)?(at least|more than|greater than|over|less than|under|below|reaches|equals?|is|=|>=|<=|>|<)\s*(\d+|§\d+§)\s*(?:,|then)?\s*(.+)$/);
  if (cond) {
    const field = c.items[Number(cond[2])];
    const opWord = cond[3];
    const op = /at least|reaches|>=/.test(opWord) ? '>=' : /more than|greater|over|>$/.test(opWord) ? '>' : /less than|under|below|<$/.test(opWord) ? '<' : /<=/.test(opWord) ? '<=' : '=';
    const rhs = /^§/.test(cond[4]) ? q(firstQuoted(cond[4], c.items) ?? '') : cond[4];
    const inner = splitClauses(cond[5]).flatMap((x) => sentence(x, c));
    if (inner.length) {
      lines.push(`if field ${q(field)} ${op} ${rhs} then`, ...inner.map((l) => '  ' + l), 'end if');
      return lines;
    }
  }

  // wait
  let m = s.match(/\bwait(?:s|ing)?\s+(?:for\s+)?(\d+(?:\.\d+)?)\s*(seconds?|secs?|ticks?|milliseconds?|ms)?/);
  if (m) {
    const unit = /^t/.test(m[2] ?? '') ? 'ticks' : /^m/.test(m[2] ?? '') ? 'milliseconds' : 'seconds';
    return [`wait ${m[1]} ${unit}`];
  }

  // navigation
  if (/\b(random(ly)?)\b.*\b(card|room|page)\b|\b(card|room|page)\b.*\brandom(ly)?\b/.test(s)) return ['go to card random(the number of cards)'];
  if (/\b(go|jump|move|take|send|navigate|turn|flip|advance|continue)\b/.test(s) || /\b(next|previous|back)\b.*\b(card|page|room)\b/.test(s)) {
    if (/§\d+§/.test(s) && /\b(card|room|page|to)\b/.test(s)) return [`go to card ${q(quoted ?? '')}`];
    const num = s.match(/\b(?:card|page|room)\s+(?:number\s+)?(\d+)\b/);
    if (num) return [`go to card ${num[1]}`];
    if (/\b(next|forward|ahead|onward)\b/.test(s)) return ['go to next card'];
    if (/\b(prev(ious)?|back|before|behind)\b/.test(s)) return ['go to previous card'];
    if (/\b(first|start|beginning|title|home|top)\b/.test(s)) return ['go to first card'];
    if (/\b(last|end|final)\b/.test(s)) return ['go to last card'];
  }

  // sounds
  const sound = SOUNDS.find((n) => new RegExp(`\\b${n}\\b`).test(s));
  if (sound) return [`play ${q(sound)}`];
  if (/\b(scream|jump ?scare|roar|growl)\b/.test(s)) return ['play "boo"'];
  if (/\b(laugh|cackle|howl|wail|moan|spook)/.test(s)) return ['play "ghost"'];
  if (/\b(door|squeak|hinge|stairs)\b/.test(s)) return ['play "creak"'];
  if (/\bbeep\b/.test(s)) return ['beep'];
  if (/\bplay\b/.test(s)) { c.warnings.push(`I don't have that sound. Try: ${SOUNDS.join(', ')}.`); return []; }

  // effects
  const effect = EFFECTS.find((n) => new RegExp(`\\b${n}\\b`).test(s)) ?? (/\b(fade|vanish out)\b/.test(s) ? 'dissolve' : /\b(tremble|rumble|quake|earthquake)\b/.test(s) ? 'shake' : /\b(lightning|strobe|blink)\b/.test(s) ? 'flash' : undefined);
  if (effect && !/\b(hide|show)\b/.test(s)) return [`visual effect ${q(effect)}`];

  // messages
  if (/\b(say|show|tell|display|answer|message|popup|pop up|alert|whisper|announce|write)\b/.test(s) && !/\b(show|hide)\s+(the\s+)?(button|field)\b/.test(s) && (quoted !== undefined || /\bmessage\b|\bsay\b|\btell\b|\bannounce\b/.test(s))) {
    if (quoted !== undefined) return [`answer ${q(quoted)}`];
    const t = restore(s, c.items).replace(/^.*?\b(say|tell( me)?|message( saying| that says)?|saying|announce|that says)\b\s*/i, '');
    return [`answer ${q(clean(t) || 'Boo!')}`];
  }

  // hide / show
  if (/\b(hide|vanish|disappear|remove|conceal)\b/.test(s)) {
    const r = partRef(s, c);
    return [`hide ${r ?? 'me'}`];
  }
  if (/\b(show|reveal|appear|unhide|summon)\b/.test(s)) {
    const r = partRef(s, c);
    if (r) return [`show ${r}`];
  }

  // counters
  m = s.match(/\b(?:add|increase|increment|raise|plus)\b.*?(\d+)?\b.*?(?:to|of|in)?\s*(?:the\s+)?(?:field|counter|score)?\s*§(\d+)§/);
  if (m || /\b(count|increment|tally|keep track)\b/.test(s)) {
    const field = quoted ?? 'score';
    const amount = (s.match(/\bby\s+(\d+)/) ?? s.match(/\badd\s+(\d+)/) ?? s.match(/\b(\d+)\b/))?.[1] ?? '1';
    return [`add ${amount} to field ${q(field)}`];
  }
  m = s.match(/\b(?:subtract|decrease|decrement|lower|reduce|minus)\b.*?(\d+)?/);
  if (m && /§|field|score|counter/.test(s)) {
    const amount = (s.match(/\bby\s+(\d+)/) ?? s.match(/\b(\d+)\b/))?.[1] ?? '1';
    return [`subtract ${amount} from field ${q(quoted ?? 'score')}`];
  }
  m = s.match(/\b(?:reset|clear|zero)\b/);
  if (m) return [`put ${/clear/.test(s) ? 'empty' : '0'} into field ${q(quoted ?? 'score')}`];

  // set text
  m = s.match(/\b(?:put|set|type|write|change)\b.*?§(\d+)§.*?\b(?:into|in|to|on)\b.*?§(\d+)§/);
  if (m) return [`put ${q(c.items[Number(m[1])])} into field ${q(c.items[Number(m[2])])}`];

  // colors
  const color = COLORS.find((col) => new RegExp(`\\b${col}\\b`).test(s));
  if (color && /\b(color|colour|turn|change|make|paint|glow)\b/.test(s)) {
    const prop = /\b(text|letters|font)\b/.test(s) ? 'textColor' : 'backgroundColor';
    return [`set the ${prop} of ${partRef(s, c) ?? 'me'} to ${q(color)}`];
  }
  if (/\b(bigger|larger|grow|enlarge)\b/.test(s)) return ['set the width of me to the width of me + 20', 'set the height of me to the height of me + 10'];
  if (/\b(smaller|shrink)\b/.test(s)) return ['set the width of me to the width of me - 20', 'set the height of me to the height of me - 10'];

  // ask
  if (/\b(ask|prompt|question)\b/.test(s)) {
    const text = quoted ?? 'What is your name?';
    return [`ask ${q(text)}`, 'answer "You said: " & it'];
  }

  c.warnings.push(`I didn't understand: "${clean(restore(s, c.items))}"`);
  return [`-- I couldn't translate: ${clean(restore(s, c.items)).replace(/--/g, '- -')}`];
}

function splitClauses(text: string): string[] {
  return text
    .split(/\s*(?:,|;|\.|\bthen\b|\band then\b|\bafter that\b|\bfollowed by\b|\band\b|\bplus\b|\balso\b)\s*/)
    .map((x) => x.trim())
    .filter(Boolean);
}

export function translateOffline(prompt: string): Translation {
  const warnings: string[] = [];
  const { text, items } = protect(prompt);
  // Lower-case only the non-quoted text so names keep their case.
  const lowered = text.toLowerCase();
  const { trigger, rest } = detectTrigger(lowered);
  const ctx: Ctx = { items, warnings };

  // "if" sentences keep their commas, so try the whole text first.
  let body: string[] = [];
  if (/^\s*(if|when)\b/.test(rest) && /§\d+§/.test(rest)) body = sentence(rest, ctx);
  if (!body.length) body = splitClauses(rest).flatMap((x) => sentence(x, ctx));

  if (!body.length && !warnings.length) warnings.push('Tell me what should happen, for example: "play the creak sound and go to the next card".');
  if (!body.length) body = ['-- (nothing to do yet)'];

  const script = `on ${trigger}\n${body.map((l) => '  ' + l).join('\n')}\nend ${trigger}\n`;
  try {
    parseScript(script);
  } catch {
    return {
      script: `on ${trigger}\n  -- I couldn't build a valid script from that\nend ${trigger}\n`,
      trigger,
      warnings: [...warnings, 'The translation was not valid, so I left a placeholder.'],
      source: 'offline',
    };
  }
  return { script, trigger, warnings, source: 'offline' };
}
