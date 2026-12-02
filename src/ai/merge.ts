import { HyperTalkError } from '../lang/errors';
import { parseScript } from '../lang/parser';
import { printScript } from '../lang/printer';

/**
 * Add generated handlers to an existing script. If a handler with the same name already
 * exists, the new commands are appended to its body so nothing the user wrote is lost.
 * Text is kept as-is (comments included) unless a merge is unavoidable.
 */
export function addToScript(existing: string, generated: string): string {
  if (!existing.trim()) return generated;
  try {
    const have = parseScript(existing);
    const add = parseScript(generated);
    const names = new Set(have.handlers.map((h) => h.name.toLowerCase()));
    if (!add.handlers.some((h) => names.has(h.name.toLowerCase()))) {
      return existing.replace(/\s*$/, '\n\n') + generated;
    }
    for (const h of add.handlers) {
      const target = have.handlers.find((x) => x.name.toLowerCase() === h.name.toLowerCase());
      if (target) target.body.push(...h.body);
      else have.handlers.push(h);
    }
    return printScript(have);
  } catch (e) {
    if (e instanceof HyperTalkError) return existing.replace(/\s*$/, '\n\n') + generated;
    throw e;
  }
}
