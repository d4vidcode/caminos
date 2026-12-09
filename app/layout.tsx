import type { Metadata, Viewport } from "next";

import { ServiceWorkerRegister } from "@/components/ServiceWorkerRegister";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Caminos — Navegación GPS sin perderte",
    template: "%s · Caminos",
  },
  description:
    "Navegación GPS paso a paso, ultra ligera y de alto contraste. Maniobras gigantes, rotondas con salida exacta y voz en español.",
  applicationName: "Caminos",
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      {
        url: "/icons/apple-touch-icon.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  },
  appleWebApp: {
    capable: true,
    title: "Caminos",
    statusBarStyle: "black-translucent",
  },
  formatDetection: {
    telephone: false,
    address: false,
    email: false,
  },
  category: "navigation",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#09090b",
  colorScheme: "dark",
};

const TILE_DNS_PREFETCH = [
  "https://a.tile.openstreetmap.org",
  "https://b.tile.openstreetmap.org",
  "https://c.tile.openstreetmap.org",
  "https://a.tile.opentopomap.org",
  "https://b.tile.opentopomap.org",
  "https://c.tile.opentopomap.org",
  "https://a.tile-cyclosm.openstreetmap.fr",
  "https://b.tile-cyclosm.openstreetmap.fr",
  "https://c.tile-cyclosm.openstreetmap.fr",
  "https://a.tile.openstreetmap.fr",
  "https://b.tile.openstreetmap.fr",
  "https://c.tile.openstreetmap.fr",
];

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es" className="dark">
      <body className="bg-ink-950 text-white antialiased">
        {/* Abrir conexión con los servidores de teselas antes de pintar el mapa. */}
        <link rel="preconnect" href="https://server.arcgisonline.com" />
        {TILE_DNS_PREFETCH.map((href) => (
          <link key={href} rel="dns-prefetch" href={href} />
        ))}
        {children}
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
