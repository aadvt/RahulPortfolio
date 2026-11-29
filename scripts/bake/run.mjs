/**
 * Lightmap bake for /room.
 *
 *   npm run bake                 export the room, bake in Blender, write public/studio/lightmap
 *   npm run bake -- --preview    small, fast bake for checking the setup
 *
 * Needs the dev server running (npm run dev) and Blender 4.2+ — on PATH, or
 * pointed to by BLENDER (e.g. BLENDER="D:/blender/blender.exe").
 *
 * 1. Opens /room?realtime&bake headlessly and asks the page for its meshes and
 *    lights (src/components/studio/bake/exportScene.ts).
 * 2. Runs scripts/bake/bake_lightmaps.py in Blender: builds the room, unwraps a
 *    shared lightmap atlas, bakes one map per light group with Cycles.
 * 3. Converts the maps to WebP next to the manifest and UV buffer.
 *
 * Re-run whenever anything in the room moves or changes shape; the room logs a
 * "lightmaps are stale" warning and falls back to real-time lights until you do.
 */

import { chromium } from 'playwright-core';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const preview = args.includes('--preview');
const url = flag('url', 'http://localhost:3000');
const size = Number(flag('size', preview ? 1024 : 2048));
const samples = Number(flag('samples', preview ? 32 : 256));
const work = path.join(root, '.bake');
const out = path.join(root, 'public/studio/lightmap');

async function launch() {
  // Prefer the installed Chrome; fall back to a Playwright-managed Chromium.
  try {
    return await chromium.launch({ channel: 'chrome', args: ['--ignore-gpu-blocklist'] });
  } catch {
    const cache = path.join(process.env.LOCALAPPDATA ?? path.join(process.env.HOME ?? '', '.cache'), 'ms-playwright');
    const dir = existsSync(cache) && readdirSync(cache).find((d) => /^chromium-\d+$/.test(d));
    if (!dir) throw new Error('No Chrome or Playwright Chromium found');
    const exe = ['chrome-win64/chrome.exe', 'chrome-linux/chrome', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium']
      .map((p) => path.join(cache, dir, p))
      .find(existsSync);
    return chromium.launch({ executablePath: exe, args: ['--ignore-gpu-blocklist'] });
  }
}

async function exportRoom() {
  console.log(`[bake] exporting ${url}/room`);
  const browser = await launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', (e) => console.error('[page]', e.message));
  await page.goto(`${url}/room?realtime&bake`);
  // The room is mounted once the scene is ready; the intro flight doesn't matter.
  await page.waitForFunction(() => window.__studioUI?.getState().sceneReady && window.__studioBake, null, {
    timeout: 300_000,
  });
  const { json, bin } = await page.evaluate(() => window.__studioBake());
  await browser.close();
  mkdirSync(work, { recursive: true });
  writeFileSync(path.join(work, 'scene.json'), JSON.stringify(json));
  writeFileSync(path.join(work, 'scene.bin'), Buffer.from(bin, 'base64'));
  const count = (kind) => json.meshes.filter((m) => m.kind === kind).length;
  console.log(
    `[bake] ${count('lit')} lit, ${count('decal')} decal, ${count('occluder')} occluder meshes; ${json.lights.length} lights`
  );
}

function bake() {
  const blender = process.env.BLENDER || 'blender';
  console.log(`[bake] baking ${size}px @ ${samples} spp with ${blender}`);
  const r = spawnSync(
    blender,
    [
      '-b',
      '--factory-startup',
      '-P',
      path.join(root, 'scripts/bake/bake_lightmaps.py'),
      '--',
      '--in',
      work,
      '--out',
      work,
      '--size',
      String(size),
      '--samples',
      String(samples),
    ],
    { stdio: 'inherit' }
  );
  if (r.status !== 0) throw new Error(`Blender exited with ${r.status ?? r.error}`);
}

async function publish() {
  mkdirSync(out, { recursive: true });
  for (const role of ['room', 'neon', 'window']) {
    await sharp(path.join(work, `${role}.png`)).webp({ quality: 88, effort: 6 }).toFile(path.join(out, `${role}.webp`));
  }
  for (const f of ['manifest.json', 'uv.bin']) {
    copyFileSync(path.join(work, f), path.join(out, f));
  }
  console.log(`[bake] wrote ${path.relative(root, out)}`);
}

if (!args.includes('--skip-export')) await exportRoom();
if (args.includes('--export-only')) process.exit(0);
if (!args.includes('--skip-bake')) bake();
await publish();
if (args.includes('--clean')) rmSync(work, { recursive: true, force: true });
