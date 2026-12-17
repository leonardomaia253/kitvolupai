// Encrypt provider card tokens only. Raw card numbers and CVV must never reach this module.
const encoder = new TextEncoder();
const encode = bytes => btoa(Array.from(new Uint8Array(bytes), byte => String.fromCharCode(byte)).join(''));
const decode = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));

async function vaultKey(secret) {
  let bytes;
  try { bytes = decode(secret); } catch { throw new Error('billing_vault_key_invalid'); }
  if (bytes.length !== 32) throw new Error('billing_vault_key_invalid');
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt','decrypt']);
}
function context(organizationId, mode) {
  if (typeof organizationId !== 'string' || !organizationId || organizationId.length > 128 || !['sandbox','production'].includes(mode)) throw new Error('billing_vault_context_invalid');
  return encoder.encode(JSON.stringify(['abacate-card-v1', organizationId, mode]));
}
export async function sealCardToken(secret, organizationId, mode, token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{8,200}$/.test(token) || (mode === 'production' && token.startsWith('dev_'))) throw new Error('billing_card_token_invalid');
  const additionalData = context(organizationId, mode), iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name:'AES-GCM', iv, additionalData }, await vaultKey(secret), encoder.encode(token));
  return `v1.${encode(iv)}.${encode(cipher)}`;
}
export async function openCardToken(secret, organizationId, mode, value) {
  const [version, iv, cipher, extra] = String(value).split('.');
  if (version !== 'v1' || !iv || !cipher || extra) throw new Error('billing_card_token_invalid');
  const plain = await crypto.subtle.decrypt({ name:'AES-GCM', iv:decode(iv), additionalData:context(organizationId, mode) }, await vaultKey(secret), decode(cipher));
  return new TextDecoder('utf-8',{fatal:true}).decode(plain);
}

export async function sealBillingCustomer(secret, organizationId, mode, customer) {
  context(organizationId, mode);
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const additionalData=encoder.encode(JSON.stringify(['abacate-customer-v1',organizationId,mode]));
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData},await vaultKey(secret),encoder.encode(JSON.stringify(customer)));
  return `v1.${encode(iv)}.${encode(cipher)}`;
}
export async function openBillingCustomer(secret, organizationId, mode, value) {
  const [version,iv,cipher,extra]=String(value).split('.');
  if(version!=='v1'||!iv||!cipher||extra) throw new Error('billing_customer_invalid');
  context(organizationId, mode);
  const additionalData=encoder.encode(JSON.stringify(['abacate-customer-v1',organizationId,mode]));
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(iv),additionalData},await vaultKey(secret),decode(cipher));
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(plain));
}
