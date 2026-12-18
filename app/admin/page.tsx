import Editor from './Editor';
import { readMedia } from './storage';
import { original } from '@/components/studio/catalog';

export const metadata = { title: 'Media | Rahul', robots: { index: false, follow: false } };

export default async function Admin() {
  const data = await readMedia().catch(() => null);
  const setup = !data ? 'Media storage unavailable. Check your Redis settings.' :
    !process.env.CMS_PASSWORD ? 'Set CMS_PASSWORD to enable publishing.' : '';
  return <Editor initial={data ?? original} setup={setup} />;
}
