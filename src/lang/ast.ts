/** AST for HyperTalk-lite, the scripting language of HyperHaunt. */

export type Value = string | number | boolean;

export type RefKind = 'button' | 'field' | 'card' | 'me';

/** A reference to a part. `id` is a name or number expression; absent for `me` and the current card. */
export interface PartRef {
  kind: RefKind;
  id?: Expr;
}

export type BinOp =
  | 'or' | 'and'
  | '=' | '<>' | '<' | '>' | '<=' | '>=' | 'contains'
  | '&' | '&&'
  | '+' | '-'
  | '*' | '/' | 'div' | 'mod'
  | '^';

export type Expr =
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 'bool'; v: boolean }
  | { t: 'var'; name: string }
  | { t: 'bin'; op: BinOp; l: Expr; r: Expr }
  | { t: 'un'; op: '-' | 'not'; e: Expr }
  | { t: 'call'; name: string; args: Expr[] }
  | { t: 'prop'; prop: string; of: PartRef }
  | { t: 'part'; ref: PartRef }
  | { t: 'count'; what: 'cards' | 'buttons' | 'fields' };

export type Target = { t: 'var'; name: string } | { t: 'part'; ref: PartRef };

export type GoDest =
  | { t: 'rel'; which: 'next' | 'prev' | 'first' | 'last' }
  | { t: 'card'; id: Expr };

export type Loop =
  | { kind: 'forever' }
  | { kind: 'times'; count: Expr }
  | { kind: 'while'; cond: Expr }
  | { kind: 'until'; cond: Expr }
  | { kind: 'with'; v: string; from: Expr; to: Expr; down: boolean };

export type StmtBody =
  | { t: 'put'; value: Expr; mode: 'into' | 'before' | 'after'; target: Target }
  | { t: 'get'; value: Expr }
  | { t: 'set'; prop: string; of: PartRef; value: Expr }
  | { t: 'go'; dest: GoDest }
  | { t: 'show'; target: PartRef }
  | { t: 'hide'; target: PartRef }
  | { t: 'answer'; msg: Expr }
  | { t: 'ask'; question: Expr; def?: Expr }
  | { t: 'play'; sound: Expr }
  | { t: 'beep' }
  | { t: 'wait'; amount: Expr; unit: 'ticks' | 'seconds' | 'milliseconds' }
  | { t: 'arith'; op: 'add' | 'subtract' | 'multiply' | 'divide'; value: Expr; target: Target }
  | { t: 'effect'; name: Expr }
  | { t: 'if'; cond: Expr; then: Stmt[]; else: Stmt[] }
  | { t: 'repeat'; loop: Loop; body: Stmt[] }
  | { t: 'global'; names: string[] }
  | { t: 'exit'; what: 'handler' | 'repeat' }
  | { t: 'next' }
  | { t: 'return'; value?: Expr }
  | { t: 'pass' };

export type Stmt = StmtBody & { line?: number };

export interface Handler {
  name: string;
  params: string[];
  body: Stmt[];
  line?: number;
}

export interface Script {
  handlers: Handler[];
}

/** Properties that scripts may read or write. Lower case. */
export const PROPERTIES = [
  'text', 'name', 'visible', 'left', 'top', 'width', 'height',
  'textcolor', 'backgroundcolor', 'fontsize', 'locked', 'number',
] as const;

/** Display spelling for lower-cased property names. */
export const PROP_DISPLAY: Record<string, string> = {
  textcolor: 'textColor',
  backgroundcolor: 'backgroundColor',
  fontsize: 'fontSize',
};

export const SOUNDS = ['bell', 'creak', 'thunder', 'ghost', 'whisper', 'chime', 'boo'] as const;
export const EFFECTS = ['shake', 'flash', 'dissolve', 'iris', 'glitch'] as const;

/** Remove line numbers so two ASTs can be compared structurally. */
export function stripLines<T>(node: T): T {
  return JSON.parse(JSON.stringify(node, (k, v) => (k === 'line' ? undefined : v)));
}
