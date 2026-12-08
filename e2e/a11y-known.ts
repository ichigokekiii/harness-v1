// Findings the audit still reports, as `rule@page/theme` or `rule@page/theme/state` with the number of nodes.
// It only shrinks: a fix lowers or deletes its entries in the same commit. A new or a vanished finding fails.
export const known: Record<string, number> = {
  "overflow-1280@space-board/light/agent-log-open": 2,
  "overflow-1440@space-board/dark/present": 1,
};
