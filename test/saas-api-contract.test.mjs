import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('the SaaS contract has resolvable references and well-formed operations', () => {
  const contract = JSON.parse(readFileSync(new URL('../doc/unified/05-openapi.json', import.meta.url), 'utf8'));
  const operations = new Set();

  function checkReferences(node) {
    if (node === null || typeof node !== 'object') return;
    if (node.$ref) {
      assert.ok(node.$ref.startsWith('#/'), node.$ref);
      const target = node.$ref.slice(2).split('/').reduce((parent, key) => parent?.[key], contract);
      assert.ok(target, node.$ref);
    }
    for (const value of Object.values(node)) checkReferences(value);
  }

  checkReferences(contract);
  for (const [path, methods] of Object.entries(contract.paths)) {
    const pathParameters = [...path.matchAll(/\{([^}]+)\}/g)].map(match => match[1]).sort();
    for (const operation of Object.values(methods)) {
      assert.ok(operation.operationId && !operations.has(operation.operationId), operation.operationId);
      operations.add(operation.operationId);
      const parameters = (operation.parameters ?? []).filter(p => p.in === 'path' && p.required).map(p => p.name).sort();
      assert.deepEqual(parameters, pathParameters, operation.operationId);
      const permissions = operation['x-permissions'];
      assert.ok(Array.isArray(permissions) && permissions.length > 0, operation.operationId);
      assert.ok(permissions.every(key => /^[a-z]+(?:[.][a-z]+)*$/.test(key)), operation.operationId);
    }
  }
  for (const required of ['listShop', 'createShop', 'submitSurvey', 'approveReview', 'rejectReview']) {
    assert.ok(operations.has(required), required);
  }
});

