import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('ships only the public v1 contract', () => {
  const spec = JSON.parse(readFileSync(new URL('../spec/openapi.json',import.meta.url)));
  assert(Object.keys(spec.paths).length > 0);
  for (const route of Object.keys(spec.paths)) {
    assert(route.startsWith('/v1/'), route);
  }
});
