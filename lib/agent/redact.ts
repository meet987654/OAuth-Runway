/**
 * Strip provider account identifiers (org_..., acct_..., proj_..., user_..., team_..., ws_...)
 * from any text before it reaches a trace, a log line, the SSE stream or the terminal.
 * Not secrets, but they identify the account and have no place in shared output.
 */
const ID = /\b(org|organization|acct|account|proj|project|team|user|ws|workspace|cus)([_-])[A-Za-z0-9]{6,}\b/gi;

export function redactIds(s: string): string {
  return s.replace(ID, (_m, kind: string, sep: string) => `${kind}${sep}[redacted]`);
}
