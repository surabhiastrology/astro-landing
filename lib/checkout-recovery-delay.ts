/** Preview keeps its short test delay; production defaults safely to 10 minutes. */
export function recoveryDelayMs(preview: boolean, configuredMinutes?: string): number {
  if (preview) return 2 * 60 * 1000;
  const value = configuredMinutes?.trim();
  const minutes = value && /^\d+$/.test(value) ? Number(value) : 10;
  // The recovery window expires after 24 hours, so reject delays outside it.
  return (Number.isSafeInteger(minutes) && minutes >= 1 && minutes <= 1439 ? minutes : 10) * 60 * 1000;
}
