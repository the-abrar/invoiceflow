// src/lib/slug.ts
// Pure slug utilities. Unit-tested in src/tests/slug.test.ts.

export const RESERVED_SLUGS = new Set([
  "new",
  "api",
  "login",
  "register",
  "logout",
  "dashboard",
  "invoice",
  "invoices",
  "clients",
  "team",
  "billing",
  "settings",
  "admin",
  "app",
  "www",
  "auth",
  "static",
  "_next",
  "public",
  "help",
  "support",
]);

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function slugify(name: string): string {
  const slug = name
    .toLowerCase()
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // strip diacritics
    .replace(/[^a-z0-9]+/g, "-") // replace non-alphanumerics with dash
    .replace(/-+/g, "-") // collapse multiple dashes
    .replace(/^-|-$/g, "") // trim leading/trailing dashes
    .slice(0, 40); // max 40 chars

  if (!slug || !SLUG_REGEX.test(slug)) {
    return "org";
  }

  return slug;
}

export function isReserved(slug: string): boolean {
  return RESERVED_SLUGS.has(slug);
}

export function isValidSlugFormat(slug: string): boolean {
  return SLUG_REGEX.test(slug);
}

function randomSuffix(): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let result = "";
  for (let i = 0; i < 4; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

export async function generateUniqueSlug(
  name: string,
  slugExists: (slug: string) => Promise<boolean>
): Promise<string> {
  let slug = slugify(name);
  let attempts = 0;

  while (attempts < 5) {
    const taken = await slugExists(slug);
    const reserved = isReserved(slug);

    if (!taken && !reserved) {
      return slug;
    }

    slug = `${slugify(name)}-${randomSuffix()}`;
    attempts++;
  }

  throw new Error("Unable to generate a unique slug after 5 attempts");
}
