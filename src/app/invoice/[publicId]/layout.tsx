// src/app/invoice/[publicId]/layout.tsx
// Minimal layout for the public (no-login) invoice page.

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Invoice | InvoiceFlow",
};

export default function InvoicePublicLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head />
      <body className="bg-background min-h-screen">
        <main className="max-w-2xl mx-auto py-10 px-4 sm:px-6">{children}</main>
      </body>
    </html>
  );
}
