import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import ReduxProvider from "@/src/providers/ReduxProvider";
import { ToastProvider } from "@/src/components/ui/Toast";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Absensi Bandar Djakarta Group",
  description: "Aplikasi absensi karyawan Bandar Djakarta Group",
  other: { google: "notranslate" },
};

/**
 * `viewportFit: "cover"` is what makes `env(safe-area-inset-*)` report real
 * values — without it the CSS safe-area padding resolves to 0 and the header
 * slides under the notch. `maximumScale: 1` stops iOS zooming the page when a
 * form field is focused, which otherwise leaves the layout scrolled sideways.
 */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
  themeColor: "#0c1628",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // lang="id" + translate="no": antarmukanya berbahasa Indonesia, dan terjemahan
    // otomatis Chrome menukar simpul teks di DOM sehingga React kehilangan acuannya —
    // gejalanya "insertBefore ... is not a child of this node" dan aplikasi mati total.
    // Lihat catatan yang sama di admin-web/index.html.
    <html lang="id" translate="no">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        <ReduxProvider>
          <ToastProvider>{children}</ToastProvider>
        </ReduxProvider>
      </body>
    </html>
  );
}
