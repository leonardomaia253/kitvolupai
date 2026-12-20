const collections = ["companies", "followups", "goal-scenarios", "leads", "stale", "tool-history", "pricing-policy", "lead-policy"];
const status = document.getElementById("workspace-status");
const loadButton = document.getElementById("workspace-load");
const sendButton = document.getElementById("workspace-send");
const description = document.getElementById("workspace-description");
const accountLink = document.querySelector(".workspace-account-link");
if (status && loadButton && sendButton) {
  let organizationId = null;
  const queues = new Map();
  const outboxKey = (orgId,key) => `kit:org:${orgId}:sync-outbox:${key}`;
  const readOutbox = (orgId,key) => {
    try {
      const value=JSON.parse(localStorage.getItem(outboxKey(orgId,key)) || '{}');
      return {changes:Array.isArray(value.changes)?value.changes:[],deletedIds:Array.isArray(value.deletedIds)?value.deletedIds:[]};
    } catch { return {changes:[],deletedIds:[]}; }
  };
  const saveOutbox = (orgId,key,diff) => {
    const current=readOutbox(orgId,key), records=new Map();
    for(const kind of ['changes','deletedIds']) for(const item of current[kind]) records.set(item.id,{kind,item});
    for(const kind of ['changes','deletedIds']) for(const item of diff[kind] || []) {
      const prior=records.get(item.id);
      if(!prior || Date.parse(item.updatedAt)>=Date.parse(prior.item.updatedAt)) records.set(item.id,{kind,item});
    }
    const next={changes:[],deletedIds:[]};
    for(const {kind,item} of records.values()) next[kind].push(item);
    localStorage.setItem(outboxKey(orgId,key),JSON.stringify(next));
  };
  function syncNotice(message, retry=false) {
    let notice=document.getElementById('workspace-sync-notice');
    if(!notice) {
      notice=document.createElement('div'); notice.id='workspace-sync-notice'; notice.setAttribute('role','status');
      (document.querySelector('.server-tool-heading') || document.querySelector('.tools-wrap') || status).after(notice);
    }
    notice.replaceChildren(document.createTextNode(message));
    if(retry) {
      const button=document.createElement('button'); button.type='button'; button.className='tool-button secondary'; button.textContent='Tentar sincronizar';
      button.addEventListener('click',()=>{button.disabled=true; void flushOutbox().finally(()=>{button.disabled=false;});});
      notice.append(document.createTextNode(' '),button);
    }
    notice.hidden=!message;
  }
  const syncKey = (orgId) => `kit:sync:v2:${orgId}`;
  const cacheKey = (orgId) => `kit:cache-ready:v2:${orgId}`;
  const dataKey = (key, orgId = organizationId) => orgId ? `kit:org:${orgId}:${key}` : `kit:${key}`;
  const tombstoneKey = (key, orgId = organizationId) => orgId ? `kit:org:${orgId}:tombstones:${key}` : `kit:tombstones:${key}`;
  const parseRows = (raw) => { try { const value = JSON.parse(raw || "[]"); return Array.isArray(value) ? value.filter((row) => row && typeof row === "object" && !Array.isArray(row)) : []; } catch { return []; } };
  const parseTombstones = (raw) => { try { const value = JSON.parse(raw || "{}"); return value && typeof value === "object" && !Array.isArray(value) ? value : {}; } catch { return {}; } };
  const getLocal = (key) => parseRows(localStorage.getItem(dataKey(key)));
  const getLegacy = (key) => parseRows(localStorage.getItem(`kit:${key}`));
  const getTombstones = (key) => parseTombstones(localStorage.getItem(tombstoneKey(key)));
  const getLegacyTombstones = (key) => parseTombstones(localStorage.getItem(`kit:tombstones:${key}`));
  const idOf = (row) => String(row?.id || row?.cnpj || row?.code || "");
  const setState = (key, rows, tombstones = {}) => { localStorage.setItem(dataKey(key), JSON.stringify(rows)); localStorage.setItem(tombstoneKey(key), JSON.stringify(tombstones)); };
  async function fetchOrganizationData() {
    const stores = Object.fromEntries(collections.map((key) => [key, []]));
    let cursor = null, initialized = false, pages = 0;
    do {
      const params = new URLSearchParams({ organizationId });
      if (cursor) params.set("cursor", cursor);
      const response = await fetch(`/api/workspace/data?${params}`, { credentials: "same-origin", cache: "no-store" });
      if (!response.ok) throw new Error("Não foi possível carregar os dados da organização.");
      const page = await response.json();
      initialized = page.initialized;
      for (const key of collections) stores[key].push(...(page.stores?.[key] || []));
      cursor = page.nextCursor || null;
      if (++pages > 1000) throw new Error("O espaço contém dados demais para carregar de uma vez. Exporte-os por organização e contate o suporte.");
    } while (cursor);
    return { initialized, stores };
  }
  const hasLocalData = () => collections.some((key) => getLocal(key).length || Object.keys(getTombstones(key)).length || getLegacy(key).length || Object.keys(getLegacyTombstones(key)).length);
  const collectForImport = (key) => {
    const rows = new Map();
    for (const row of [...getLocal(key), ...getLegacy(key)]) {
      const id = idOf(row), prior = rows.get(id);
      if (id && (!prior || (Date.parse(row.updatedAt || "") || 0) >= (Date.parse(prior.updatedAt || "") || 0))) rows.set(id, row);
    }
    const tombstones = { ...getLegacyTombstones(key), ...getTombstones(key) };
    return { rows: [...rows.values()], tombstones };
  };
  const clearLegacyData = () => { for (const key of collections) { localStorage.removeItem(`kit:${key}`); localStorage.removeItem(`kit:tombstones:${key}`); } };
  const encoder = new TextEncoder();
  async function postStores(stores, force = false) {
    if (!organizationId || (!force && sessionStorage.getItem(syncKey(organizationId)) !== "2")) return;
    const maxBytes = 800_000;
    let batch = {}, bytes = encoder.encode(JSON.stringify({ organizationId, stores: {} })).byteLength, hasRows = false;
    for (const diff of Object.values(stores)) {
      const ids = new Set();
      for (const item of [...(diff.changes || []), ...(diff.deletedIds || [])]) {
        if (ids.has(item.id)) throw new Error("Um registro aparece ao mesmo tempo como alterado e excluído. Revise a lista local antes de sincronizar.");
        ids.add(item.id);
      }
    }
    const flush = async () => {
      if (!Object.keys(batch).length) return;
      const response = await fetch("/api/workspace/data", { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ organizationId, stores: batch }) });
      if (!response.ok) throw new Error((await response.text()) || "Falha ao sincronizar com a organização.");
      batch = {}; bytes = encoder.encode(JSON.stringify({ organizationId, stores: {} })).byteLength; hasRows = false;
    };
    try {
      for (const [key, diff] of Object.entries(stores)) {
        for (const kind of ["changes", "deletedIds"]) {
          for (const item of diff[kind] || []) {
            const encoded = JSON.stringify(item), itemBytes = encoder.encode(encoded).byteLength;
            if (batch[key]?.[kind].length >= 1000) await flush();
            if (!batch[key]) {
              const property = JSON.stringify({ [key]: { changes: [], deletedIds: [] } });
              bytes += encoder.encode(property.slice(1, -1)).byteLength + (Object.keys(batch).length ? 1 : 0);
              batch[key] = { changes: [], deletedIds: [] };
            }
            const comma = batch[key][kind].length ? 1 : 0;
            if (bytes + comma + itemBytes > maxBytes && hasRows) {
              await flush();
              const property = JSON.stringify({ [key]: { changes: [], deletedIds: [] } });
              bytes += encoder.encode(property.slice(1, -1)).byteLength;
              batch[key] = { changes: [], deletedIds: [] };
            }
            batch[key][kind].push(item); bytes += comma + itemBytes; hasRows = true;
          }
        }
      }
      if (!hasRows) batch = Object.fromEntries(Object.keys(stores).map((key) => [key, { changes: [], deletedIds: [] }]));
      await flush();
    } catch (error) { throw error; }
  }
  function drainKey(orgId,key) {
    const queueKey=orgId+':'+key, previous=queues.get(queueKey) || Promise.resolve();
    const next=previous.catch(()=>{}).then(async()=>{
      if(orgId!==organizationId) return false;
      const snapshot=readOutbox(orgId,key);
      if(!snapshot.changes.length && !snapshot.deletedIds.length) return true;
      try {
        await postStores({[key]:snapshot},true);
        const current=readOutbox(orgId,key);
        for(const kind of ['changes','deletedIds']) {
          const sent=new Set(snapshot[kind].map(item=>JSON.stringify(item)));
          current[kind]=current[kind].filter(item=>!sent.has(JSON.stringify(item)));
        }
        if(current.changes.length || current.deletedIds.length) localStorage.setItem(outboxKey(orgId,key),JSON.stringify(current));
        else localStorage.removeItem(outboxKey(orgId,key));
        return true;
      } catch {return false;}
    });
    queues.set(queueKey,next);
    return next;
  }
  async function flushOutbox() {
    if(!organizationId) return false;
    const results=await Promise.all(collections.map(key=>drainKey(organizationId,key)));
    const ok=results.every(Boolean);
    syncNotice(ok?'':'Há alterações aguardando sincronização. Elas permanecem neste navegador.',!ok);
    return ok;
  }
  window.kitSyncSuspended = false;
  window.kitSyncStore = (key, diff) => {
    if (!collections.includes(key) || !organizationId || sessionStorage.getItem(syncKey(organizationId)) !== "2") return;
    try {saveOutbox(organizationId,key,diff);}
    catch {syncNotice('Não foi possível guardar a fila de sincronização. Exporte um backup antes de sair.');return;}
    void drainKey(organizationId,key).then(ok=>{
      if(!ok) syncNotice('Há alterações aguardando sincronização. Elas permanecem neste navegador.',true);
    });
  };
  window.addEventListener('online',()=>{if(membershipVerifiedForOutbox()) void flushOutbox();});
  function membershipVerifiedForOutbox() {return Boolean(organizationId && window.kitWorkspaceVerified);}

  function mergeRemote(remote) {
    let changed = false;
    const pending = {};
    for (const key of collections) {
      const local = new Map(getLocal(key).map((row) => [idOf(row), row]));
      const tombstones = getTombstones(key);
      const remoteRows = new Map((remote.stores[key] || []).map((row) => [row.id, row]));
      const changes = [], deletedIds = [];
      for (const id of new Set([...local.keys(), ...Object.keys(tombstones), ...remoteRows.keys()])) {
        const row = remoteRows.get(id), localRow = local.get(id), localDeletedAt = tombstones[id];
        const localTime = Math.max(Date.parse(localRow?.updatedAt || "") || 0, Date.parse(localDeletedAt || "") || 0);
        const remoteTime = row ? Date.parse(row.updatedAt) || 0 : 0;
        if (!row) {
          if (localDeletedAt) deletedIds.push({ id, updatedAt: localDeletedAt });
          else if (localRow) {
            const updatedAt = localRow.updatedAt || new Date().toISOString();
            const normalized = { ...localRow, updatedAt };
            local.set(id, normalized);
            changes.push({ id, record: normalized, updatedAt });
          }
        } else if (row.deleted && remoteTime >= localTime) {
          local.delete(id); tombstones[id] = row.updatedAt; changed = true;
        } else if (!row.deleted && remoteTime >= localTime) {
          local.set(id, { ...row.record, updatedAt: row.updatedAt }); delete tombstones[id]; changed = true;
        } else if (localDeletedAt && Date.parse(localDeletedAt) > remoteTime) {
          deletedIds.push({ id, updatedAt: localDeletedAt });
        } else if (localRow && Date.parse(localRow.updatedAt || "") > remoteTime) {
          changes.push({ id, record: localRow, updatedAt: localRow.updatedAt });
        }
      }
      setState(key, [...local.values()], tombstones);
      if (changes.length || deletedIds.length) pending[key] = { changes, deletedIds };
    }
    return { changed, pending };
  }

  async function pullAndMerge() {
    const remote = await fetchOrganizationData();
    if (!remote.initialized) {
      sessionStorage.setItem(syncKey(organizationId), "2");
      const initialStores = Object.fromEntries(collections.map((key) => [key, { changes: getLocal(key).map((record) => ({ id: idOf(record), record, updatedAt: record.updatedAt || new Date().toISOString() })), deletedIds: Object.entries(getTombstones(key)).map(([id, updatedAt]) => ({ id, updatedAt })) }]));
      await postStores(initialStores);
      const marker = cacheKey(organizationId);
      if (!sessionStorage.getItem(marker)) { sessionStorage.setItem(marker, "1"); location.reload(); }
      return;
    }
    let merged;
    window.kitSyncSuspended = true;
    try { merged = mergeRemote(remote); }
    finally { window.kitSyncSuspended = false; }
    const {changed,pending}=merged;
    sessionStorage.setItem(syncKey(organizationId), "2");
    if (Object.keys(pending).length) {
      for (const [key, diff] of Object.entries(pending)) saveOutbox(organizationId, key, diff);
      if (!await flushOutbox()) throw new Error('Há alterações aguardando sincronização.');
    }
    const marker = cacheKey(organizationId);
    if (changed && !sessionStorage.getItem(marker)) { sessionStorage.setItem(marker, "1"); location.reload(); }
    status.textContent = "Dados da equipe atualizados neste navegador. Alterações novas serão sincronizadas automaticamente.";
    window.dispatchEvent(new CustomEvent("kit:workspace-synced"));
  }

  async function sendLocal() {
    const stores = Object.fromEntries(collections.map((key) => {
      const candidate = collectForImport(key);
      const changes = candidate.rows.map((record) => { const updatedAt = record.updatedAt || new Date().toISOString(); return { id: idOf(record), record: { ...record, updatedAt }, updatedAt }; });
      const tombstones = { ...candidate.tombstones };
      for (const record of changes) if ((Date.parse(tombstones[record.id] || "") || 0) <= (Date.parse(record.updatedAt) || 0)) delete tombstones[record.id];
      return [key, { changes: changes.filter(row=>!Object.hasOwn(tombstones,row.id)), deletedIds: Object.entries(tombstones).map(([id, updatedAt]) => ({ id, updatedAt })) }];
    }));
    const batches=Object.values(stores);
    if(!confirm([description?.textContent,'Registros para mesclar: '+batches.reduce((n,b)=>n+b.changes.length,0),'Exclusões para sincronizar: '+batches.reduce((n,b)=>n+b.deletedIds.length,0),'A versão mais recente prevalece. Em caso de empate, a exclusão prevalece. Enviar à equipe?'].join('\n'))) return;
    await postStores(stores, true);
    clearLegacyData();
    sessionStorage.setItem(syncKey(organizationId), "2"); sessionStorage.removeItem(cacheKey(organizationId));
    await pullAndMerge();
  }

  async function loadOrganization() {
    if (!confirm("Os dados locais e alterações ainda não sincronizadas serão substituídos pelos dados da organização. Baixe um backup antes se quiser guardá-los.")) return;
    await Promise.all([...queues.values()]);
    const remote = await fetchOrganizationData();
    window.kitSyncSuspended = true;
    for (const key of collections) {
      localStorage.removeItem(outboxKey(organizationId,key));
      const rows = [], tombstones = {};
      for (const row of remote.stores[key] || []) { if (row.deleted) tombstones[row.id] = row.updatedAt; else rows.push({ ...row.record, updatedAt: row.updatedAt }); }
      setState(key, rows, tombstones);
    }
    clearLegacyData();
    window.kitSyncSuspended = false;
    sessionStorage.setItem(syncKey(organizationId), "2"); sessionStorage.setItem(cacheKey(organizationId), "1");
    location.reload();
  }

  loadButton.addEventListener("click", () => loadOrganization().catch((error) => { status.textContent = error.message; }));
  sendButton.addEventListener("click", () => sendLocal().catch((error) => { status.textContent = error.message; }));

  (async () => {
    let membershipVerified = false;
    const clearUnverifiedOrganization = () => {
      if (sessionStorage.getItem("kit:active-organization")) {
        sessionStorage.removeItem("kit:active-organization");
        location.reload();
        return true;
      }
      document.documentElement.classList.remove("workspace-auth-pending");
      return false;
    };
    try {
      const sessionResponse = await fetch("/api/auth/get-session", { credentials: "same-origin", cache: "no-store" });
      if (!sessionResponse.ok) { if (!clearUnverifiedOrganization()) status.textContent = "Não foi possível confirmar sua sessão. Atualize a página e tente novamente."; return; }
      const authSession = await sessionResponse.json();
      if (!authSession?.user?.id) {
        if (sessionStorage.getItem("kit:active-organization")) {
          sessionStorage.removeItem("kit:active-organization");
          location.reload();
          return;
        }
        document.documentElement.classList.remove("workspace-auth-pending");
        return;
      }
      const workspaceResponse = await fetch("/api/workspace", { credentials: "same-origin", cache: "no-store" });
      if (!workspaceResponse.ok) {
        if (!clearUnverifiedOrganization()) status.textContent = "Não foi possível confirmar a organização. Tente novamente.";
        return;
      }
      const workspace = await workspaceResponse.json();
      if (!workspace.organizations?.length) {
        if (clearUnverifiedOrganization()) return;
        status.textContent = "Crie uma organização para habilitar a sincronização.";
        if (description) description.textContent = "Crie uma organização para compartilhar os registros deste navegador com sua equipe.";
        if (accountLink) accountLink.textContent = "Criar organização";
        document.documentElement.classList.remove("workspace-auth-pending");
        return;
      }
      const organizationAtPageLoad = sessionStorage.getItem("kit:active-organization") || "";
      const sessionOrganizationId = authSession.session?.activeOrganizationId || "";
      organizationId = sessionOrganizationId || organizationAtPageLoad || workspace.organizations[0].id;
      if (!workspace.organizations.some((org) => org.id === organizationId)) organizationId = workspace.organizations[0].id;
      if (organizationAtPageLoad !== organizationId) {
        sessionStorage.setItem("kit:active-organization", organizationId);
        location.reload(); return;
      }
      sessionStorage.setItem("kit:active-organization", organizationId);
      const activeOrganization = workspace.organizations.find((org) => org.id === organizationId);
      window.kitWorkspaceRole = activeOrganization?.role || '';
      if (description) description.textContent = `Organização conectada${activeOrganization?.name ? `: ${activeOrganization.name}` : ""}. Confira o estado da sincronização.`;
      if (accountLink) accountLink.textContent = "Gerenciar organização";
      membershipVerified = true;
      window.kitWorkspaceVerified=true;
      document.documentElement.classList.remove("workspace-auth-pending");
      if (!await flushOutbox()) return;
      const result = await fetchOrganizationData();
      const remote = result;
      const syncedHere = sessionStorage.getItem(syncKey(organizationId)) === "2";
      const localExists = hasLocalData();
      if (!syncedHere && localExists) {
        status.textContent = remote.initialized ? "Encontramos dados locais e da equipe. Você pode substituir os dados deste navegador pelos da equipe ou adicionar os dados locais à equipe; alterações mais recentes prevalecem." : "A equipe ainda não tem registros. Você pode iniciar o espaço compartilhado com os dados deste navegador.";
        loadButton.hidden = !remote.initialized; sendButton.hidden = false;
        return;
      }
      if (!remote.initialized && !localExists) {
        sessionStorage.setItem(syncKey(organizationId), "2");
        for (const key of collections) window.kitSyncStore(key, { changes: [], deletedIds: [] });
        const response = await fetch("/api/workspace/data", { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ organizationId, stores: Object.fromEntries(collections.map((key) => [key, { changes: [], deletedIds: [] }])) }) });
        if (!response.ok) throw new Error("Não foi possível inicializar o espaço de trabalho.");
        return;
      }
      await pullAndMerge();
    } catch (error) { if (membershipVerified || !clearUnverifiedOrganization()) status.textContent = error.message || "A sincronização não está disponível agora."; }
  })();
}
