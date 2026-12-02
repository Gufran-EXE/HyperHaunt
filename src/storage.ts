import { deserializeStack, serializeStack, type Stack } from './runtime/model';
import { hauntedHouse } from './stacks/haunted';

const KEY = 'hyperhaunt.stack.v1';

export function loadStack(): Stack {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return deserializeStack(raw);
  } catch {
    /* corrupted or unavailable storage: fall back to the demo stack */
  }
  return hauntedHouse();
}

export function saveStack(stack: Stack): boolean {
  try {
    localStorage.setItem(KEY, serializeStack(stack));
    return true;
  } catch {
    return false;
  }
}

export function clearSavedStack(): void {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}
