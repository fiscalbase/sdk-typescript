import assert from "node:assert/strict";
import { test } from "node:test";
import { Fiscalbase } from "../dist/index.js";
const key = "fb_sandbox_fixture";
const conflict = (code) =>
  Response.json({ type: "conflict", status: 409, title: "Conflict", code }, { status: 409 });
test("empty and text HTTP errors always return a structured refusal with original headers", async () => {
  for (const [body, headers] of [
    [null, { "content-length": "0" }],
    ["temporarily unavailable", { "content-type": "text/plain" }],
  ]) {
    const sdk = new Fiscalbase(key, {
      maxRetries: 0,
      fetch: async () =>
        new Response(body, { status: 503, headers: { ...headers, "x-request-id": "trace-1" } }),
    });
    const { error, data, response, requestId } = await sdk.documents.get("invoice-id");
    assert.equal(data, undefined);
    assert.equal(error.status, 503);
    assert.equal(requestId, "trace-1");
    assert.equal(response.headers.get("x-request-id"), requestId);
  }
});
test("document iteration preserves opaque cursor, repeated filters and metadata keys across pages", async () => {
  const cursors = [];
  const sdk = new Fiscalbase(key, {
    fetch: async (req) => {
      const u = new URL(req.url);
      assert.equal(u.searchParams.get("metadata[C++ &/ñ]"), "a+b");
      assert.deepEqual(u.searchParams.getAll("status"), ["authorized", "pending"]);
      assert.equal(u.searchParams.get("limit"), "1");
      const cursor = u.searchParams.get("cursor");
      cursors.push(cursor);
      return Response.json({
        object: "list",
        data: [{ id: cursor ?? "first" }],
        prev_cursor: null,
        next_cursor: cursor ? null : "A+/==",
      });
    },
  });
  const filter = { limit: 1, status: ["authorized", "pending"], metadata: { "C++ &/ñ": "a+b" } };
  const ids = [];
  for await (const item of sdk.documents.iterate(filter)) {
    ids.push(item.id);
  }
  assert.deepEqual(ids, ["first", "A+/=="]);
  assert.deepEqual(cursors, [null, "A+/=="]);
  cursors.length = 0;
  for await (const _ of sdk.documents.iterate(filter)) {
    break;
  }
  assert.equal(cursors.length, 1);
});
test("retries an ambiguous keyed credit or conversion with the identical body, URL and headers", async () => {
  for (const operation of ["credit", "convert"]) {
    const requests = [];
    const sdk = new Fiscalbase(key, {
      fetch: async (req) => {
        requests.push([req.url, await req.text(), Object.fromEntries(req.headers)]);
        if (requests.length === 1) {
          throw new TypeError("response lost");
        }
        return Response.json({ id: "one" }, { status: 201 });
      },
    });
    const options = { idempotencyKey: "order-7", emissionPoint: "002" };
    const r =
      operation === "credit"
        ? await sdk.creditNotes.create(
            {
              modified_document: { document_id: "original" },
              lines: [{ code: "item", quantity: "1" }],
              reason: "Return",
            },
            { ...options, previewId: "a".repeat(64) },
          )
        : await sdk.quotes.convert("quote-id", {}, options);
    assert.equal(r.response.status, 201);
    assert.equal(requests.length, 2);
    assert.deepEqual(requests[0], requests[1]);
    assert.equal(new URL(requests[1][0]).searchParams.has("preview_id"), operation === "credit");
  }
});
test("retry policy distinguishes pending conflicts, permanent conflicts, unsafe POSTs, cancellation, and long Retry-After", async () => {
  for (const [code, expected] of [
    ["idempotency_key_in_progress", 2],
    ["idempotency_key_reused", 1],
  ]) {
    let calls = 0;
    const sdk = new Fiscalbase(key, {
      maxRetries: 1,
      fetch: async () => {
        calls++;
        return conflict(code);
      },
    });
    assert.equal((await sdk.quotes.convert("q", {}, { idempotencyKey: "same" })).error.code, code);
    assert.equal(calls, expected);
  }
  let calls = 0;
  const sdk = new Fiscalbase(key, {
    fetch: async () => {
      calls++;
      return new Response(null, { status: 503, headers: { "retry-after": "99999" } });
    },
  });
  assert.equal((await sdk.account.me()).error.status, 503);
  assert.equal(calls, 1);
  await sdk.quotes.create({});
  assert.equal(calls, 2);
  const abort = new AbortController();
  abort.abort();
  await assert.rejects(sdk.account.me({ signal: abort.signal }), { name: "AbortError" });
  assert.equal(calls, 2);
  const timeout = new Fiscalbase(key, {
    timeoutMs: 5,
    fetch: (req) =>
      new Promise((_, reject) => {
        req.signal.addEventListener("abort", () => reject(req.signal.reason), { once: true });
      }),
  });
  const keepAlive = setTimeout(() => {}, 100);
  try {
    await assert.rejects(timeout.account.me(), { name: "TimeoutError" });
  } finally {
    clearTimeout(keepAlive);
  }
});

test("preserves explicitly empty routing headers for API validation", async () => {
  const sent = [];
  const sdk = new Fiscalbase(key, {
    fetch: async (req) => {
      sent.push(req.headers);
      return Response.json({});
    },
  });
  await sdk.creditNotes.preview({}, { emissionPoint: "" });
  await sdk.creditNotes.create(
    {},
    { idempotencyKey: "refund", emissionPoint: "", draft: "", cashShift: "" },
  );
  await sdk.quotes.convert("q", {}, { idempotencyKey: "convert", emissionPoint: "" });
  for (const h of sent) {
    assert.equal(h.get("fiscalbase-emission-point"), "");
  }
  assert.equal(sent[1].get("fiscalbase-draft"), "");
  assert.equal(sent[1].get("fiscalbase-cash-shift"), "");
});
test("empty creation returns a protocol error; no-content deletion succeeds", async () => {
  const sdk = new Fiscalbase(key, {
    fetch: async (req) =>
      new Response(null, {
        status: req.method === "DELETE" ? 204 : 201,
        headers: { "Content-Length": "0", "x-request-id": "trace" },
      }),
  });
  const r = await sdk.quotes.convert("q", {}, { idempotencyKey: "convert" });
  assert.equal(r.error.type, "protocol_error");
  assert.equal(r.response.status, 201);
  assert.equal(r.requestId, "trace");
  assert.equal((await sdk.quotes.delete("q")).error, undefined);
});
test("retries when the connection breaks during a keyed response body", async () => {
  const sent = [];
  const sdk = new Fiscalbase(key, {
    fetch: async (req) => {
      sent.push([req.url, await req.text(), req.headers.get("idempotency-key")]);
      return sent.length === 1
        ? new Response(
            new ReadableStream({
              start(c) {
                c.error(new TypeError("terminated"));
              },
            }),
            { status: 201 },
          )
        : Response.json({ id: "same" }, { status: 201 });
    },
  });
  const r = await sdk.quotes.convert("q", {}, { idempotencyKey: "convert" });
  assert.equal(r.data.id, "same");
  assert.deepEqual(sent[0], sent[1]);
});
test("keeps a reconciliation scan on the original filters after the caller mutates them", async () => {
  const sent = [];
  const sdk = new Fiscalbase(key, {
    fetch: async (req) => {
      sent.push(new URL(req.url).searchParams);
      return Response.json({
        data: [{ id: sent.length }],
        next_cursor: sent.length === 1 ? "next" : null,
      });
    },
  });
  const f = { status: ["authorized"], metadata: { deal: "A" } };
  const iter = sdk.documents.iterate(f);
  assert.equal((await iter.next()).value.id, 1);
  f.status[0] = "pending";
  f.metadata.deal = "B";
  assert.equal((await iter.next()).value.id, 2);
  assert.equal(sent[1].get("status"), "authorized");
  assert.equal(sent[1].get("metadata[deal]"), "A");
});

test("lookup preserves leading zeroes, uses the Sandbox key and surfaces missing taxpayers", async () => {
  const calls = [];
  const sdk = new Fiscalbase(key, {
    fetch: async (req) => {
      calls.push(new URL(req.url).pathname);
      assert.equal(req.method, "GET");
      assert.equal(req.headers.get("Authorization"), `Bearer ${key}`);
      assert.equal(new URL(req.url).hostname, "api-sandbox.fiscalbase.io");
      if (calls.length === 1) {
        return Response.json({
          object: "taxpayer",
          identification: "0123456789",
          identification_type: "cedula",
          name: "Ejemplo",
          ruc: null,
          registration: null,
          stale: false,
        });
      }
      return Response.json(
        { type: "not_found", code: "taxpayer_not_found", status: 404, title: "Not found" },
        { status: 404 },
      );
    },
  });
  const found = await sdk.taxpayers.lookup("0123456789");
  assert.equal(found.data.registration, null);
  const missing = await sdk.taxpayers.lookup("1790012345001");
  assert.equal(missing.error.code, "taxpayer_not_found");
  assert.deepEqual(calls, ["/v1/ec/taxpayers/0123456789", "/v1/ec/taxpayers/1790012345001"]);
});
