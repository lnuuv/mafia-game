#!/usr/bin/env node
// Generates MAFIA_SERVER_KEY and the SQL that registers its SHA-256 hash.
// Usage: node scripts/generate-server-key.mjs
// Put the key in your environment (never commit it) and run the SQL once in
// the Supabase SQL editor. Running the SQL again with a new key rotates it.
import { createHash, randomBytes } from 'node:crypto';

const key = randomBytes(32).toString('base64url');
const hash = createHash('sha256').update(key).digest('hex');

console.log('\nMAFIA_SERVER_KEY=' + key + '\n');
console.log('-- Run in the Supabase SQL editor:');
console.log(
  `insert into private.server_keys (id, key_hash) values (1, '${hash}')\n` +
    `on conflict (id) do update set key_hash = excluded.key_hash, created_at = now();\n`,
);
