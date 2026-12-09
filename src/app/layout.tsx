import type { Metadata } from "next";
import { Red_Hat_Display, Red_Hat_Text } from "next/font/google";
import "./globals.css";

const redHatDisplay = Red_Hat_Display({
  variable: "--font-red-hat-display",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const redHatText = Red_Hat_Text({
  variable: "--font-red-hat-text",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  title: {
    template: "%s - InvoiceFlow",
    default: "InvoiceFlow",
  },
  description: "Multi-tenant B2B invoicing for modern teams.",
  openGraph: {
    title: "InvoiceFlow",
    description: "Multi-tenant B2B invoicing for modern teams.",
    siteName: "InvoiceFlow",
    type: "website",
  },
  icons: {
    icon: "/favicon.svg",
    apple: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${redHatText.variable} ${redHatDisplay.variable} antialiased min-h-screen relative overflow-x-hidden bg-[#F5F5F7] selection:bg-[#22C55E]/30 selection:text-[#111111]`}
        style={{ colorScheme: "light" }}
      >
        {children}
      </body>
    </html>
  );
}
