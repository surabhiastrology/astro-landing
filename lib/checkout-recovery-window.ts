export const RECOVERY_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function recoveryWindowCutoff(now: Date): Date {
  return new Date(now.getTime() - RECOVERY_MAX_AGE_MS);
}

export function isRecoveryExpired(consentedAt: Date | null | undefined, now: Date): boolean {
  return !consentedAt || !Number.isFinite(consentedAt.getTime()) || consentedAt.getTime() <= recoveryWindowCutoff(now).getTime();
}
