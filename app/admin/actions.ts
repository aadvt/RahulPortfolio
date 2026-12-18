'use server';

import { createHash, timingSafeEqual } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { parseCatalog, type Catalog } from '@/components/studio/catalog';
import { readMedia, saveMedia } from './storage';

const digest = (value: string) => createHash('sha256').update(value).digest();

export async function publish(password: string, draft: Catalog, previous: Catalog) {
  const secret = process.env.CMS_PASSWORD;
  if (!secret || typeof password !== 'string' || !timingSafeEqual(digest(password), digest(secret)))
    return { error: 'Incorrect password.' };
  let data: Catalog;
  try { data = parseCatalog(draft); }
  catch { return { error: 'Check the image links and use a different public Vimeo URL for each film.' }; }
  try {
    if (JSON.stringify(previous) !== JSON.stringify(await readMedia()))
      return { error: 'The library has changed. Reload before editing.' };
    await saveMedia(data);
  } catch { return { error: 'Could not save. Check the storage settings and try again.' }; }
  revalidatePath('/', 'layout');
  return { data };
}
