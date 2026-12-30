export type BugFlags = {
  BUG_DOUBLE_JOIN: boolean;
  BUG_STALE_VIDEO_LABEL: boolean;
  BUG_ALWAYS_LIVE_TELEMETRY: boolean;
  BUG_DROP_MARKER_SYNC: boolean;
  BUG_MISSING_AUDIT_EVENT: boolean;
};

const envFlag = (name: keyof BugFlags): boolean => process.env[name]?.trim().toLowerCase() === 'true';

const flags: BugFlags = {
  BUG_DOUBLE_JOIN: envFlag('BUG_DOUBLE_JOIN'),
  BUG_STALE_VIDEO_LABEL: envFlag('BUG_STALE_VIDEO_LABEL'),
  BUG_ALWAYS_LIVE_TELEMETRY: envFlag('BUG_ALWAYS_LIVE_TELEMETRY'),
  BUG_DROP_MARKER_SYNC: envFlag('BUG_DROP_MARKER_SYNC'),
  BUG_MISSING_AUDIT_EVENT: envFlag('BUG_MISSING_AUDIT_EVENT'),
};

export function getBugFlags(): BugFlags {
  return { ...flags };
}

export function setBugFlags(patch: Partial<BugFlags>): BugFlags {
  for (const key of Object.keys(patch) as Array<keyof BugFlags>) {
    if (typeof patch[key] === 'boolean') flags[key] = patch[key];
  }
  return getBugFlags();
}

export function isBugEnabled(flag: keyof BugFlags): boolean {
  return flags[flag];
}
