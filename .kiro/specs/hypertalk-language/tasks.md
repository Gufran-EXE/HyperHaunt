# Tasks: HyperTalk-lite language

- [x] 1. AST, errors, lexer (comments, `¬` continuation, `""` quote escape)
- [x] 2. Parser: handlers, statements, single-line and block `if`, else-if chains, loops
- [x] 3. Expression parser with precedence table and `the <prop> of <part>`
- [x] 4. Printer with minimal parentheses (R5)
- [x] 5. Interpreter: scopes, globals, loops with `exit repeat` / `next repeat`, step limit, abort (R4)
- [x] 6. Runtime: message hierarchy, `pass`, card navigation messages, part lookup by name/number/id (R1)
- [x] 7. Property-based tests: print/parse round trip, idempotent format, parser totality, arithmetic vs JavaScript, `mod` range, `random` range (R5)
- [x] 8. Unit tests: precedence, errors with line numbers, runaway loop, message bubbling, properties
