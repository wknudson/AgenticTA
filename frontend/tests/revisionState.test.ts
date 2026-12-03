import assert from 'node:assert/strict';
import { test } from 'node:test';
import { revisionStatus } from '../components/agents/materials/revisionState';

test('a draft with no approval never claims approval or publication', () => {
  assert.equal(revisionStatus({ status: 'draft', approval: null }), 'draft');
});

test('review decision and applied outcome remain distinct', () => {
  const approval = { approval_id: 1, status: 'approved' as const, allowed_decisions: [] };
  assert.equal(revisionStatus({ status: 'draft', approval }), 'queued');
  assert.equal(revisionStatus({ status: 'applied', approval }), 'applied');
  assert.equal(revisionStatus({ status: 'not_applied', approval }), 'not_applied');
  assert.equal(revisionStatus({ status: 'draft', approval: { ...approval, status: 'rejected' } }), 'rejected');
});
