import { REELS } from './media';
const ARCHIVE = [
  '/images/Images_1/IMG_0227.JPG',
  '/images/Images_1/IMG_3035.jpg',
  '/images/Images_1/IMG_6195.PNG',
  '/images/Images_1/IMG_7011 (1).PNG',
  '/images/Images_1/IMG_7012.PNG',
  '/images/Images_1/IMG_7013.PNG',
  '/images/Images_1/WhatsApp Image 2026-06-18 at 12.49.02 AM.jpeg',
  '/images/Images_1/WhatsApp Image 2026-06-18 at 12.49.04 AM (1).jpeg',
  '/images/Images_1/WhatsApp Image 2026-06-18 at 12.49.04 AM (2).jpeg',
  '/images/Images_1/WhatsApp Image 2026-06-18 at 12.49.04 AM.jpeg',
  '/images/Images_1/WhatsApp Image 2026-06-18 at 12.49.05 AM.jpeg',
  '/images/IMG_5775.PNG',
  '/images/IMG_6471.jpg',
];

export const original = {
  videos: REELS.map(r => ({ url: 'https://vimeo.com/' + r.id, cover: r.poster, rotate: !!r.rotate })),
  photos: ARCHIVE,
  playlist: '',
};
export type Catalog = typeof original;
export const printSlots = [5, 4, 3, 2, 1];

export function playlistId(value: string) {
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.hostname !== 'open.spotify.com' || u.username || u.password || u.port) return;
    return /^\/(?:embed\/)?playlist\/([a-zA-Z0-9]{22})\/?$/.exec(u.pathname)?.[1];
  } catch { return; }
}

export function videoId(value: string) {
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.username || u.password || u.port || u.searchParams.has('h')) return;
    const path = u.hostname === 'player.vimeo.com' ? /^\/video\/(\d+)\/?$/ :
      ['vimeo.com', 'www.vimeo.com'].includes(u.hostname) ? /^\/(\d+)\/?$/ : null;
    return path?.exec(u.pathname)?.[1];
  } catch { return; }
}

export function imageUrl(value: string) {
  if (original.photos.includes(value)) return true;
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.username && !u.password && value.length <= 2048;
  } catch { return false; }
}

export function parseCatalog(input: Catalog): Catalog {
  if (!Array.isArray(input?.videos) || input.videos.length !== original.videos.length ||
      !Array.isArray(input.photos) || input.photos.length !== original.photos.length) throw Error();
  const videos = input.videos.map(({url, cover, rotate}) => {
    const id = videoId(url);
    if (typeof url !== 'string' || !id || typeof cover !== 'string' || !imageUrl(cover) || typeof rotate !== 'boolean') throw Error();
    return {url: 'https://vimeo.com/' + id, cover, rotate};
  });
  if (new Set(videos.map(v => v.url)).size !== videos.length ||
      input.photos.some(p => typeof p !== 'string' || !imageUrl(p))) throw Error();
  const playlist = input.playlist ?? '';
  const spotify = playlistId(playlist);
  if (playlist && !spotify) throw Error();
  return { videos, photos: input.photos, playlist: spotify ? 'https://open.spotify.com/playlist/' + spotify : '' };
}

export function resolveMedia(data: Catalog) {
  const reels = data.videos.map((v, i) => {
    const id = videoId(v.url)!;
    const label = i ? 'Film ' + (i + 1) : 'Showreel';
    return { id, poster: v.cover, rotate: v.rotate ? 270 as const : undefined,
      name: label, client: label, thumbnail: i && v.cover === REELS[i].poster ? '/studio/reel/' + REELS[i].id + '.webp' : v.cover };
  });
  const prints = printSlots.map((slot, i) => {
    const poster = data.photos[slot];
    const label = 'Photo ' + (i + 1);
    return { ...reels[i+1], name: label, client: label, poster,
      thumbnail: poster === original.photos[slot] ? '/studio/reel/' + REELS[i+1].id + '.webp' : poster };
  });
  return { reels, prints, photos: data.photos, playlist: data.playlist };
}
