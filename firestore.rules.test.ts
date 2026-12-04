import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');
const BLUEPRINT_PATH = path.resolve(process.cwd(), 'firebase-blueprint.json');

test('Firestore rules & blueprint: hardened invariants, Eight Pillars & Dirty Dozen structural guards', () => {
  const rulesText = fs.readFileSync(RULES_PATH, 'utf8');
  const blueprint = JSON.parse(fs.readFileSync(BLUEPRINT_PATH, 'utf8')) as {
    entities: Record<string, unknown>;
    firestore: Record<string, { schema: { $ref?: string } }>;
  };

  // Global default deny safety net
  assert.ok(rulesText.includes('match /{document=**} {\n      allow read, write: if false;'), 'Global default-deny safety net wajib ada');
  assert.equal(/\ballow\s+(read|write)\s*:\s*if\s+true\b/.test(rulesText), false, 'Tidak boleh ada open read/write');

  // Verified email enforcement & path ID validation
  assert.ok(rulesText.includes('request.auth.token.email_verified == true'), 'Wajib verifikasi email_verified');
  assert.ok(rulesText.includes('function isValidId(id)'), 'Wajib path variable hardening isValidId');
  assert.ok(!rulesText.includes('allow list: if isSignedIn()'), 'Tidak boleh blanket list');

  // Blueprint entities must all match firestore.rules match blocks
  assert.ok(blueprint.entities.UserProfile);
  assert.ok(blueprint.entities.WorkshopRoot);
  assert.ok(blueprint.entities.WorkshopAccess);
  assert.ok(blueprint.entities.WorkshopSyncChunk);
  assert.ok(rulesText.includes('match /users/{userId}'));
  assert.ok(rulesText.includes('match /workshops/{workshopId}'));
  assert.ok(rulesText.includes('match /access/{accessId}'));
  assert.ok(rulesText.includes('match /syncChunks/{chunkId}'));
});
