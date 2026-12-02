import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { buildMetaPurchaseEvent } from "./meta-purchase-event.ts";

function setup() {
  const rows = new Map();
  const collection = {
    async updateOne(query, update) {
      let row = rows.get(query._id);
      if (update.$setOnInsert) {
        if (!row) rows.set(query._id, { _id: query._id, ...structuredClone(update.$setOnInsert) });
      } else if (row && row.status === query.status && row.attempts === query.attempts) {
        Object.assign(row, update.$set);
        for (const key of Object.keys(update.$unset || {})) delete row[key];
      }
      return {};
    },
    async findOneAndUpdate(query, update) {
      const now = query.$or[0].nextAttemptAt.$lte;
      const row = [...rows.values()].find(r => r.environment === query.environment && ((r.status === 'pending' && r.nextAttemptAt <= now) || (r.status === 'sending' && r.leaseUntil <= now)));
      if (!row) return null;
      Object.assign(row, update.$set);
      row.attempts++;
      return structuredClone(row);
    },
  };
  const env = { VERCEL_ENV: 'preview', META_PURCHASE_ENABLED: 'true', META_PURCHASE_DATASET_ID: '123', META_PURCHASE_ACCESS_TOKEN: 'fake-token', META_PURCHASE_TEST_EVENT_CODE: 'TEST123' };
  const requests = [];
  let succeed = true;
  const compiled = ts.transpileModule(fs.readFileSync(new URL('./meta-purchase-queue.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  const context = { module, exports: module.exports, require: name => name === 'mongoose' ? { connection: { db: { collection: () => collection } } } : { buildMetaPurchaseEvent }, process: { env }, fetch: async (url, options) => { requests.push({ url, options }); return { ok: succeed, status: succeed ? 200 : 500, json: async () => succeed ? { events_received: 1 } : { error: { code: 1 } } }; }, AbortSignal, Date, Error };
  vm.runInNewContext(compiled, context);
  return { api: module.exports, rows, env, requests, fail: () => { succeed = false; } };
}

const purchase = { orderId: 'order_ABC123', amountPaise: 99900, eventTime: 1700000000, email: 'test@example.com' };

test('both payment paths enqueue one event and preview sends only as a Meta test', async () => {
  const { api, rows, requests } = setup();
  await Promise.all([api.enqueueMetaPurchase(purchase), api.enqueueMetaPurchase(purchase)]);
  assert.equal(rows.size, 1);
  const result = await api.processMetaPurchases();
  assert.equal(result.accepted, 1);
  assert.equal([...rows.values()][0].status, 'accepted');
  assert.equal(JSON.parse(requests[0].options.body).test_event_code, 'TEST123');
  assert.equal(JSON.parse(requests[0].options.body).data[0].event_id, 'purchase_order_ABC123');
  assert.equal(requests[0].url.includes('fake-token'), false);
});

test('failed sends are delayed for retry; preview cannot send without a test code', async () => {
  const { api, rows, env, fail } = setup();
  await api.enqueueMetaPurchase(purchase);
  delete env.META_PURCHASE_TEST_EVENT_CODE;
  await assert.rejects(api.processMetaPurchases());
  env.META_PURCHASE_TEST_EVENT_CODE = 'TEST123';
  fail();
  const result = await api.processMetaPurchases();
  assert.equal(result.failed, 1);
  const row = [...rows.values()][0];
  assert.equal(row.status, 'pending');
  assert.ok(row.nextAttemptAt.getTime() > Date.now());
  assert.equal((await api.processMetaPurchases()).checked, 0);
});
