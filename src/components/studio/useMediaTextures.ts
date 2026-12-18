import { useEffect, useState } from 'react';
import { useTexture } from '@react-three/drei';
import { TextureLoader, SRGBColorSpace, type Texture } from 'three';

// Third-party hosts can disappear or change CORS policies after publication.
// Load those textures outside Suspense so a bad image cannot unmount the room.
export function useMediaTextures(sources: string[]) {
  const local = useTexture(sources.map(src => src.startsWith('/') ? src : '/studio/reel/1197831287.webp'));
  const [remote, setRemote] = useState<Record<string, Texture>>({});
  const key = JSON.stringify(sources);
  useEffect(() => {
    let live = true;
    const loader = new TextureLoader();
    const textures: Texture[] = [];
    for (const src of new Set<string>(JSON.parse(key))) {
      if (src.startsWith('/')) continue;
      textures.push(loader.load(src, texture => {
        if (!live) return;
        texture.colorSpace = SRGBColorSpace;
        setRemote(old => ({ ...old, [src]: texture }));
      }));
    }
    return () => {
      live = false;
      textures.forEach(texture => texture.dispose());
    };
  }, [key]);
  return sources.map((src, i) => remote[src] ?? local[i]);
}
