'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { original, resolveMedia, type Catalog } from './catalog';

const Media = createContext(resolveMedia(original));
export const useMedia = () => useContext(Media);

export default function MediaProvider({ data, children }: { data: Catalog; children: ReactNode }) {
  const value = useMemo(() => resolveMedia(data), [data]);
  return <Media.Provider value={value}>{children}</Media.Provider>;
}
