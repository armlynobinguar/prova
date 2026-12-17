import { Shell, type ShellHost } from './shell/shell.ts';
import { Terminal } from './ui/terminal.ts';

/** A file of its own, loaded when the Terminal tab is first opened: most visits don't need it. */
export function openTerminal(root: HTMLElement, host: Omit<ShellHost, 'print' | 'clear'>): Terminal {
  return new Terminal(root, (print, clear) => new Shell({ ...host, print, clear }));
}
