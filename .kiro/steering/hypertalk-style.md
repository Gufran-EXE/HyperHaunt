---
inclusion: fileMatch
fileMatchPattern: "src/{lang,ai,stacks}/**"
---
# HyperTalk-lite rules to keep in sync

The language reference lives in three places. When you change the language, update all three:
1. `src/lang/parser.ts` and `src/lang/printer.ts` (they must round-trip: `parse(print(ast)) == ast`).
2. `src/ai/llm.ts` `SYSTEM_PROMPT` (what the model is told it may use).
3. `src/ai/explain.ts` (plain-English explanation of every statement type).

Rules
- Names are case-insensitive; string literals use double quotes, `""` for a quote.
- Unset variables are an error, not an empty string.
- Scripts never get raw DOM access. Every effect goes through the `Host` interface.
- A new command needs: AST node, parser case, printer case, interpreter case, explainer case, a generator in `tests/language.test.ts`.
