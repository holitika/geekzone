import "./globals.css";

export const metadata = {
  title: "GeekZone Filamentos",
  description: "Control de filamento, impresiones y ventas",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Filamentos", statusBarStyle: "default" },
  icons: { icon: "/icon.svg", apple: "/icon.svg" },
};

export const viewport = { themeColor: "#0f172a", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }) {
  return (
    <html lang="es">
      <body>{children}</body>
    </html>
  );
}
