DROP VIEW billing_entitlement;
CREATE VIEW billing_entitlement AS
SELECT b.*,
  CASE WHEN b.provider='abacatepay' AND a.payment_grace_until IS NOT NULL
    AND (b.status='past_due' OR (b.status='cancelled' AND a.payment_retry_cancelled=1))
    THEN a.payment_grace_until ELSE b.period_end END AS access_until
FROM billing_subscription b
LEFT JOIN abacate_subscription a ON b.provider='abacatepay' AND a.id=b.id
WHERE b.status IN ('active','past_due') OR (b.status='cancelled' AND (a.payment_retry_cancelled=1 OR b.cancel_at_period_end=1));
