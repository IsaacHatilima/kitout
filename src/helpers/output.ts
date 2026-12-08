const tty = process.stdout.isTTY && !process.env.NO_COLOR;

const paint = (code: number) => (text: string) => (tty ? `\x1b[${code}m${text}\x1b[0m` : text);

export const c = {
  green: paint(32),
  red: paint(31),
  yellow: paint(33),
  cyan: paint(36),
  dim: paint(2),
  bold: paint(1),
};

const FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];

/** A one-line status: spinner while running, then ✔ / ✖ / – on the same line. */
export class StatusLine {
  private timer?: NodeJS.Timeout;
  private frame = 0;

  /** @param animate false when the step's own output will be streamed (--verbose). */
  constructor(
    private readonly title: string,
    private readonly animate = true,
  ) {}

  start(): this {
    if (!this.animate) {
      // --verbose: header line, then the step's own output streams below it.
      process.stdout.write(`${c.cyan('…')} ${this.title}\n`);
      return this;
    }
    if (!tty) return this; // piped output: only the final ✔ / ✖ line is printed
    this.draw(c.cyan(FRAMES[0]));
    this.timer = setInterval(() => {
      this.frame = (this.frame + 1) % FRAMES.length;
      this.draw(c.cyan(FRAMES[this.frame]));
    }, 80);
    return this;
  }

  /** Temporarily clear the line so streamed (verbose) output isn't mangled. */
  pause(): void {
    this.stopTimer();
    if (tty) process.stdout.write('\r\x1b[2K');
  }

  done(note?: string): void {
    this.finish(c.green('✔'), this.title + (note ? c.dim(` (${note})`) : ''));
  }

  skipped(reason: string): void {
    this.finish(c.dim('–'), c.dim(`${this.title} — skipped: ${reason}`));
  }

  failed(): void {
    this.finish(c.red('✖'), c.red(this.title));
  }

  private finish(symbol: string, text: string): void {
    this.stopTimer();
    if (tty) process.stdout.write('\r\x1b[2K');
    process.stdout.write(`${symbol} ${text}\n`);
  }

  private draw(symbol: string): void {
    process.stdout.write(`\r\x1b[2K${symbol} ${this.title}`);
  }

  private stopTimer(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }
}
