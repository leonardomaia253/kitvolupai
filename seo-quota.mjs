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
      const key = `pagespeed-browser-${name}:${subject}`;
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
