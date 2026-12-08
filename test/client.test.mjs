import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Fiscalbase } from '../dist/index.js';

const order = { buyer: { identification_type: 'consumidor_final' }, lines: [{ description: 'Café', quantity: '1', unit_price: '1.00', taxes: [{ type: 'iva', rate: 'iva_15' }] }], payments: [{ method: 'sin_sistema_financiero' }] };
for (const [prefix, host] of [['sandbox', 'api-sandbox.fiscalbase.io'], ['test', 'api.fiscalbase.io'], ['live', 'api.fiscalbase.io']]) {
  test(`routes ${prefix} without crossing environments`, async () => {
    const key = `fb_${prefix}_fixture`;
    const sdk = new Fiscalbase(key, { fetch: async req => {
      assert.equal(req.url, `https://${host}/v1/me`);
      assert.equal(req.headers.get('Authorization'), `Bearer ${key}`);
      assert.equal(req.redirect, 'error');
      return Response.json({ environment: prefix });
    } });
    assert.equal((await sdk.account.me()).data.environment, prefix);
  });
}

test('invoice retries use the caller’s key and preserve the response', async () => {
  const invoice = { id: 'test-only', status: 'pending', authorization: null, access_key: '0'.repeat(49) };
  const sdk = new Fiscalbase('fb_sandbox_fixture', { fetch: async req => {
    assert.equal(req.method, 'POST');
    assert.equal(new URL(req.url).pathname, '/v1/ec/invoices');
    assert.equal(new URL(req.url).searchParams.get('preview_id'), 'a'.repeat(64));
    assert.equal(req.headers.get('Idempotency-Key'), 'order-42');
    assert.deepEqual(await req.json(), order);
    return Response.json(invoice, {status: 201});
  } });
  for (let i = 0; i < 2; i++) {
    const result = await sdk.invoices.create(order, { idempotencyKey:'order-42', previewId:'a'.repeat(64) });
    assert.equal(result.response.status, 201);
    assert.deepEqual(result.data, invoice);
  }
  for (const key of ['', ' ', 'x'.repeat(256)]) {
    assert.throws(() => sdk.invoices.create(order, { idempotencyKey: key }));
  }
  assert.throws(() => new Fiscalbase('not-an-api-key'));
});

test('returns the structured API refusal and original HTTP response', async () => {
  const problem = { type: 'conflict', status: 409, title: 'Conflict', code: 'idempotency_key_reused', request_id: 'trace' };
  const sdk = new Fiscalbase('fb_sandbox_fixture', { fetch: async () => Response.json(problem,{ status:409,headers:{'x-request-id':'trace'} }) });
  const result = await sdk.invoices.create(order, {idempotencyKey:'order-42'});
  assert.equal(result.data, undefined); assert.deepEqual(result.error,problem); assert.equal(result.response.headers.get('x-request-id'),'trace');
});

test('downloads files without JSON decoding', async () => {
  const sdk = new Fiscalbase('fb_sandbox_fixture', {fetch:async req=>req.url.endsWith('/pdf') ? new Response(Uint8Array.of(37,80,68,70)) : new Response('<xml/>')});
  assert.equal((await sdk.documents.xml('fixture')).data,'<xml/>');
  assert.deepEqual(new Uint8Array((await sdk.documents.pdf('fixture')).data),Uint8Array.of(37,80,68,70));
});
