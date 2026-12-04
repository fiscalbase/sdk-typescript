import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { verifyWebhook } from "../dist/webhooks.js";
const secret = "whsec_" + Buffer.from("demo-test-only-key").toString("base64");
const id = "b5399c39-87d3-4a30-9712-c88a6f06d113";
function delivery(type, options = {}) {
  const ts = String(Math.floor(Date.now() / 1000) + (options.offset ?? 0));
  const event = {
    id: options.id ?? id,
    type,
    api_version: options.version ?? "1",
    timestamp: new Date().toISOString(),
    data: options.data ?? { id: "document", label: "Café" },
    ...(options.replay !== undefined && { replay: options.replay }),
  };
  const body = JSON.stringify(event);
  const sig = createHmac("sha256", Buffer.from(secret.slice(6), "base64"))
    .update(`${id}.${ts}.${body}`)
    .digest("base64");
  const headers = {
    "Webhook-Id": id,
    "Webhook-Timestamp": ts,
    "Webhook-Signature": `v1,other v1,${sig}`,
  };
  return { body, headers };
}
test("authenticates signed UTF-8 bytes, accepts rotated signatures, preserves replay identity", () => {
  for (const type of ["invoice.authorized", "credit_note.authorized", "quote.converted"]) {
    const f = delivery(type, { replay: true });
    const { known, event } = verifyWebhook(new TextEncoder().encode(f.body), f.headers, secret);
    assert(known);
    assert.equal(event.id, id);
    assert.equal(event.replay, true);
    assert.equal(event.type, type);
  }
});
test("preserves an authenticated new event without treating it as a known type", () => {
  const f = delivery("future.event");
  assert.equal(verifyWebhook(f.body, f.headers, secret).known, false);
});
test("rejects modified bytes, expired timestamps and a mismatched signed event ID", () => {
  const f = delivery("invoice.authorized");
  assert.throws(() => verifyWebhook(f.body + " ", f.headers, secret));
  for (const opt of [{ offset: -900 }, { offset: 900 }, { id: "other" }]) {
    const bad = delivery("invoice.authorized", opt);
    assert.throws(() => verifyWebhook(bad.body, bad.headers, secret));
  }
});

test("verifies the published signature vector at its delivery time", async (t) => {
  const { readFile } = await import("node:fs/promises");
  const f = JSON.parse(
    await readFile(new URL("./fixtures/signed-delivery.json", import.meta.url), "utf8"),
  );
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(f.deliveredAt) });
  const delivery = verifyWebhook(f.rawBody, f.headers, f.testSecret);
  assert.equal(delivery.known, true);
  assert.equal(delivery.event.type, "stock_level.ran_out");
  assert.equal(delivery.event.data.on_hand, "0");
});

test("validates replay on known events and preserves unknown version data", () => {
  const bad = delivery("invoice.authorized", { replay: "false" });
  assert.throws(() => verifyWebhook(bad.body, bad.headers, secret));
  const future = delivery("invoice.authorized", { version: "2", data: [1, 2] });
  const v = verifyWebhook(future.body, future.headers, secret);
  assert.equal(v.known, false);
  assert.deepEqual(v.event.data, [1, 2]);
});
