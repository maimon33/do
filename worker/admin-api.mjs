// Admin API on do.maimons.dev/admin/api/* (Cloudflare Access protects /admin; every request must also carry
// a valid Access JWT for that app). Reads/writes the sources registry in S3 through an assumed IAM role; every save
// also writes an immutable snapshot under admin/config/history/ (never overwritten, so lifecycle rules keep it).
//   GET /admin/api/sources   PUT /admin/api/sources   GET /admin/api/history   GET /admin/api/history/<name>.json
//   POST /admin/api/fetch { only?: [ids] }  → starts Lambda FETCH_FUNCTION asynchronously
const enc = new TextEncoder();
const dec = new TextDecoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const hmac = async (key, msg) => crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', typeof key === 'string' ? enc.encode(key) : key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), enc.encode(msg));
const b64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

async function accessEmail(req, env) {
  const jwt = req.headers.get('cf-access-jwt-assertion');
  if (!jwt) return null;
  const [h, p, s] = jwt.split('.');
  const { kid } = JSON.parse(dec.decode(b64url(h)));
  const { keys } = await (await fetch(`https://${env.TEAM_DOMAIN}/cdn-cgi/access/certs`)).json();
  const jwk = keys.find((k) => k.kid === kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  if (!(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(s), enc.encode(`${h}.${p}`)))) return null;
  const c = JSON.parse(dec.decode(b64url(p)));
  const aud = [].concat(c.aud);
  return aud.includes(env.ACCESS_AUD) && c.iss === `https://${env.TEAM_DOMAIN}` && c.exp > Date.now() / 1000 ? c.email : null;
}

// AWS SigV4; `host` is signed but left to fetch to send.
async function aws(url, { method = 'GET', body = '', headers = {}, service, creds, env }) {
  const u = new URL(url);
  const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
  const day = amzDate.slice(0, 8);
  const payloadHash = await sha256(body);
  const sent = { 'x-amz-date': amzDate, 'x-amz-content-sha256': payloadHash, ...(creds.token ? { 'x-amz-security-token': creds.token } : {}), ...(method === 'PUT' ? { 'content-type': 'application/json', 'cache-control': 'no-store' } : {}), ...headers };
  const signed = { host: u.host, ...sent };
  const names = Object.keys(signed).sort();
  const query = [...u.searchParams].map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).sort().join('&');
  const canonical = [method, u.pathname, query, names.map((n) => `${n}:${signed[n]}\n`).join(''), names.join(';'), payloadHash].join('\n');
  const scope = `${day}/${env.REGION}/${service}/aws4_request`;
  let key = await hmac(`AWS4${creds.secret}`, day);
  for (const part of [env.REGION, service, 'aws4_request']) key = await hmac(key, part);
  const sig = hex(await hmac(key, ['AWS4-HMAC-SHA256', amzDate, scope, await sha256(canonical)].join('\n')));
  return fetch(url, { method, body: method === 'GET' ? undefined : body, headers: { ...sent, authorization: `AWS4-HMAC-SHA256 Credential=${creds.id}/${scope}, SignedHeaders=${names.join(';')}, Signature=${sig}` } });
}

async function assumeRole(env) {
  const q = new URLSearchParams({ Action: 'AssumeRole', Version: '2011-06-15', RoleArn: env.ROLE_ARN, RoleSessionName: 'do-admin-api', DurationSeconds: '900' });
  const res = await aws(`https://sts.${env.REGION}.amazonaws.com/?${q}`, { service: 'sts', env, creds: { id: env.AWS_ACCESS_KEY_ID, secret: env.AWS_SECRET_ACCESS_KEY } });
  const xml = await res.text();
  if (!res.ok) throw new Error(`STS ${res.status}`);
  const tag = (t) => xml.match(new RegExp(`<${t}>([^<]+)</${t}>`))[1];
  return { id: tag('AccessKeyId'), secret: tag('SecretAccessKey'), token: tag('SessionToken') };
}

const s3 = (env, creds, method, path, body = '') => aws(`https://s3.${env.REGION}.amazonaws.com/${env.BUCKET}/${path}`, { method, body, service: 's3', env, creds });
const asJson = (res) => new Response(res.body, { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export default {
  async fetch(req, env) {
    if (!(await accessEmail(req, env).catch(() => null))) return json({ error: 'forbidden' }, 403);
    const route = `${req.method} ${new URL(req.url).pathname}`;
    const creds = await assumeRole(env);
    const history = `${env.SOURCES_KEY.replace(/[^/]+$/, '')}history/`;

    if (route === 'GET /admin/api/sources') {
      const res = await s3(env, creds, 'GET', env.SOURCES_KEY);
      return res.ok ? asJson(res) : json({ error: `S3 ${res.status}` }, 502);
    }
    if (route === 'PUT /admin/api/sources') {
      const text = await req.text();
      let registry;
      try { registry = JSON.parse(text); } catch { return json({ error: 'invalid JSON' }, 400); }
      if (!Array.isArray(registry?.sources)) return json({ error: 'missing sources array' }, 400);
      const name = `${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
      const snap = await s3(env, creds, 'PUT', `${history}${name}`, text);
      if (!snap.ok) return json({ error: `S3 ${snap.status}` }, 502);
      const res = await s3(env, creds, 'PUT', env.SOURCES_KEY, text);
      return res.ok ? json({ saved: name }) : json({ error: `S3 ${res.status}` }, 502);
    }
    if (route === 'GET /admin/api/history') {
      const q = new URLSearchParams({ 'list-type': '2', prefix: history });
      const res = await aws(`https://s3.${env.REGION}.amazonaws.com/${env.BUCKET}?${q}`, { service: 's3', env, creds });
      if (!res.ok) return json({ error: `S3 ${res.status}` }, 502);
      const xml = await res.text();
      const items = [...xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)].map(([, c]) => ({
        name: c.match(/<Key>([^<]+)<\/Key>/)[1].slice(history.length),
        at: c.match(/<LastModified>([^<]+)<\/LastModified>/)[1],
        size: Number(c.match(/<Size>(\d+)<\/Size>/)[1]),
      }));
      return json(items.reverse());
    }
    const snapshot = route.match(/^GET \/admin\/api\/history\/([\w-]+\.json)$/);
    if (snapshot) {
      const res = await s3(env, creds, 'GET', `${history}${snapshot[1]}`);
      return res.ok ? asJson(res) : json({ error: `S3 ${res.status}` }, res.status === 404 || res.status === 403 ? 404 : 502);
    }
    if (route === 'POST /admin/api/fetch') {
      const { only } = await req.json().catch(() => ({}));
      const payload = JSON.stringify({ only: Array.isArray(only) ? only.map(String) : [], force: true, trigger: 'admin' });
      const res = await aws(`https://lambda.${env.REGION}.amazonaws.com/2015-03-31/functions/${env.FETCH_FUNCTION}/invocations`, { method: 'POST', body: payload, headers: { 'x-amz-invocation-type': 'Event' }, service: 'lambda', env, creds });
      return res.status === 202 ? json({ started: true }) : json({ error: `Lambda ${res.status}` }, 502);
    }
    return json({ error: 'not found' }, 404);
  },
};
