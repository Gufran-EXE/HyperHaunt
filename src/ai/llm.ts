/**
 * Optional LLM translation through any OpenAI-compatible endpoint (OpenAI, OpenRouter,
 * Ollama, LM Studio...). The model's answer is never trusted: it must pass the real
 * parser, and on failure the parser error is fed back to the model for one repair try.
 */
import { parseScript } from '../lang/parser';
import { HyperTalkError } from '../lang/errors';
import { EFFECTS, SOUNDS } from '../lang/ast';
import { translateOffline, type Translation } from './offline';

export interface LlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export const DEFAULT_LLM: LlmConfig = { baseUrl: 'https://api.openai.com/v1', apiKey: '', model: 'gpt-4o-mini' };

export const SYSTEM_PROMPT = `You write scripts in HyperTalk-lite, the scripting language of HyperHaunt (a HyperCard clone).
Reply with ONLY the script, no explanations, no markdown fences.

A script is made of handlers:  on mouseUp ... end mouseUp
Messages: mouseUp (click), mouseEnter (hover), openCard, closeCard, openStack.
Commands:
  put <expr> into|before|after <variable | field "name" | button "name" | me>
  get <expr>                       (result goes in the variable it)
  set the <text|name|visible|left|top|width|height|textColor|backgroundColor|fontSize|locked> of <part> to <expr>
  go to next|previous|first|last card      go to card <number or "name">
  show <part>   hide <part>
  answer <expr>                    (pop-up message)      ask <expr> [with <default>]   (reply in it)
  play "<${SOUNDS.join('|')}">      beep      visual effect "<${EFFECTS.join('|')}">
  wait <n> ticks|seconds|milliseconds
  add <n> to <target>   subtract <n> from <target>   multiply <target> by <n>   divide <target> by <n>
  if <cond> then <command> [else <command>]     or a block closed by "end if" (with optional else / else if)
  repeat forever | <n> times | while <cond> | until <cond> | with i = 1 to 10 [down to]  ... end repeat
  exit repeat, next repeat, exit mouseUp, pass mouseUp, return <expr>, global <names>
Parts: button "Name", field "Name", button 1, me, this card, card "Name".
Expressions: numbers, "strings" (double quotes only), & and && (join, && adds a space), + - * / div mod ^,
  = <> < > <= >=, contains, and, or, not, true, false, empty, space, cr, random(n), length(x), round(x), abs(x), min(a,b), max(a,b), upper(x), lower(x),
  the number of cards|buttons|fields, the <property> of <part>.
Rules: variables must be assigned before use. Comments start with --. Use only what is listed here.

Example:
on mouseUp
  add 1 to field "candles"
  play "chime"
  if field "candles" >= 5 then
    show button "Ghost"
    visual effect "flash"
  end if
end mouseUp`;

export function stripFences(text: string): string {
  const fenced = text.match(/```[a-zA-Z]*\n([\s\S]*?)```/);
  return (fenced ? fenced[1] : text).trim() + '\n';
}

export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

async function chat(cfg: LlmConfig, messages: Array<{ role: string; content: string }>, f: Fetcher): Promise<string> {
  const res = await f(`${cfg.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
    },
    body: JSON.stringify({ model: cfg.model, temperature: 0.2, messages }),
  });
  if (!res.ok) throw new Error(`The AI service answered ${res.status} ${res.statusText}`.trim());
  const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const content = data.choices?.[0]?.message?.content;
  if (typeof content !== 'string') throw new Error('The AI service sent an unexpected reply');
  return content;
}

export interface TranslateContext {
  /** Names of parts on the current card, so the model can refer to them. */
  parts: string[];
  /** Handler the script is for. */
  trigger?: string;
}

export async function translateWithAI(prompt: string, ctx: TranslateContext, cfg: LlmConfig, f: Fetcher = (u, i) => fetch(u, i)): Promise<Translation> {
  const user = `Parts on the current card: ${ctx.parts.length ? ctx.parts.join(', ') : '(none)'}.\nRequest: ${prompt}`;
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: user },
  ];
  let reply = stripFences(await chat(cfg, messages, f));
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const parsed = parseScript(reply);
      const trigger = (parsed.handlers[0]?.name ?? 'mouseUp') as Translation['trigger'];
      return { script: reply, trigger, warnings: attempt ? ['The AI fixed its script after the parser complained.'] : [], source: 'ai' };
    } catch (e) {
      if (!(e instanceof HyperTalkError) || attempt === 1) {
        const off = translateOffline(prompt);
        return { ...off, warnings: ['The AI script was not valid HyperTalk, so I used the offline translator.', ...off.warnings] };
      }
      messages.push(
        { role: 'assistant', content: reply },
        { role: 'user', content: `That script has an error on line ${e.line}: ${e.message}. Reply with the corrected script only.` },
      );
      reply = stripFences(await chat(cfg, messages, f));
    }
  }
  return translateOffline(prompt);
}

const KEY = 'hyperhaunt.llm';
export function loadLlmConfig(): LlmConfig {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULT_LLM, ...(JSON.parse(raw) as Partial<LlmConfig>) };
  } catch { /* ignore */ }
  return { ...DEFAULT_LLM };
}
export function saveLlmConfig(c: LlmConfig): void {
  localStorage.setItem(KEY, JSON.stringify(c));
}
