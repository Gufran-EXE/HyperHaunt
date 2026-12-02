# Design: HyperTalk-lite language

## Pipeline
`lexer.ts` → tokens → `parser.ts` (recursive descent, precedence climbing) → AST (`ast.ts`) → `interpreter.ts` (async tree walker) → `Host` interface → `runtime/runtime.ts` (stack model).
`printer.ts` turns an AST back into canonical source (used by Format and by the round-trip property).

## Key decisions
| Decision | Why |
|---|---|
| Interpreter is async, not a generator | `wait`, `answer` and `ask` must suspend; a Promise per step is simple and testable. |
| `Host` interface for everything with side effects | Keeps `src/lang` pure and lets tests use a recording fake. |
| Unset variable is an error | HyperTalk's "unquoted word is a string" hides typos from beginners. |
| `me` is resolved to a concrete id before reaching the host | Hosts never need to know which script is running. |
| Part ids with `#` prefix are internal | Names and numbers are for authors; `#id` is what `me` resolves to, so renaming a part mid-script is safe. |
| String literals may span lines | Found by the print/parse property test: a string containing a newline printed to source the lexer rejected. |

## Precedence (low to high)
`or` < `and` < `not` < comparison < `& &&` < `+ -` < `* / div mod` < unary `-` < `^`.
Comparison and `^` are left-associative. The printer adds parentheses only where this table requires them.

## Error model
`HyperTalkError(message, line, phase)`. Syntax errors come from lexer/parser, runtime errors from the interpreter. A runtime error thrown without a line number is stamped with the line of the statement being executed.
