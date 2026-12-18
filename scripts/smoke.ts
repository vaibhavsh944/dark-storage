/**
 * Dark Store WMS - Baseline Smoke Test
 * 
 * Verifies that the Gateway and all backing engines are running,
 * responsive, and that core read workflows (auth, dashboard, orders,
 * inventory summary, layout) function end-to-end.
 */

const GATEWAY_URL = process.env.GATEWAY_URL || 'http://localhost:4000';
const USERNAME = process.env.SMOKE_USERNAME || 'manager1';
const PASSWORD = process.env.SMOKE_PASSWORD || process.env.SEED_DEFAULT_PASSWORD || 'Warehouse#2026';

interface TestResult {
  name: string;
  passed: boolean;
  durationMs: number;
  details?: unknown;
  error?: string;
}

const results: TestResult[] = [];

async function step<T>(name: string, fn: () => Promise<T>): Promise<T | null> {
  const start = performance.now();
  try {
    const res = await fn();
    const durationMs = Math.round(performance.now() - start);
    results.push({ name, passed: true, durationMs, details: res });
    console.log(`  [PASS] ${name} (${durationMs}ms)`);
    return res;
  } catch (err: any) {
    const durationMs = Math.round(performance.now() - start);
    results.push({ name, passed: false, durationMs, error: err.message || String(err) });
    console.error(`  [FAIL] ${name} (${durationMs}ms): ${err.message || String(err)}`);
    return null;
  }
}

async function runSmokeTests() {
  console.log('======================================================================');
  console.log('             DARK STORE WMS - BASELINE SMOKE TEST                     ');
  console.log('======================================================================');
  console.log(`Target Gateway: ${GATEWAY_URL}`);
  console.log(`Test Account:   ${USERNAME}\n`);

  // 1. Gateway Liveness
  await step('Gateway Liveness (/health)', async () => {
    const res = await fetch(`${GATEWAY_URL}/health`);
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    const data = await res.json() as any;
    if (data.service !== 'gateway' || data.status !== 'ok') {
      throw new Error(`Unexpected body: ${JSON.stringify(data)}`);
    }
    return data;
  });

  // 2. Aggregated Health (Engine 1, Engine 2, Engine 3)
  await step('Aggregated Backend Health (/api/health)', async () => {
    const res = await fetch(`${GATEWAY_URL}/api/health`);
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    const data = await res.json() as any;
    const engines = ['gateway', 'engine1', 'engine2', 'engine3'] as const;
    const downEngines = engines.filter(e => data[e] !== 'ok');
    if (downEngines.length > 0) {
      throw new Error(`One or more engines down: ${downEngines.join(', ')} (${JSON.stringify(data)})`);
    }
    return data;
  });

  // 3. User Login
  let token = '';
  await step(`Login as ${USERNAME} (/api/auth/login)`, async () => {
    const res = await fetch(`${GATEWAY_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: USERNAME, password: PASSWORD })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(`HTTP ${res.status}: ${JSON.stringify(err)}`);
    }
    const data = await res.json() as any;
    if (!data.token || !data.user) {
      throw new Error(`Missing token or user object in login response: ${JSON.stringify(data)}`);
    }
    token = data.token;
    return { username: data.user.username, role: data.user.role };
  });

  if (!token) {
    console.error('\nSmoke test aborted: Authentication failed.');
    process.exit(1);
  }

  const authHeaders = {
    'Authorization': `Bearer ${token}`,
    'Content-Type': 'application/json'
  };

  // 4. Auth Me Check
  await step('Verify Current Session (/api/auth/me)', async () => {
    const res = await fetch(`${GATEWAY_URL}/api/auth/me`, { headers: authHeaders });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    const data = await res.json() as any;
    if (!data.id || !data.role) {
      throw new Error(`Invalid session profile: ${JSON.stringify(data)}`);
    }
    return data;
  });

  // 5. Dashboard Metrics
  await step('Fetch Dashboard Summary (/api/dashboard)', async () => {
    const res = await fetch(`${GATEWAY_URL}/api/dashboard`, { headers: authHeaders });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    const data = await res.json() as any;
    return {
      activeOrders: data.active_orders ?? data.orders?.length ?? 'ok',
      engineStats: data.engine ? 'connected' : 'none'
    };
  });

  // 6. Inventory Summary
  await step('Fetch Inventory Summary (/api/inventory/summary)', async () => {
    const res = await fetch(`${GATEWAY_URL}/api/inventory/summary`, { headers: authHeaders });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    const data = await res.json() as any;
    return {
      totalItems: Array.isArray(data) ? data.length : (data.total_bins ?? 'ok')
    };
  });

  // 7. Orders List
  await step('Fetch Orders List (/api/orders)', async () => {
    const res = await fetch(`${GATEWAY_URL}/api/orders`, { headers: authHeaders });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    const data = await res.json() as any;
    const count = Array.isArray(data) ? data.length : (data.orders?.length ?? 0);
    return { ordersCount: count };
  });

  // 8. Warehouse Layout
  await step('Fetch Warehouse Layout (/api/warehouse/layout)', async () => {
    const res = await fetch(`${GATEWAY_URL}/api/warehouse/layout`, { headers: authHeaders });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    const data = await res.json() as any;
    return {
      shelvesCount: data.shelves?.length ?? 0,
      nodesCount: data.nodes?.length ?? 0
    };
  });

  console.log('\n======================================================================');
  const allPassed = results.every(r => r.passed);
  const passedCount = results.filter(r => r.passed).length;
  console.log(`Results: ${passedCount}/${results.length} checks passed.`);
  if (allPassed) {
    console.log('Status: ALL CHECKS PASSED');
    console.log('======================================================================');
    process.exit(0);
  } else {
    console.log('Status: SOME CHECKS FAILED');
    console.log('======================================================================');
    process.exit(1);
  }
}

runSmokeTests().catch((err) => {
  console.error('Fatal error during smoke test:', err);
  process.exit(1);
});
