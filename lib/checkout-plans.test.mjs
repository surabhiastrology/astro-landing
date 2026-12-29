import assert from "node:assert/strict";
import test from "node:test";
import {
  getCheckoutAmount,
  getCheckoutPlan,
  getCheckoutPlanByReportType,
  getCheckoutPlanByWhatsAppSelection,
} from "./checkout-plans.ts";

test("2027 add-on and urgent delivery combine without changing other plans", () => {
  const kundali = getCheckoutPlanByReportType("Surbhi Kundali - 10-Yr Report + 1Question");
  assert.ok(kundali);
  assert.deepEqual([getCheckoutAmount(kundali, false), getCheckoutAmount(kundali, true), getCheckoutAmount(kundali, false, true), getCheckoutAmount(kundali, true, true)], [999, 1198, 1298, 1497]);
  const consultation = getCheckoutPlanByReportType("Surbhi Consultation - Voice Call");
  assert.equal(getCheckoutAmount(consultation, false, true), 11000);
});

test("voice consultation WhatsApp choice opens the correct checkout plan and price", () => {
  const selected = getCheckoutPlanByWhatsAppSelection("surbhi_consultation", "consultation_voice");
  assert.ok(selected);
  assert.equal(selected.plan, "Voice Call");
  assert.equal(selected.reportType, "Surbhi Consultation - Voice Call");

  const checkoutUrl = new URL("https://kundalireport.surabhiastrology.com/checkout");
  checkoutUrl.searchParams.set("service", selected.service);
  checkoutUrl.searchParams.set("plan", selected.plan);
  const checkoutPlan = getCheckoutPlan(
    checkoutUrl.searchParams.get("service"),
    checkoutUrl.searchParams.get("plan"),
  );

  assert.equal(checkoutPlan, selected);
  assert.equal(getCheckoutPlanByReportType(selected.reportType), selected);
  assert.equal(getCheckoutAmount(selected, false), 11000);
  assert.equal(getCheckoutAmount(selected, true), 11000);
});

test("video consultation retains its existing price", () => {
  const selected = getCheckoutPlanByWhatsAppSelection("surbhi_consultation", "consultation_video");
  assert.ok(selected);
  assert.equal(getCheckoutAmount(selected, false), 15000);
});
