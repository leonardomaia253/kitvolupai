// Reserve a slot atomically within each window. Failed provider requests release
// the exact windows reserved, even when another request starts a new window.
export async function reserveSeoQuota(db, subject, hourly, daily, now = Date.now()) {
  const leases = [];
  async function release() {
    for (const lease of leases.splice(0)) {
      await db.prepare("UPDATE durable_rate_limits SET hits=MAX(0,hits-1) WHERE key=? AND window_start=?")
        .bind(lease.key, lease.start).run();
    }
  }
  try {
    for (const [name, limit, duration] of [["hour", hourly, 3600000], ["day", daily, 86400000]]) {
      const key = `pagespeed-quota-${name}:${subject}`;
      const row = await db.prepare(`INSERT INTO durable_rate_limits (key,window_start,hits) VALUES (?, ?, 1)
        ON CONFLICT(key) DO UPDATE SET hits=CASE WHEN excluded.window_start-window_start>=? THEN 1 ELSE hits+1 END,
        window_start=CASE WHEN excluded.window_start-window_start>=? THEN excluded.window_start ELSE window_start END
        WHERE excluded.window_start-window_start>=? OR hits<? RETURNING window_start`)
        .bind(key, now, duration, duration, duration, limit).first();
      if (!row) { await release(); return null; }
      leases.push({ key, start: row.window_start });
    }
    return { release };
  } catch (error) { await release(); throw error; }
}

// Organization windows are rolling and shared by every member.
export async function reserveOrganizationSeo(db, organizationId, userId, devMode, limits, now = new Date()) {
  const id = crypto.randomUUID(), timestamp = now.toISOString();
  const hour = new Date(now.getTime() - 3600000).toISOString();
  const day = new Date(now.getTime() - 86400000).toISOString();
  const result = await db.prepare(`INSERT INTO usage_ledger
    (id,organization_id,user_id,feature,units,idempotency_key,created_at,dev_mode)
    SELECT ?,?,?,'seo',1,?,?,? WHERE
    (SELECT COUNT(*) FROM usage_ledger WHERE organization_id=? AND feature='seo' AND dev_mode=? AND created_at>?)<? AND
    (SELECT COUNT(*) FROM usage_ledger WHERE organization_id=? AND feature='seo' AND dev_mode=? AND created_at>?)<?`)
    .bind(id,organizationId,userId,`seo:${id}`,timestamp,devMode,
      organizationId,devMode,hour,limits.hour,organizationId,devMode,day,limits.day).run();
  if (Number(result.meta?.changes || 0) !== 1) return null;
  return { release: () => db.prepare('DELETE FROM usage_ledger WHERE id=?').bind(id).run() };
}
