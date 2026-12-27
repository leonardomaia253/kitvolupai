const TARGETS = ['/api/ready', '/ferramentas/'];

export async function probeAvailability(fetcher = fetch) {
  const results = await Promise.all(TARGETS.map(async path => {
    try {
      const response = await fetcher('https://kit.volupai.com' + path, {
        signal:AbortSignal.timeout(15000), redirect:'error', cache:'no-store',
      });
      if (!response.ok) { console.warn('Availability probe HTTP failure.', {path,status:response.status}); return false; }
      if (path === '/api/ready') return (await response.json()).status === 'ok';
      return (await response.text()).includes('Volup');
    } catch { console.warn('Availability probe request failed.', {path}); return false; }
  }));
  return results.every(Boolean) ? 'ok' : 'down';
}

export async function monitorAvailability(env, now = new Date(), fetcher = fetch) {
  const state = await probeAvailability(fetcher);
  const stamp = now.toISOString(), token = crypto.randomUUID();
  const lease = new Date(now.getTime() + 15 * 60000).toISOString();
  const reminder = new Date(now.getTime() - 60 * 60000).toISOString();
  if (!env.EMAIL || !env.ALERT_FROM || !env.ALERT_TO) throw new Error('monitor_email_not_configured');
  let claimed = false;
  try {
    await env.APP.prepare("INSERT OR IGNORE INTO availability_monitor(id,state,notified_state,updated_at) VALUES ('public',?,'ok',?)")
      .bind(state,stamp).run();
    await env.APP.prepare("UPDATE availability_monitor SET state=?,updated_at=? WHERE id='public'").bind(state,stamp).run();
    const claim = await env.APP.prepare(`UPDATE availability_monitor SET claim_token=?,lease_until=?
      WHERE id='public' AND state=? AND (lease_until IS NULL OR lease_until<=?)
      AND (notified_state<>state OR (state='down' AND (last_sent_at IS NULL OR last_sent_at<=?)))
      RETURNING id`).bind(token,lease,state,stamp,reminder).first();
    if (!claim) return {state, notification:'unchanged'};
    claimed = true;
    await env.EMAIL.send({from:env.ALERT_FROM,to:env.ALERT_TO,
      subject:state==='down'?'Kit Volup AI · indisponibilidade':'Kit Volup AI · serviço recuperado',
      text:state==='down'?'A verificação externa do Kit falhou. Confira https://kit.volupai.com/api/ready e os logs do Worker.'
        :'A verificação externa do Kit voltou a responder normalmente.'});
    await env.APP.prepare(`UPDATE availability_monitor SET notified_state=?,last_sent_at=?,claim_token=NULL,lease_until=NULL
      WHERE id='public' AND claim_token=?`).bind(state,stamp,token).run();
    return {state,notification:'sent'};
  } catch (error) {
    // If D1 is unavailable, retain a bounded fallback notification cadence.
    if (!claimed && state==='down' && now.getUTCMinutes()%30<5) {
      await env.EMAIL.send({from:env.ALERT_FROM,to:env.ALERT_TO,subject:'Kit Volup AI · monitor degradado',
        text:'O serviço e o armazenamento de estado do monitor precisam de verificação.'});
    }
    throw error;
  }
}
