/**
 * Care approving Tier 2 over a NIN lookup Prembly rejected: ask for the
 * reason the server requires. Null (cancel or blank) means "do not approve".
 */
export function askLookupOverride(
  serverMessage: string,
  prompt: (message: string) => string | null = (m) => window.prompt(m),
): { overrideLookup: true; reason: string } | null {
  const answer = prompt(
    `${serverMessage}\n\nTo approve anyway, enter the reason (it is logged):`,
  );
  const reason = answer?.trim();
  return reason ? { overrideLookup: true, reason } : null;
}
