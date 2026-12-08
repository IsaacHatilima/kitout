import { spawn } from 'node:child_process';

export interface ExecOptions {
  cwd?: string;
  /** Stream output to the terminal instead of capturing it. */
  verbose?: boolean;
  env?: NodeJS.ProcessEnv;
}

export class CommandError extends Error {
  constructor(
    readonly command: string,
    readonly exitCode: number | null,
    readonly output: string,
  ) {
    super(`Command failed (exit ${exitCode ?? 'signal'}): ${command}`);
  }
}

/** Run a command without a shell. Resolves with combined stdout+stderr; rejects with CommandError. */
export function exec(command: string, args: string[], options: ExecOptions = {}): Promise<string> {
  const display = [command, ...args].join(' ');
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: { ...process.env, ...options.env },
      stdio: options.verbose ? ['ignore', 'inherit', 'inherit'] : ['ignore', 'pipe', 'pipe'],
    });

    let output = '';
    child.stdout?.on('data', (chunk) => (output += chunk));
    child.stderr?.on('data', (chunk) => (output += chunk));

    child.on('error', (error) => reject(new CommandError(display, null, error.message)));
    child.on('close', (code) => {
      if (code === 0) resolve(output);
      else reject(new CommandError(display, code, output));
    });
  });
}
