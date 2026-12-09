// Lambda entry (do-fetch): the fetcher as a scheduled / on-demand job. Event: { only?: [ids], force?: bool, trigger?: string }.
// Downloads the registry and the previous state from the bucket to /tmp, runs the fetcher, publishes data/ (public) and
// admin/data/ (behind Access) with deletes, items before the manifest, then purges Cloudflare.
// Secrets come from SSM parameters under SSM_PREFIX (a value of "unset" counts as missing).
// @aws-sdk/* is provided by the Lambda Node.js runtime.
import { S3Client, ListObjectsV2Command, GetObjectCommand, PutObjectCommand, DeleteObjectsCommand } from '@aws-sdk/client-s3';
import { SSMClient, GetParametersByPathCommand } from '@aws-sdk/client-ssm';
import { access, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { run } from './run.mjs';

const { BUCKET, SOURCES_KEY, SSM_PREFIX, SITE_HOST, CLOUDFLARE_ZONE_ID } = process.env;
const s3 = new S3Client({});
const ssm = new SSMClient({});
const TMP = '/tmp/do';
const PUBLISH = [
  { prefix: 'data/', cache: (f) => (f === 'manifest.json' ? 'public, max-age=60' : 'public, max-age=300') },
  { prefix: 'admin/data/', cache: () => 'no-store' },
];

async function secrets() {
  const env = {};
  let NextToken;
  do {
    const r = await ssm.send(new GetParametersByPathCommand({ Path: SSM_PREFIX, WithDecryption: true, NextToken }));
    for (const p of r.Parameters || []) if (p.Value && p.Value !== 'unset') env[p.Name.slice(SSM_PREFIX.length)] = p.Value;
    NextToken = r.NextToken;
  } while (NextToken);
  return env;
}

async function list(prefix) {
  const keys = [];
  let ContinuationToken;
  do {
    const r = await s3.send(new ListObjectsV2Command({ Bucket: BUCKET, Prefix: prefix, ContinuationToken }));
    keys.push(...(r.Contents || []).map((o) => o.Key));
    ContinuationToken = r.NextContinuationToken;
  } while (ContinuationToken);
  return keys;
}

async function download(key, path) {
  const r = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, await r.Body.transformToByteArray());
}

async function publish(dir, { prefix, cache }) {
  const local = (await readdir(dir, { recursive: true, withFileTypes: true }))
    .filter((d) => d.isFile()).map((d) => relative(dir, join(d.parentPath, d.name)))
    .sort((a, b) => (a === 'manifest.json') - (b === 'manifest.json'));
  for (const f of local) {
    await s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: prefix + f, Body: await readFile(join(dir, f)), ContentType: f.endsWith('.json') ? 'application/json' : undefined, CacheControl: cache(f) }));
  }
  const gone = (await list(prefix)).filter((k) => !local.includes(k.slice(prefix.length)));
  for (let i = 0; i < gone.length; i += 1000) {
    await s3.send(new DeleteObjectsCommand({ Bucket: BUCKET, Delete: { Objects: gone.slice(i, i + 1000).map((Key) => ({ Key })) } }));
  }
}

async function purge(token) {
  const call = (body) => fetch(`https://api.cloudflare.com/client/v4/zones/${CLOUDFLARE_ZONE_ID}/purge_cache`, {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  if (!(await call({ prefixes: PUBLISH.map((p) => `${SITE_HOST}/${p.prefix}`) })).ok) await call({ purge_everything: true });
}

export async function handler(event = {}) {
  const env = { ...process.env, ...(await secrets()) };
  const out = join(TMP, 'out');
  await rm(TMP, { recursive: true, force: true });
  for (const { prefix } of PUBLISH) for (const key of await list(prefix)) await download(key, join(out, key));
  await download(SOURCES_KEY, join(TMP, 'sources.json'));

  let res, error;
  try {
    res = await run({ out, registryPath: join(TMP, 'sources.json'), only: event.only?.length ? event.only : null, force: !!event.force, trigger: event.trigger || 'manual', env });
  } catch (e) { error = e; }

  if (await access(join(out, 'data', 'manifest.json')).then(() => true, () => false)) {
    for (const p of PUBLISH) await publish(join(out, p.prefix), p);
    if (env.CLOUDFLARE_API_TOKEN) await purge(env.CLOUDFLARE_API_TOKEN);
  }
  if (error) throw error;
  const t = res.health.run.totals;
  if (t.enabled && t.errors >= t.enabled) throw new Error(`every enabled source failed (${t.errors})`);
  return { totals: t, ai: res.health.run.ai?.usage };
}
