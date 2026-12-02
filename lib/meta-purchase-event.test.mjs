import test from "node:test";
import assert from "node:assert/strict";
import { buildMetaPurchaseEvent, hashMetaIdentifier, metaPurchaseEventId } from "./meta-purchase-event.ts";

test("confirmed purchase uses the browser event ID and hashes normalized identifiers", () => {
  const result = buildMetaPurchaseEvent({ orderId: "order_ABC123", amountPaise: 119800, eventTime: 1700000000, email: "  Person@Example.com ", phone: "98765 43210" });
  assert.equal(result.event_id, "purchase_order_ABC123");
  assert.equal(result.custom_data.value, 1198);
  assert.deepEqual(result.user_data.em, [hashMetaIdentifier("person@example.com")]);
  assert.deepEqual(result.user_data.ph, [hashMetaIdentifier("919876543210")]);
});

test("invalid order and amount cannot form an event", () => {
  assert.throws(() => metaPurchaseEventId("order_bad/1"));
  assert.throws(() => buildMetaPurchaseEvent({ orderId: "order_ABC", amountPaise: 0, eventTime: 1 }));
});
