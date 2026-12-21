import type { Metadata } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import { Toaster } from "@/components/ui/toaster";
import { t } from "@/i18n";
import "./globals.css";

// Dastkhat Bar (variable, SIL OFL 1.1) — self-hosted; license in ./fonts/OFL.txt.
const dastkhat = localFont({
  src: "./fonts/DastkhatBar-Variable.woff2",
  variable: "--font-dastkhat",
  weight: "100 900",
  display: "swap",
});

export const metadata: Metadata = { title: t("app.name") };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fa" dir="rtl" className={dastkhat.variable}>
      <body>
        {children}
        <Toaster />
      </body>
    </html>
  );
}
