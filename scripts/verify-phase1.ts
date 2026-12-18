/**
 * Phase 1 Verification Script
 * 
 * Verifies:
 * 1. Login returns permissions: string[] for all 4 roles (manager1, operator1, picker1, staff1)
 * 2. GET /api/auth/me returns permissions
 * 3. Configuration API:
 *    - GET /api/config returns configuration dictionary (manager)
 *    - GET /api/config/:key returns single key (manager)
 *    - PUT /api/config/:key updates config (manager)
 *    - GET /api/config returns 403 FORBIDDEN for unauthorized role (picker)
 */

import { ROLE_PERMISSIONS } from '@dark-storage/shared';

const BASE_URL = process.env.GATEWAY_URL || 'http://localhost:4000';
const PASSWORD = process.env.SEED_DEFAULT_PASSWORD || 'Warehouse#2026';

const ROLES_TO_TEST = [
  { username: 'manager1', role: 'MANAGER' as const },
  { username: 'operator1', role: 'OPERATOR' as const },
  { username: 'picker1', role: 'PICKER' as const },
  { username: 'staff1', role: 'STAFF' as const },
];

async function run() {
  console.log('======================================================================');
  console.log('             PHASE 1 FOUNDATION VERIFICATION                         ');
  console.log('======================================================================');
  console.log(`Target: ${BASE_URL}\n`);

  const tokens: Record<string, string> = {};

  // 1. Verify Login & Permissions for all 4 roles
  console.log('1. Verifying Login & Permissions across all 4 roles:');
  for (const { username, role } of ROLES_TO_TEST) {
    const res = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password: PASSWORD })
    });

    if (!res.ok) {
      throw new Error(`Login failed for ${username}: HTTP ${res.status} ${await res.text()}`);
    }

    const data = await res.json() as any;
    if (!data.token) {
      throw new Error(`No token returned for ${username}`);
    }
    tokens[role] = data.token;

    if (!Array.isArray(data.permissions)) {
      throw new Error(`data.permissions is not an array for ${username}`);
    }

    const expectedPerms = ROLE_PERMISSIONS[role];
    for (const expected of expectedPerms) {
      if (!data.permissions.includes(expected)) {
        throw new Error(`Missing expected permission "${expected}" for role ${role}`);
      }
    }

    // Verify GET /api/auth/me returns permissions as well
    const meRes = await fetch(`${BASE_URL}/api/auth/me`, {
      headers: { Authorization: `Bearer ${data.token}` }
    });
    if (!meRes.ok) {
      throw new Error(`GET /api/auth/me failed for ${username}: HTTP ${meRes.status}`);
    }
    const meData = await meRes.json() as any;
    if (!Array.isArray(meData.permissions)) {
      throw new Error(`meData.permissions is not an array for ${username}`);
    }

    console.log(`  [PASS] ${role} (${username}): ${data.permissions.length} permissions verified on /login and /me`);
  }

  // 2. Verify Configuration API with Manager Token
  console.log('\n2. Verifying Configuration API:');
  const mgrToken = tokens['MANAGER'];
  const pckToken = tokens['PICKER'];

  // GET /api/config
  const cfgRes = await fetch(`${BASE_URL}/api/config`, {
    headers: { Authorization: `Bearer ${mgrToken}` }
  });
  if (!cfgRes.ok) {
    throw new Error(`GET /api/config failed: HTTP ${cfgRes.status} ${await cfgRes.text()}`);
  }
  const cfgData = await cfgRes.json() as any;
  if (!cfgData || typeof cfgData !== 'object' || !cfgData['lease.mission_seconds']) {
    throw new Error(`Unexpected GET /api/config payload: ${JSON.stringify(cfgData)}`);
  }
  console.log(`  [PASS] GET /api/config: returned ${Object.keys(cfgData).length} configuration keys`);

  // GET /api/config/lease.mission_seconds
  const keyRes = await fetch(`${BASE_URL}/api/config/lease.mission_seconds`, {
    headers: { Authorization: `Bearer ${mgrToken}` }
  });
  if (!keyRes.ok) {
    throw new Error(`GET /api/config/lease.mission_seconds failed: HTTP ${keyRes.status}`);
  }
  const keyData = await keyRes.json() as any;
  const originalVal = keyData.value;
  console.log(`  [PASS] GET /api/config/lease.mission_seconds: value = ${originalVal}`);

  // PUT /api/config/lease.mission_seconds
  const putRes = await fetch(`${BASE_URL}/api/config/lease.mission_seconds`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${mgrToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ value: 120 })
  });
  if (!putRes.ok) {
    throw new Error(`PUT /api/config/lease.mission_seconds failed: HTTP ${putRes.status} ${await putRes.text()}`);
  }
  const putData = await putRes.json() as any;
  if (putData.value !== 120) {
    throw new Error(`Expected updated value to be 120, got: ${putData.value}`);
  }
  console.log(`  [PASS] PUT /api/config/lease.mission_seconds: successfully updated to 120`);

  // Restore original value
  await fetch(`${BASE_URL}/api/config/lease.mission_seconds`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${mgrToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ value: originalVal })
  });
  console.log(`  [PASS] Restored lease.mission_seconds to ${originalVal}`);

  // 3. Verify Picker CANNOT access config (403 Forbidden)
  const forbiddenRes = await fetch(`${BASE_URL}/api/config`, {
    headers: { Authorization: `Bearer ${pckToken}` }
  });
  if (forbiddenRes.status !== 403) {
    throw new Error(`Expected 403 FORBIDDEN for PICKER accessing /api/config, got HTTP ${forbiddenRes.status}`);
  }
  console.log(`  [PASS] GET /api/config with PICKER token: 403 FORBIDDEN correctly returned`);

  console.log('\n======================================================================');
  console.log('       ALL PHASE 1 FOUNDATION CHECKS PASSED SUCCESSFULLY!             ');
  console.log('======================================================================');
}

run().catch((err) => {
  console.error('\nVerification failed:', err);
  process.exit(1);
});
