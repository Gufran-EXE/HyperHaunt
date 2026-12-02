# Design: Authoring UI

- Vanilla DOM with a tiny `h()` helper. The card view reconciles parts by id (create, update in place, remove) so typing in a field is never interrupted by a re-render.
- The card is a fixed 640×400 surface scaled with a CSS variable `--s` so effects (shake) keep the scale.
- `Runtime.quiet` suppresses `openCard`/`closeCard` while authoring so editing never mutates stack state by accident.
- The inspector keeps a list of `refreshers`; script-driven changes call them so values update unless that input has focus.
- Modals replace `alert`/`prompt` so `answer`/`ask` match the theme and can be awaited by scripts.
