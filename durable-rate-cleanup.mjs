// Monthly tool quotas share this table with short-lived rate limits.
export async function cleanDurableRateLimits(db, now = Date.now()) {
  const day = 86400000;
  return db.prepare(`DELETE FROM durable_rate_limits WHERE key IN (
    SELECT key FROM durable_rate_limits
    WHERE window_start < ? AND (key NOT LIKE 'tool-quota:%' OR window_start < ?)
    ORDER BY window_start LIMIT 1000
  )`).bind(now - day, now - 62 * day).run();
}
