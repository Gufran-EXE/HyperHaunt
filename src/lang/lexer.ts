import { HyperTalkError } from './errors';

export type Token =
  | { k: 'num'; v: number; line: number }
  | { k: 'str'; v: string; line: number }
  | { k: 'id'; v: string; lc: string; line: number }
  | { k: 'op'; v: string; line: number }
  | { k: 'nl'; line: number }
  | { k: 'eof'; line: number };

const TWO_CHAR_OPS = ['<>', '<=', '>=', '&&'];
const ONE_CHAR_OPS = '+-*/^&=<>(),';

export function lex(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  let line = 1;
  const n = src.length;

  while (i < n) {
    const c = src[i];

    if (c === '\r') { i++; continue; }
    if (c === ' ' || c === '\t') { i++; continue; }

    if (c === '\n') {
      out.push({ k: 'nl', line });
      line++;
      i++;
      continue;
    }

    // Line continuation: ¬ followed by newline joins lines.
    if (c === '¬') {
      i++;
      while (i < n && (src[i] === ' ' || src[i] === '\t' || src[i] === '\r')) i++;
      if (src[i] === '\n') { i++; line++; }
      continue;
    }

    // Comment
    if (c === '-' && src[i + 1] === '-') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }

    if (c === '"') {
      let s = '';
      const startLine = line;
      i++;
      for (;;) {
        if (i >= n) throw new HyperTalkError('Unterminated string (missing closing quote)', startLine);
        if (src[i] === '\n') line++;
        if (src[i] === '"') {
          if (src[i + 1] === '"') { s += '"'; i += 2; continue; }
          i++;
          break;
        }
        s += src[i++];
      }
      out.push({ k: 'str', v: s, line: startLine });
      continue;
    }

    if (c >= '0' && c <= '9') {
      let j = i;
      while (j < n && src[j] >= '0' && src[j] <= '9') j++;
      if (src[j] === '.' && src[j + 1] >= '0' && src[j + 1] <= '9') {
        j++;
        while (j < n && src[j] >= '0' && src[j] <= '9') j++;
      }
      out.push({ k: 'num', v: Number(src.slice(i, j)), line });
      i = j;
      continue;
    }

    if (/[A-Za-z_]/.test(c)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_]/.test(src[j])) j++;
      const v = src.slice(i, j);
      out.push({ k: 'id', v, lc: v.toLowerCase(), line });
      i = j;
      continue;
    }

    const two = src.slice(i, i + 2);
    if (TWO_CHAR_OPS.includes(two)) { out.push({ k: 'op', v: two, line }); i += 2; continue; }
    if (c === '≠') { out.push({ k: 'op', v: '<>', line }); i++; continue; }
    if (c === '≤') { out.push({ k: 'op', v: '<=', line }); i++; continue; }
    if (c === '≥') { out.push({ k: 'op', v: '>=', line }); i++; continue; }
    if (ONE_CHAR_OPS.includes(c)) { out.push({ k: 'op', v: c, line }); i++; continue; }

    throw new HyperTalkError(`Unexpected character "${c}"`, line);
  }

  out.push({ k: 'nl', line });
  out.push({ k: 'eof', line });
  return out;
}
