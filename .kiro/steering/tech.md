---
inclusion: always
---
# Tech and conventions

- TypeScript (strict), Vite, vanilla DOM (no framework), Vitest + fast-check. No runtime dependencies.
- `npm test` runs all tests, `npm run build` type-checks and builds.
- Language code in `src/lang` must stay free of DOM and browser APIs so it can be tested in Node.
- Runtime (`src/runtime`) talks to the UI only through the `RuntimeIO` interface. Tests supply a fake (`tests/helpers.ts`).
- Anything that comes from outside (imported JSON, LLM output, localStorage) is untrusted: validate with `parseStack` or the parser before use. Never inject it with `innerHTML`; build DOM with `h()` and `textContent`.
- Colors from untrusted data must match `#hex` or be empty (see `model.ts`).
- Add a property-based test when adding any function that has an inverse (print/parse, serialize/deserialize) or a numeric invariant.
