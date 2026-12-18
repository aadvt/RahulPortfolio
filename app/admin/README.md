# Media library

Open `/admin` and select a slot. Use public, embeddable Vimeo links such as
`https://vimeo.com/123456789`. Check the preview before publishing. Covers
and photos need direct HTTPS links with cross-origin image access for WebGL.
Photos marked Camera also appear in the room. Covers are separate from photos.

Paste a public Spotify playlist link in the Spotify playlist field to add
the music button to the room. Leave the field blank to hide the player.
Visitors start playback themselves; entering the film section closes it.

The library displays public content. Publishing requires the server-side
`CMS_PASSWORD`. Use a long, unique random password and share it privately.
Publishing saves all pending changes. Reload the public pages to see updates.

## Deployment

On Vercel set `CMS_PASSWORD`, `UPSTASH_REDIS_REST_URL` and
`UPSTASH_REDIS_REST_TOKEN` (read/write) in the environment and redeploy.
Use a separate database for previews. Do not use NEXT_PUBLIC_ for any secrets.
The first publish saves the library in Redis. If storage is unavailable,
visitors see the built-in media and publishing is disabled.

For local development set `CMS_PASSWORD` in `.env.local` and restart Next.
Without Redis, non-Vercel servers use `.cms/media.json` on disk. This requires
a persistent writable filesystem. Local edits do not sync to production.
