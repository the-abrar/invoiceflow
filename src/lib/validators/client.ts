// src/lib/validators/client.ts
// Zod validation for clients.

import { z } from "zod";

const phoneRegex = /^[\d\s()+-]*$/; // digits, spaces, +, (, ), -
const vatRegex = /^[A-Z0-9\s]*$/; // uppercase letters, digits, spaces

// Treats empty/missing form values as undefined so optionals become null in the DB.
const emptyToUndefined = (value: unknown): unknown =>
  value === "" || value == null ? undefined : value;

export const clientSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters")
    .max(100, "Name must be at most 100 characters"),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Invalid email address")
    .max(254, "Email must be at most 254 characters"),
  phone: z.preprocess(
    emptyToUndefined,
    z.string().trim().max(30, "Phone must be at most 30 characters").regex(phoneRegex, "Phone can only contain digits, spaces, +, -, ( and )").optional(),
  ),
  vatNumber: z.preprocess(
    emptyToUndefined,
    z.string().trim().toUpperCase().max(30, "VAT number must be at most 30 characters").regex(vatRegex, "VAT number can only contain letters, digits and spaces").optional(),
  ),
  address: z.preprocess(
    emptyToUndefined,
    z.string().trim().max(300, "Address must be at most 300 characters").optional(),
  ),
  notes: z.preprocess(
    emptyToUndefined,
    z.string().trim().max(1000, "Notes must be at most 1000 characters").optional(),
  ),
});

export type ClientInput = z.infer<typeof clientSchema>;
