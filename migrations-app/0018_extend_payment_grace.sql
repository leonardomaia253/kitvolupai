UPDATE abacate_subscription
SET payment_grace_until = strftime('%Y-%m-%dT%H:%M:%fZ', period_end, '+7 days')
WHERE status IN ('past_due','cancelled')
  AND (status = 'past_due' OR payment_retry_cancelled = 1)
  AND payment_grace_until = strftime('%Y-%m-%dT%H:%M:%fZ', period_end, '+5 days');
