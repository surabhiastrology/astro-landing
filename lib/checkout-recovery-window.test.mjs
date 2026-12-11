import { test } from "node:test";
import assert from "node:assert/strict";
import { isRecoveryExpired, recoveryWindowCutoff } from "./checkout-recovery-window.ts";

test("reminders expire at 24 hours, not before", () => {
  const now = new Date("2026-12-11T12:00:00Z");
  const cutoff = recoveryWindowCutoff(now);
  assert.equal(cutoff.toISOString(), "2026-12-10T12:00:00.000Z");
  assert.equal(isRecoveryExpired(new Date(cutoff.getTime() + 1), now), false);
  assert.equal(isRecoveryExpired(cutoff, now), true);
  assert.equal(isRecoveryExpired(new Date(cutoff.getTime() - 1), now), true);
  assert.equal(isRecoveryExpired(null, now), true);
  assert.equal(isRecoveryExpired(new Date("invalid"), now), true);
});
