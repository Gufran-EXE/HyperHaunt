import { translateOffline, type Translation } from '../ai/offline';
import { translateWithAI, loadLlmConfig, saveLlmConfig, type LlmConfig } from '../ai/llm';
import { explainScript } from '../ai/explain';
import { parseScript } from '../lang/parser';
import { HyperTalkError } from '../lang/errors';
import { h } from './dom';
import { openModal } from './dialogs';

export type Scope = 'part' | 'card' | 'stack';

export interface AiDialogOptions {
  partNames: string[];
  hasPart: boolean;
  /** Apply a generated script. `mode` is replace or add. */
  apply(script: string, scope: Scope, mode: 'replace' | 'add'): void;
}

const EXAMPLES = [
  'When clicked, play the creak sound and go to the next card',
  'Add 1 to the field "candles" and ring a bell',
  'When the card opens, thunder and shake the screen',
  'When clicked, hide myself and say "Boo!"',
  'When the mouse hovers, whisper and turn red',
  'If field "candles" is at least 5, show the button "Ghost"',
];

function usesAi(cfg: LlmConfig): boolean {
  return Boolean(cfg.apiKey) || /^https?:\/\/(localhost|127\.0\.0\.1)/.test(cfg.baseUrl);
}

export function openAiDialog(opts: AiDialogOptions): void {
  openModal((close) => {
    const cfg = loadLlmConfig();
    const prompt = h('textarea', { class: 'big', placeholder: 'Describe what should happen, in plain English…', autofocus: true });
    const out = h('textarea', { class: 'code', spellcheck: 'false', 'aria-label': 'Generated script' });
    const notes = h('div');
    const explain = h('div', { class: 'explain', hidden: true });
    const badge = h('span', { class: `badge${usesAi(cfg) ? ' ai' : ''}` }, usesAi(cfg) ? `AI · ${cfg.model}` : 'Offline translator · no key needed');
    const scope = h('select', null,
      opts.hasPart ? h('option', { value: 'part' }, 'the selected part') : null,
      h('option', { value: 'card' }, 'this card'),
      h('option', { value: 'stack' }, 'the stack'),
    );
    const apply = (mode: 'replace' | 'add'): void => {
      opts.apply(out.value, scope.value as Scope, mode);
      close();
    };
    const replaceBtn = h('button', { class: 'btn', disabled: true, onClick: () => apply('replace') }, 'Replace script');
    const addBtn = h('button', { class: 'btn primary', disabled: true, onClick: () => apply('add') }, 'Add to script');
    const genBtn = h('button', { class: 'btn primary' }, '✨ Conjure script');

    const setNotes = (t: Translation | null, extra: string[] = []): void => {
      notes.replaceChildren(
        ...[...(t?.warnings ?? []), ...extra].map((w) => h('p', { class: 'warn' }, '⚠ ' + w)),
      );
    };

    const validate = (): void => {
      let ok = false;
      try {
        const s = parseScript(out.value);
        ok = s.handlers.length > 0;
        explain.hidden = !ok;
        explain.textContent = ok ? explainScript(s) : '';
      } catch (e) {
        explain.hidden = false;
        explain.textContent = e instanceof HyperTalkError ? `Line ${e.line}: ${e.message}` : String(e);
      }
      replaceBtn.disabled = addBtn.disabled = !ok;
    };
    out.addEventListener('input', validate);

    const generate = async (): Promise<void> => {
      const text = prompt.value.trim();
      if (!text) { prompt.focus(); return; }
      genBtn.disabled = true;
      genBtn.textContent = 'Conjuring…';
      try {
        const current = loadLlmConfig();
        let t: Translation;
        if (usesAi(current)) {
          try {
            t = await translateWithAI(text, { parts: opts.partNames }, current);
          } catch (e) {
            t = translateOffline(text);
            t.warnings.unshift(`AI request failed (${e instanceof Error ? e.message : 'unknown error'}). Used the offline translator.`);
          }
        } else {
          t = translateOffline(text);
        }
        out.value = t.script;
        if (t.trigger === 'openCard' && scope.querySelector('option[value="card"]')) scope.value = 'card';
        else if (opts.hasPart) scope.value = 'part';
        setNotes(t);
        validate();
      } finally {
        genBtn.disabled = false;
        genBtn.textContent = '✨ Conjure script';
      }
    };
    genBtn.addEventListener('click', () => void generate());
    prompt.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void generate();
    });

    return h('div', { class: 'answer' },
      h('h2', null, '✨ AI Assist'),
      h('div', { class: 'inline' }, badge, h('span', { class: 'hint' }, 'Ctrl/⌘ + Enter to conjure')),
      prompt,
      h('div', { class: 'chips' }, ...EXAMPLES.map((ex) => h('button', { class: 'chip', onClick: () => { prompt.value = ex; prompt.focus(); } }, ex))),
      genBtn,
      notes,
      out,
      explain,
      h('div', { class: 'inline' }, h('span', { class: 'hint' }, 'Apply to'), scope),
      h('div', { class: 'actions' },
        h('button', { class: 'btn', onClick: close }, 'Close'), replaceBtn, addBtn));
  }, undefined, true);
}

export function openSettingsDialog(): void {
  openModal((close) => {
    const cfg = loadLlmConfig();
    const base = h('input', { type: 'text', value: cfg.baseUrl, spellcheck: 'false' });
    const model = h('input', { type: 'text', value: cfg.model, spellcheck: 'false' });
    const key = h('input', { type: 'text', value: cfg.apiKey, placeholder: 'sk-… (leave empty for the offline translator)', spellcheck: 'false', autocomplete: 'off' });
    key.type = 'password';
    return h('div', { class: 'answer' },
      h('h2', null, '⚙ AI settings'),
      h('p', { class: 'hint' }, 'HyperHaunt works with no key: the offline translator understands common phrases. Add any OpenAI-compatible endpoint (OpenAI, OpenRouter, a local Ollama at http://localhost:11434/v1) for open-ended requests.'),
      h('div', { class: 'row' }, h('label', null, 'Base URL'), base),
      h('div', { class: 'row' }, h('label', null, 'Model'), model),
      h('div', { class: 'row' }, h('label', null, 'API key'), key),
      h('p', { class: 'hint' }, 'The key is stored only in this browser (localStorage) and sent only to the URL above. Every AI script is checked by the HyperTalk parser before you can use it.'),
      h('div', { class: 'actions' },
        h('button', { class: 'btn', onClick: close }, 'Cancel'),
        h('button', { class: 'btn primary', onClick: () => {
          saveLlmConfig({ baseUrl: base.value.trim() || 'https://api.openai.com/v1', model: model.value.trim() || 'gpt-4o-mini', apiKey: key.value.trim() });
          close();
        } }, 'Save')));
  });
}
