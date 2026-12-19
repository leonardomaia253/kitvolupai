const encoder = new TextEncoder();
const encode = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const decode = value => Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')), c=>c.charCodeAt(0));
async function key(secret) {
  if(typeof secret !== 'string' || secret.length < 16) throw new Error('cursor_unavailable');
  return crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}
export async function signPlayCursor(secret, repository, next, expires = Date.now()+1800000) {
  const payload=encode(encoder.encode(JSON.stringify({repository,...next,expires})));
  const signature=await crypto.subtle.sign('HMAC',await key(secret),encoder.encode('play-audit-v1.'+payload));
  return payload+'.'+encode(new Uint8Array(signature));
}
export async function readPlayCursor(secret, repository, cursor) {
  try {
    if(typeof cursor!=='string' || cursor.length>700 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(cursor)) return null;
    const [payload,signature]=cursor.split('.');
    if(!await crypto.subtle.verify('HMAC',await key(secret),decode(signature),encoder.encode('play-audit-v1.'+payload))) return null;
    const data=JSON.parse(new TextDecoder().decode(decode(payload)));
    if(data.repository!==repository || !/^[a-f0-9]{40}$/.test(data.commit) || !/^[a-f0-9]{40}$/.test(data.tree) ||
       !Number.isInteger(data.offset) || data.offset<1 || data.offset>=2000 ||
       !Number.isFinite(data.expires) || data.expires<Date.now()) return null;
    return {commit:data.commit,tree:data.tree,offset:data.offset,expires:data.expires};
  } catch { return null; }
}
