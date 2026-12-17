// Lighthouse uses null scores for several different states. Only manual checks
// require a human review; informational and inapplicable checks are not failures.
export function needsLighthouseReview(audit) {
  if (!audit || ['notApplicable', 'informative', 'error'].includes(audit.scoreDisplayMode)) return false;
  if (audit.scoreDisplayMode === 'manual') return true;
  return Number.isFinite(audit.score) && audit.score < 1;
}
