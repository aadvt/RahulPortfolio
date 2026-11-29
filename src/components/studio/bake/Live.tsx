'use client';

import type { ReactNode } from 'react';
import { useBaked } from './lightmaps';

/**
 * Wraps a real-time light that the lightmap bake already accounts for. Once
 * the bake is in use the light is never created — not just dimmed — because
 * every light in the scene is a loop iteration in every lit shader.
 */
export function Live({ children }: { children: ReactNode }) {
  const baked = useBaked();
  return baked ? null : <>{children}</>;
}
