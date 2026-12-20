/** What a shell reports for a command stopped because nothing read its output (SIGPIPE). */
const UNREAD = 141;

/**
 * Lets `prova run … | head` end quietly: when whatever reads the output stops
 * reading, there is nobody left to write to, and that isn't a crash. Nor is it
 * a pass: the run never got to its verdict.
 */
export function endQuietlyWhenUnread(
  stream: NodeJS.EventEmitter,
  exit: (code: number) => void = (code) => process.exit(code),
): void {
  stream.on('error', (e: NodeJS.ErrnoException) => {
    if (e.code !== 'EPIPE') throw e;
    exit(UNREAD);
  });
}
