// Public liveness/readiness response deliberately excludes infrastructure details.
export async function readiness(env, now = Date.now()) {
  if (!env.APP || !env.LINKS) return Response.json({ status:'unavailable' }, { status:503, headers:{ 'Cache-Control':'no-store' } });
  try {
    const [, , heartbeat] = await Promise.all([
      env.APP.prepare('SELECT id FROM support_ticket LIMIT 1').all(),
      env.LINKS.prepare('SELECT key FROM durable_rate_limits LIMIT 1').all(),
      env.APP.prepare("SELECT completed_at FROM billing_scheduler_health WHERE id='billing'").first(),
      env.APP.prepare('SELECT id FROM support_message LIMIT 1').all(),
      env.APP.prepare('SELECT organization_id,month_utc FROM workspace_activity_month LIMIT 1').all(),
      env.APP.prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND name IN ('workspace_activity_record','workspace_activity_release','support_message_touch')").all().then(({results})=>{
        if (results?.length!==3) throw new Error('Required database triggers are missing');
      }),
    ]);
    const completed = Date.parse(heartbeat?.completed_at || '');
    // The financial scheduler runs every five minutes. Allow several missed
    // executions before reporting the service as degraded.
    if (!Number.isFinite(completed) || completed > now + 60000 || now - completed > 20 * 60000)
      return Response.json({ status:'unavailable' }, { status:503, headers:{ 'Cache-Control':'no-store' } });
    return Response.json({ status:'ok' }, { headers:{ 'Cache-Control':'no-store' } });
  } catch {
    return Response.json({ status:'unavailable' }, { status:503, headers:{ 'Cache-Control':'no-store' } });
  }
}
