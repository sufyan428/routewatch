#!/usr/bin/env node
/**
 * RouteWatch Automated End-to-End Demo & Verification Script
 *
 * Cross-platform (Windows, macOS, Linux). Requires no router hardware and no AI API key.
 *
 * What it does:
 *   1. Starts the bundled router simulator (SNMP v2c + syslog + fault injection API on :8090)
 *   2. Starts the agent6 orchestrator (API gateway on :8080), which spawns all core agents
 *   3. Waits for agents 1-5 to boot and report healthy
 *   4. Injects real faults (interface_down + auth_failure_burst)
 *   5. Verifies deterministic cross-agent incident correlation via GET /api/incidents
 *   6. Verifies SQLite persistence via GET /api/incidents/history
 *   7. Cleans up all spawned processes and exits 0 on pass / 1 on fail
 *
 * Usage:
 *   npm run demo
 */

const { spawn, execFileSync } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SIM_URL = 'http://127.0.0.1:8090';
const ORCH_URL = 'http://127.0.0.1:8080';
const API_TOKEN = process.env.AGENT_API_TOKEN || 'routewatch-demo-token';

const CORE_AGENTS = [
  'agent1-monitoring',
  'agent2-resilience',
  'agent3-security',
  'agent4-performance',
  'agent5-automation',
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const results = [];
function check(name, passed, detail = '') {
  results.push({ name, passed, detail });
  const tag = passed ? 'PASS' : 'FAIL';
  process.stdout.write(`  [${tag}] ${name.padEnd(50)} ${detail}\n`);
}

async function fetchJson(url, opts = {}) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(6000), ...opts });
    const body = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, body };
  } catch (err) {
    return { ok: false, status: 0, error: err.message, body: null };
  }
}

function killTree(child) {
  if (!child || !child.pid) return;
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      child.kill('SIGTERM');
    }
  } catch {
    // Process already exited
  }
}

async function waitForHealth(url, label, timeoutSec = 30) {
  for (let i = 0; i < timeoutSec; i++) {
    const res = await fetchJson(url);
    if (res.status === 200) return res;
    await sleep(1000);
  }
  throw new Error(`${label} did not respond on ${url} within ${timeoutSec}s`);
}

(async () => {
  process.stdout.write('\n=== RouteWatch Automated End-to-End Demo ===\n\n');

  const sim = spawn(process.execPath, [path.join(ROOT, 'tools/router-sim/src/index.js')], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const orch = spawn(process.execPath, [path.join(ROOT, 'agent6/src/index.js')], {
    cwd: path.join(ROOT, 'agent6'),
    env: { ...process.env, AGENT_API_TOKEN: API_TOKEN },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    process.stdout.write('1. Booting router simulator and orchestrator...\n');
    const simHealth = await waitForHealth(`${SIM_URL}/health`, 'router-sim', 25);
    const orchHealth = await waitForHealth(`${ORCH_URL}/health`, 'agent6-orchestrator', 30);
    check(
      'router-sim /health responds 200',
      simHealth.status === 200,
      simHealth.body?.status || '',
    );
    check(
      'agent6 orchestrator /health responds 200',
      orchHealth.status === 200,
      orchHealth.body?.status || '',
    );

    process.stdout.write('\n2. Waiting for core deterministic agents (agents 1-5)...\n');
    let readyCore = [];
    let allAgents = {};
    for (let i = 0; i < 20; i++) {
      const ov = await fetchJson(`${ORCH_URL}/api/overview`, {
        headers: { Authorization: `Bearer ${API_TOKEN}` },
      });
      allAgents = ov.body?.overview?.agents || {};
      readyCore = CORE_AGENTS.filter(
        (name) =>
          allAgents[name] && allAgents[name].status === 'running' && allAgents[name].healthy,
      );
      if (readyCore.length === CORE_AGENTS.length) break;
      await sleep(2000);
    }
    check(
      'All 5 core deterministic agents running and healthy',
      readyCore.length === CORE_AGENTS.length,
      `${readyCore.length}/${CORE_AGENTS.length} ready`,
    );
    for (const [name, info] of Object.entries(allAgents)) {
      process.stdout.write(
        `     - ${name.padEnd(20)} status=${info.status} healthy=${Boolean(info.healthy)} port=${info.port}\n`,
      );
    }

    process.stdout.write('\n3. Injecting simulated network faults...\n');
    const f1 = await fetchJson(`${SIM_URL}/fault/interface_down`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ interface: 1, durationMs: 120000 }),
    });
    const f2 = await fetchJson(`${SIM_URL}/fault/auth_failure_burst`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ count: 30, intervalMs: 150, sourceCount: 1 }),
    });
    check('Injected interface_down fault', f1.status === 200, `HTTP ${f1.status}`);
    check('Injected auth_failure_burst fault', f2.status === 200, `HTTP ${f2.status}`);

    process.stdout.write('\n4. Waiting for agents to detect and orchestrator to correlate...\n');
    let incidentsRes = null;
    for (let i = 0; i < 12; i++) {
      await sleep(4000);
      incidentsRes = await fetchJson(`${ORCH_URL}/api/incidents`, {
        headers: { Authorization: `Bearer ${API_TOKEN}` },
      });
      if ((incidentsRes.body?.incidents?.length || 0) > 0) break;
    }

    const incidents = incidentsRes?.body?.incidents || [];
    const stats = incidentsRes?.body?.stats || {};
    check('GET /api/incidents responds cleanly (no AI key)', incidentsRes?.status === 200);
    check(
      'Orchestrator correlated at least 1 incident',
      incidents.length > 0,
      `${incidents.length} incident(s), ${stats.findingsSeen || 0} finding(s) seen`,
    );
    for (const inc of incidents) {
      process.stdout.write(
        `     - Incident on ${inc.entity} | severity=${inc.severity} | confidence=${inc.confidence} | rootCause=${inc.rootCause?.kind} (${inc.rootCause?.agent})\n`,
      );
    }

    process.stdout.write('\n5. Verifying SQLite persistence...\n');
    const histRes = await fetchJson(`${ORCH_URL}/api/incidents/history`, {
      headers: { Authorization: `Bearer ${API_TOKEN}` },
    });
    check(
      'SQLite storage active and queryable',
      Boolean(stats.storage?.available) && histRes.status === 200,
      `${histRes.body?.incidents?.length || 0} persisted incident(s)`,
    );

    await fetchJson(`${SIM_URL}/faults/clear`, { method: 'POST' });

    const passedCount = results.filter((r) => r.passed).length;
    const failedCount = results.length - passedCount;
    process.stdout.write(
      `\n=== Result: ${passedCount}/${results.length} checks passed${failedCount ? `, ${failedCount} FAILED` : ''} ===\n`,
    );
    process.exitCode = failedCount ? 1 : 0;
  } catch (err) {
    process.stderr.write(`\n[ERROR] Demo failed: ${err.message}\n`);
    process.exitCode = 1;
  } finally {
    killTree(orch);
    killTree(sim);
    await sleep(800);
  }
})();
