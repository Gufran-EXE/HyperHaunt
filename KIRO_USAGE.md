# How Kiro was used

This file maps the `.kiro/` directory to the build. Edit it with your own experience before submitting: the judges grade what you actually did.

## Specs
`.kiro/specs/` holds three specs (language, authoring UI, AI assist), each with requirements ("WHEN … THE SYSTEM SHALL …"), a design and a task list. The language spec's requirement R5 (round-tripping) became the property tests. Writing the requirements first made the precedence table and the `Host` interface explicit before the code existed.

## Property-based testing
Requirement R5 and the model/AI requirements are enforced with fast-check. Example of a bug it found on its first run: a string literal containing a newline was printed to source that the lexer refused to read. The fix (multi-line string literals) is recorded in the language design doc.

## Steering
- `product.md` and `tech.md` (always included): the "works offline", "untrusted input is validated", "no innerHTML" rules.
- `hypertalk-style.md` (included only when files in `src/lang`, `src/ai` or `src/stacks` are open): the checklist for adding a command, so the parser, printer, explainer and LLM prompt stay in sync.

## Hooks
- Run tests when `src/lang` or `src/runtime` changes (treat property counterexamples as real bugs).
- Re-check that the LLM prompt and explainer cover every parser command.
- Run the demo-stack play-through when the demo stack changes.

## Not used
No MCP servers, powers, custom agents or Kiro Crew in this build. If you used any of them, add a section here.
