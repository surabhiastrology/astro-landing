import { test } from "node:test";
import assert from "node:assert/strict";
import { recoveryDelayMs } from "./checkout-recovery-delay.ts";

test("production defaults to ten minutes and accepts a configured delay", () => {
  assert.equal(recoveryDelayMs(false), 600000);
  assert.equal(recoveryDelayMs(false, " 25 "), 1500000);
  for (const invalid of ["", "0", "-1", "1.5", "1440", "hello"]) {
    assert.equal(recoveryDelayMs(false, invalid), 600000);
  }
});

test("preview keeps its two-minute test delay", () => {
  assert.equal(recoveryDelayMs(true, "10"), 120000);
});
