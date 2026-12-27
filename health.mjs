// Public liveness/readiness response deliberately excludes infrastructure details.
export async function readiness(env) {
  if (!env.APP || !env.LINKS) return Response.json({ status:'unavailable' }, { status:503, headers:{ 'Cache-Control':'no-store' } });
  try {
    await Promise.all([
      env.APP.prepare('SELECT id FROM support_ticket LIMIT 1').all(),
      env.LINKS.prepare('SELECT key FROM durable_rate_limits LIMIT 1').all(),
    ]);
    return Response.json({ status:'ok' }, { headers:{ 'Cache-Control':'no-store' } });
  } catch {
    return Response.json({ status:'unavailable' }, { status:503, headers:{ 'Cache-Control':'no-store' } });
  }
}
