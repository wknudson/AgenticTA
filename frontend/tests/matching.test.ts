import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchingDropIndex } from '../components/agents/matchDrop';

test('matching accepts only a current activity and card option', () => {
  const valid = { activityId: 7, cardIndex: 1, optionIndex: 2 };
  assert.equal(matchingDropIndex(JSON.stringify(valid), 7, 1, 3), 2);
  for (const patch of [{ activityId: 8 }, { cardIndex: 0 }, { optionIndex: -1 }, { optionIndex: 3 }, { optionIndex: 1.5 }, { optionIndex: '2' }]) {
    assert.equal(matchingDropIndex(JSON.stringify({ ...valid, ...patch }), 7, 1, 3), null);
  }
  for (const invalid of ['', 'plain text', 'null', '{}', '[]']) assert.equal(matchingDropIndex(invalid, 7, 1, 3), null);
});
