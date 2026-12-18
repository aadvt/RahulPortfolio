import 'server-only';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { original, parseCatalog, type Catalog } from '@/components/studio/catalog';

const url = process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.UPSTASH_REDIS_REST_TOKEN;
const key = 'rahul:portfolio:media:v1';
const file = '.cms/media.json';
const local = !url && !token && !process.env.VERCEL;

async function redis(...command: string[]) {
  if (!url?.startsWith('https://') || !token) throw Error('Missing Redis configuration');
  const res = await fetch(url, {method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(4000),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(command)});
  if (!res.ok) throw Error('Storage unavailable');
  const data = await res.json();
  if (data.error) throw Error('Storage error');
  return data.result;
}

export async function readMedia() {
  const raw = local ? await readFile(file, 'utf8').catch(err => {
    if (err.code !== 'ENOENT') throw err;
    return null;
  }) : await redis('GET', key);
  return raw === null ? original : parseCatalog(JSON.parse(raw));
}

export async function saveMedia(data: Catalog) {
  const raw = JSON.stringify(data);
  if (!local) {
    if (await redis('SET', key, raw) !== 'OK') throw Error('Write failed');
    return;
  }
  await mkdir('.cms', {recursive:true});
  const tmp = file + '.' + randomUUID();
  await writeFile(tmp, raw);
  await rename(tmp, file);
}
