import mongoose from "mongoose";
import { buildMetaPurchaseEvent, type ConfirmedPurchase } from "./meta-purchase-event";

type Environment = "preview" | "production";

function environment(): Environment | null {
  if (process.env.VERCEL_ENV === "preview") return "preview";
  if (process.env.VERCEL_ENV === "production") return "production";
  return null;
}

function collection() {
  if (!mongoose.connection.db) throw new Error("Database is not connected");
  return mongoose.connection.db.collection("meta_purchase_events");
}

/** Persist once, even when payment confirmation and webhook race each other. */
export async function enqueueMetaPurchase(purchase: ConfirmedPurchase) {
  const env = environment();
  if (!env || process.env.META_PURCHASE_ENABLED !== "true") return;
  const event = buildMetaPurchaseEvent(purchase);
  const id = `${env}:${event.event_id}`;
  await collection().updateOne(
    { _id: id as never },
    { $setOnInsert: { environment: env, event, status: "pending", attempts: 0, createdAt: new Date(), nextAttemptAt: new Date() } },
    { upsert: true },
  );
}

/** Claims use a lease so a terminated serverless function can be retried. */
export async function processMetaPurchases(limit = 3) {
  const env = environment();
  if (!env || process.env.META_PURCHASE_ENABLED !== "true") throw new Error("Meta purchase sender is disabled");
  const dataset = process.env.META_PURCHASE_DATASET_ID;
  const token = process.env.META_PURCHASE_ACCESS_TOKEN;
  const testCode = process.env.META_PURCHASE_TEST_EVENT_CODE;
  if (!dataset || !/^\d+$/.test(dataset) || !token || (env === "preview" && !testCode)) {
    throw new Error("Meta purchase sender is not configured");
  }
  const result = { checked: 0, accepted: 0, failed: 0 };
  for (let i = 0; i < Math.min(limit, 3); i++) {
    const now = new Date();
    const claim = await collection().findOneAndUpdate(
      { environment: env, $or: [{ status: "pending", nextAttemptAt: { $lte: now } }, { status: "sending", leaseUntil: { $lte: now } }] },
      { $set: { status: "sending", leaseUntil: new Date(now.getTime() + 120000) }, $inc: { attempts: 1 } },
      { returnDocument: "after" },
    );
    if (!claim) break;
    result.checked++;
    try {
      const response = await fetch(`https://graph.facebook.com/v22.0/${dataset}/events`, {
        method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ data: [claim.event], ...(env === "preview" ? { test_event_code: testCode } : {}) }),
        signal: AbortSignal.timeout(15000),
      });
      const body = await response.json();
      if (!response.ok || body.events_received !== 1) throw new Error(`meta_http_${response.status}_code_${Number(body?.error?.code) || 0}`);
      await collection().updateOne({ _id: claim._id, status: "sending", attempts: claim.attempts }, { $set: { status: "accepted", acceptedAt: new Date() }, $unset: { leaseUntil: "", lastError: "" } });
      result.accepted++;
    } catch (error) {
      const message = error instanceof Error && /^meta_http_\d+_code_\d+$/.test(error.message) ? error.message : "transport_error";
      await collection().updateOne({ _id: claim._id, status: "sending", attempts: claim.attempts }, { $set: { status: "pending", lastError: message, nextAttemptAt: new Date(Date.now() + Math.min(3600000, 60000 * 2 ** Math.min(claim.attempts, 6))) }, $unset: { leaseUntil: "" } });
      result.failed++;
    }
  }
  return result;
}
