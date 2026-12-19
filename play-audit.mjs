import { readBoundedText } from './request-body.mjs';

const rules = [
  ['location', /android\.permission\.(ACCESS_(?:FINE|COARSE|BACKGROUND)_LOCATION)|\b(?:FusedLocationProvider|requestLocationUpdates)\b/i, 'Localização', 'PSL_APPROX_LOCATION'],
  ['camera', /android\.permission\.CAMERA|\b(?:CameraX|ProcessCameraProvider|CameraController)\b/i, 'Fotos e vídeos', 'PSL_PHOTOS'],
  ['microphone', /android\.permission\.RECORD_AUDIO|\bAudioRecord\b/i, 'Áudio', 'PSL_AUDIO'],
  ['contacts', /android\.permission\.(?:READ|WRITE)_CONTACTS|\bContactsContract\b/i, 'Contatos', 'PSL_CONTACTS'],
  ['identifiers', /android\.permission\.READ_PHONE_STATE|\b(?:AdvertisingIdClient|ANDROID_ID|FirebaseInstallations)\b/i, 'Identificadores', 'PSL_DEVICE_ID'],
  ['analytics', /\b(?:firebase-analytics|firebaseAnalytics|FirebaseAnalytics|com\.google\.firebase:firebase-analytics|amplitude|mixpanel|segment\.analytics)\b/i, 'Análise de uso', 'PSL_USER_INTERACTION'],
  ['crash', /\b(?:crashlytics|sentry|bugsnag|appcenter\.crashes)\b/i, 'Falhas e diagnóstico', 'PSL_CRASH_LOGS'],
  ['ads', /\b(?:play-services-ads|google-mobile-ads|MobileAds|admob|facebook\.ads)\b/i, 'Publicidade', 'PSL_DEVICE_ID'],
  ['account', /\b(?:FirebaseAuth|signInWithEmailAndPassword|createUserWithEmailAndPassword|Auth0|SupabaseAuth)\b/i, 'Conta e autenticação', 'PSL_EMAIL'],
  ['network', /\b(?:Retrofit|OkHttpClient|HttpURLConnection|axios\.post|fetch\s*\(|URLSession)\b/i, 'Comunicação com servidor', null],
  ['payments', /\b(?:BillingClient|Purchases\.configure|RevenueCat|com\.android\.billingclient)\b/i, 'Compras', 'PSL_PURCHASE_HISTORY'],
];

export function inspectPlayFile(path, text) {
  const findings = [];
  const lines = text.split(/\r?\n/);
  for (const [id, pattern, label, dataType] of rules) {
    const index = lines.findIndex(line => pattern.test(line));
    if (index >= 0) findings.push({ id, label, dataType, path, line: index + 1 });
  }
  const sdk = /(?:targetSdk(?:Version)?|targetSdkVersion|target-sdk|target_sdk)\s*(?:=\s*)?["']?(\d{2})\b/i.exec(text);
  if (sdk) findings.push({ id: 'target-sdk', label: 'API alvo Android', value: Number(sdk[1]), path, line: text.slice(0, sdk.index).split('\n').length });
  return findings;
}

function isPlaySource(item) {
  return item.type === 'blob' && typeof item.path === 'string' &&
    !/(^|\/)(?:\.git|node_modules|build|dist|vendor|\.gradle|secrets?|credentials?)(\/|$)/i.test(item.path) &&
    !/(?:\.env|\.pem|\.key|\.jks|\.keystore|google-services\.json|local\.properties|\.lock)$/i.test(item.path) &&
    /(?:AndroidManifest\.xml|(?:build|settings)\.gradle(?:\.kts)?|libs\.versions\.toml|package\.json|pubspec\.yaml|\.(?:kt|java|dart|tsx?|jsx?|swift))$/i.test(item.path);
}

export function selectPlayFiles(tree, limit = 24) {
  return tree.filter(item => isPlaySource(item) && item.size > 0 && item.size <= 64000)
    .sort((a, b) => {
      const rank = p => /AndroidManifest\.xml$/i.test(p) ? 0 : /libs\.versions\.toml$/i.test(p) ? 1 : /(?:build\.gradle(?:\.kts)?|package\.json|pubspec\.yaml)$/i.test(p) ? 2 : 3;
      return rank(a.path) - rank(b.path) || a.path.localeCompare(b.path);
    }).slice(0, limit);
}

export function validPlayInput({ repository, token = '' }) {
  return !(typeof repository !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_.-]{1,100}$/.test(repository) ||
      repository.endsWith('/.') || repository.endsWith('/..') || typeof token !== 'string' || token.length > 256 ||
      (token && !/^(?:github_pat_|gh[pousr]_)[A-Za-z0-9_]+$/.test(token)));
}

export async function scanPlayRepository({ repository, token = '', continuation = null }, fetcher = fetch) {
  if (!validPlayInput({ repository, token })) throw new Error('invalid_input');
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'KitVolupAI-PlayAudit', 'X-GitHub-Api-Version': '2022-11-28',
    ...(token ? { Authorization: 'Bearer ' + token } : {}) };
  async function get(path, max) {
    const res = await fetcher('https://api.github.com/repos/' + repository + path, { headers, redirect: 'error', signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(res.status === 403 || res.status === 429 ? 'github_rate_limited' : 'github_access_denied');
    return JSON.parse(await readBoundedText(res, max));
  }
  const repo = await get('', 64000);
  if (typeof repo.default_branch !== 'string') throw new Error('invalid_repository');
  const commit = continuation
    ? { sha: continuation.commit, commit: { tree: { sha: continuation.tree } } }
    : await get('/commits/' + encodeURIComponent(repo.default_branch), 128000);
  if (!/^[a-f0-9]{40}$/.test(commit.sha || '') || !/^[a-f0-9]{40}$/.test(commit.commit?.tree?.sha || '')) throw new Error('invalid_repository');
  const tree = await get('/git/trees/' + commit.commit.tree.sha + '?recursive=1', 2500000);
  if (!Array.isArray(tree.tree)) throw new Error('invalid_repository');
  const eligible = selectPlayFiles(tree.tree, 2001);
  const skippedLarge = tree.tree.filter(item => isPlaySource(item) && item.size > 64000).length;
  const offset = continuation?.offset || 0;
  if (!Number.isInteger(offset) || offset < 0 || offset > Math.min(eligible.length, 2000)) throw new Error('invalid_input');
  const files = eligible.slice(offset, Math.min(offset + 24, 2000));
  const findings = []; let scanned = 0, failed = 0, manifestsScanned = 0;
  // Sequential reads keep the Worker below its external connection and subrequest limits.
  for (const file of files) {
    if (!/^[a-f0-9]{40}$/.test(file.sha || '')) { failed++; continue; }
    try {
      let text;
      if (repo.private === false) {
        const path = file.path.split('/').map(encodeURIComponent).join('/');
        const raw = await fetcher('https://raw.githubusercontent.com/' + repository + '/' + commit.sha + '/' + path,
          { redirect: 'error', signal: AbortSignal.timeout(10000), headers: { 'User-Agent': 'KitVolupAI-PlayAudit' } });
        if (!raw.ok) throw new Error();
        text = await readBoundedText(raw, 64000);
      } else {
        const blob = await get('/git/blobs/' + file.sha, 100000);
        if (blob.encoding !== 'base64' || typeof blob.content !== 'string') throw new Error();
        const bytes = Uint8Array.from(atob(blob.content.replace(/\s/g, '')), c => c.charCodeAt(0));
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      }
      findings.push(...inspectPlayFile(file.path, text)); scanned++;
      if (/AndroidManifest\.xml$/i.test(file.path)) manifestsScanned++;
    } catch { failed++; }
  }
  if (files.length && scanned === 0) throw new Error('github_read_failed');
  const nextOffset = offset + files.length;
  const next = nextOffset < Math.min(eligible.length, 2000)
    ? { commit: commit.sha, tree: commit.commit.tree.sha, offset: nextOffset } : null;
  return { repository, commit: commit.sha, scanned, failed, manifestsScanned, selected: files.length,
    total: Math.min(eligible.length, 2000), offset, next, skippedLarge, treeTruncated: Boolean(tree.truncated),
    coverageLimited: Boolean(tree.truncated || eligible.length > 2000 || skippedLarge), findings };
}
