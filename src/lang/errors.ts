export class HyperTalkError extends Error {
  constructor(
    message: string,
    public line: number,
    public phase: 'syntax' | 'runtime' = 'syntax',
  ) {
    super(message);
    this.name = 'HyperTalkError';
  }
}

export class AbortedError extends Error {
  constructor() {
    super('Script stopped');
    this.name = 'AbortedError';
  }
}
