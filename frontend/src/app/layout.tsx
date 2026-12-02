import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "A4",
  description: "A4 műszakkövető alkalmazás.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="hu">
      <body>{children}</body>
    </html>
  );
}
