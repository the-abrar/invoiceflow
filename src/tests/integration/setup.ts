// src/tests/integration/setup.ts
// Integration test setup. Runs before every integration test file.
//
// Safety guard: aborts the whole run if TEST_DATABASE_URL is missing or if it
// equals DATABASE_URL/DIRECT_URL (never run integration tests against the main
// database). Then points the app's `db` at TEST_DATABASE_URL so every module
// that imports "@/lib/db" afterwards talks to the isolated Neon `test` branch.

import { config } from "dotenv";

config();

const testDb = process.env.TEST_DATABASE_URL;
const testDirect = process.env.TEST_DIRECT_URL;
const mainDb = process.env.DATABASE_URL;
const mainDirect = process.env.DIRECT_URL;

if (!testDb) {
  throw new Error("integration setup: TEST_DATABASE_URL is missing");
}
if (mainDb && testDb === mainDb) {
  throw new Error("integration setup: TEST_DATABASE_URL must not equal DATABASE_URL");
}
if (mainDirect && testDirect === mainDirect) {
  throw new Error("integration setup: TEST_DIRECT_URL must not equal DIRECT_URL");
}

// Override for this process only; @/lib/db is imported after this file runs.
process.env.DATABASE_URL = testDb;
process.env.DIRECT_URL = testDirect;

// Ensure a valid AUTH_SECRET for the test process (dotenv won't override an
// empty shell variable, and the .env placeholder is shorter than the 32-char
// minimum enforced by src/lib/env.ts).
if (!process.env.AUTH_SECRET || process.env.AUTH_SECRET.length < 32) {
  process.env.AUTH_SECRET = "a".repeat(32);
}
