import "../styles.css";

export const metadata = {
  title: "Rahul | Digital Designer",
  description:
    "Rahul, digital designer and art director portfolio showcase featuring immersive WebGL effects and dynamic animations.",
};

import MediaProvider from '../src/components/studio/MediaProvider';
import { readMedia } from './admin/storage';
import { original } from '../src/components/studio/catalog';

export const dynamic = 'force-dynamic';

export default async function RootLayout({ children }) {
  const media = await readMedia().catch(() => original);
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          href="https://fonts.googleapis.com/css2?family=Anton&family=Montserrat:wght@900&family=Archivo+Black&family=Syne:wght@800&family=Unbounded:wght@900&family=Space+Grotesk:wght@300..900&family=Permanent+Marker&family=Bodoni+Moda:ital,opsz,wght@0,6..96,400..900;1,6..96,400..900&display=swap"
          rel="stylesheet"
        />
      </head>
      <body><MediaProvider data={media}>{children}</MediaProvider></body>
    </html>
  );
}
