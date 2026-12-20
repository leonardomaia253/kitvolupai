import test from 'node:test';
import assert from 'node:assert/strict';
import { needsLighthouseReview } from './lighthouse-audits.mjs';

test('Lighthouse distinguishes failures and manual checks from unavailable or irrelevant audits', () => {
  for (const mode of ['notApplicable', 'informative', 'error']) {
    assert.equal(needsLighthouseReview({ scoreDisplayMode: mode, score: null }), false);
    assert.equal(needsLighthouseReview({ scoreDisplayMode: mode, score: 0 }), false);
  }
  assert.equal(needsLighthouseReview({ scoreDisplayMode: 'manual', score: null }), true);
  assert.equal(needsLighthouseReview({ scoreDisplayMode: 'binary', score: 0 }), true);
  assert.equal(needsLighthouseReview({ scoreDisplayMode: 'numeric', score: 0.8 }), true);
  assert.equal(needsLighthouseReview({ scoreDisplayMode: 'numeric', score: 1 }), false);
  assert.equal(needsLighthouseReview(undefined), false);
});
