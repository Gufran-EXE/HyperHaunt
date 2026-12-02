# Design: AI Assist

`offline.ts` protects quoted strings, picks a trigger (click / hover / card opens), splits into clauses and maps each with ordered regex rules; unknown clauses become comments plus a warning. Output is re-parsed as a final guard.
`llm.ts` sends a system prompt that lists exactly the supported language, then validates with the real parser (generate, parse, repair once, fall back).
`explain.ts` renders any AST as bullet points. `merge.ts` appends or merges handlers.
The parser is the single source of truth for validity, so a hallucinated command can never reach the interpreter.
