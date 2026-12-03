# How Kiro was used

An accurate account of what was done with Kiro on this project. Edit it if your own experience differs.

## Kiro IDE agent (autopilot, vibe session)
The whole project was built in one Kiro IDE session: the agent scaffolded the Vite + TypeScript project, wrote the lexer, parser, printer, interpreter, runtime, UI, AI layer and demo stack, ran `vitest` and `vite build` through the terminal tool, and drove the running app in headless Chrome to check it. Fixes were made from test output (for example the string-literal bug below).

## Property-based testing
Property-based tests use **fast-check** with Vitest (a library choice, not a Kiro feature). They check that `parse(print(ast)) == ast` for random scripts, that formatting is idempotent, that the parser throws only `HyperTalkError` on any text, that arithmetic matches JavaScript, and that stack JSON round-trips. On the first run they found a real bug: a string containing a newline was printed to source the lexer rejected. The fix (multi-line string literals) is noted in the language design doc.

## Specs
`.kiro/specs/` has three specs (language, authoring UI, AI assist), each with requirements, design and tasks. **They were written after the implementation to document it**, not before. The requirement R5 (round-tripping) is the one that is enforced by the property tests.

## Steering
- `product.md` and `tech.md` (always included): offline-first, untrusted input is validated, no `innerHTML`, colors must be `#hex`.
- `hypertalk-style.md` (included when files in `src/lang`, `src/ai` or `src/stacks` are open): the checklist for adding a command so the parser, printer, explainer and LLM prompt stay in sync.

## Hooks
Three hooks are defined in `.kiro/hooks/`: run the tests when `src/lang` or `src/runtime` changes, check that the LLM prompt and explainer cover every parser command, and run the demo-stack play-through when the demo stack changes.

## Not used
MCP servers, Kiro powers, custom agents, sub-agents, Kiro CLI and Kiro Crew were not used.
