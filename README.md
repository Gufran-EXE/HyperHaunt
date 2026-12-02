# 👻 HyperHaunt

**HyperCard, resurrected for 2026.** Build haunted stacks of cards with buttons and fields, script them in a HyperTalk-style language, and let an AI assistant (or a built-in offline translator) write the scripts for you.

Kiroween 2026 entry · Category: **Resurrection**

> HyperCard (Apple, 1987) let anyone make software by drawing buttons and writing English-like scripts. It has been dead since 2004. HyperHaunt brings the idea back to the browser, with a haunted-house demo, a real parser and interpreter, and an AI layer that cannot produce a script the parser rejects.

## Try it

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit and property-based tests
npm run build      # type-check + production build in dist/
```

No account, key or network is needed. Open the app, press **Enter if you dare**, and play. Then press **Author** to open the stack up.

## What's inside

| Feature | Where |
|---|---|
| HyperTalk-lite: handlers, messages (`mouseUp`, `mouseEnter`, `openCard`…), `put/set/go/ask/answer/play/wait/if/repeat`, globals, `pass` | `src/lang` |
| Message hierarchy button → card → stack, part lookup by name / number | `src/runtime` |
| Authoring mode: drag, resize, inspector, script editor with live syntax check, Format, Explain, Run | `src/ui` |
| ✨ **AI Assist**: plain English → script. Works offline; optional OpenAI-compatible LLM with a parser-guided repair loop | `src/ai` |
| Message box (run one command), Stop button / Esc | `src/ui/app.ts` |
| Synthesized spooky sounds (no audio files) and visual effects (`shake`, `flash`, `dissolve`, `iris`, `glitch`) | `src/audio`, `src/styles.css` |
| Export / import stacks as JSON (validated and clamped), autosave | `src/runtime/model.ts`, `src/storage.ts` |

### A taste of the language

```
on mouseUp
  add 1 to field "candles"
  play "chime"
  if field "candles" >= 5 then
    show button "Ghost"
    visual effect "flash"
  end if
end mouseUp
```

Ask AI Assist for *"When clicked, play the creak sound and go to the next card"* and you get a script, a plain-English explanation of it, and a choice to replace or add to what you have.

### Optional: use a real LLM

Click ⚙ and enter an OpenAI-compatible base URL, model and key (OpenAI, OpenRouter, or local Ollama at `http://localhost:11434/v1`). The key stays in your browser. Every model reply is parsed by the real HyperTalk parser; on a syntax error the error is sent back once for repair, then the offline translator takes over.

## Testing

`npm test` runs Vitest. Property-based tests (fast-check) cover:
- `parse(print(ast)) == ast` for random scripts, and idempotent formatting
- the parser never throws anything except `HyperTalkError`, for any text
- integer arithmetic matches JavaScript; `mod` stays in range; `random(n)` stays in 1..n
- stack JSON round trips, and hostile imports are clamped and never throw unexpectedly
- the offline translator always produces a parseable script, for any input

An end-to-end test plays the whole demo stack through the runtime.

## Deploy

`.github/workflows/deploy.yml` runs the tests and publishes `dist/` to GitHub Pages on every push to `main` (enable Pages, Source: GitHub Actions).

## Built with Kiro

See [`KIRO_USAGE.md`](KIRO_USAGE.md) and the [`.kiro/`](.kiro) directory (specs, steering, hooks).

## License

MIT, see [LICENSE](LICENSE). HyperCard and HyperTalk are trademarks of Apple Inc.; this project is an independent homage and shares no code with them.
