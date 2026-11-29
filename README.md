# RouteWatch

[![CI](https://github.com/sufyan428/routewatch/actions/workflows/ci.yml/badge.svg)](https://github.com/sufyan428/routewatch/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](package.json)
[![Tests](https://img.shields.io/badge/tests-287%20unit%20%2B%2021%20behavioral%20passing-brightgreen.svg)](docs/TEST_RESULTS.md)

**RouteWatch** is a deterministic, 10-agent framework for monitoring, securing, and optimizing router infrastructure, paired with an optional bring-your-own-key (BYOK) AI layer.

Six core agents handle telemetry, security, performance, governance, and cross-agent incident correlation **without making a single AI call**. Four optional agents sit on top to narrate incidents, generate executive digests, draft remediation runbooks, and provide a confirmation-gated ChatOps interface.

**It runs locally with zero router hardware and zero API keys.** A bundled router simulator (`@ragent/router-sim`) provides a real SNMP v2c responder, real syslog emitter, and 8 injectable network faults so every workflow can be exercised on a fresh clone.

---

## Run the Automated Demo (1 Command)

Clone, build, and watch all 10 agents boot, detect live injected faults, correlate an incident deterministically, and persist it to SQLite:

```sh
git clone https://github.com/sufyan428/routewatch.git
cd routewatch
npm ci
npm run build
npm run demo
```

Sample verified output from `npm run demo` (cross-platform: Windows, macOS, Linux):

```text
=== RouteWatch Automated End-to-End Demo ===

1. Booting router simulator and orchestrator...
  [PASS] router-sim /health responds 200                    healthy
  [PASS] agent6 orchestrator /health responds 200           degraded

2. Waiting for core deterministic agents (agents 1-5)...
  [PASS] All 5 core deterministic agents running and healthy 5/5 ready
     - agent1-monitoring    status=running healthy=true port=9090
     - agent2-resilience    status=running healthy=true port=9091
     - agent3-security      status=running healthy=true port=9092
     - agent4-performance   status=running healthy=true port=9093
     - agent5-automation    status=running healthy=true port=9094
     - agent7-correlation   status=running healthy=true port=9096
     - agent8-reporting     status=running healthy=true port=9097
     - agent9-remediation   status=running healthy=true port=9098
     - agent10-chatops      status=running healthy=true port=9099

3. Injecting simulated network faults...
  [PASS] Injected interface_down fault                      HTTP 200
  [PASS] Injected auth_failure_burst fault                  HTTP 200

4. Waiting for agents to detect and orchestrator to correlate...
  [PASS] GET /api/incidents responds cleanly (no AI key)
  [PASS] Orchestrator correlated at least 1 incident        1 incident(s), 1 finding(s) seen
     - Incident on 127.0.0.1 | severity=critical | confidence=0.5 | rootCause=auth_failure_burst (agent3-security)

5. Verifying SQLite persistence...
  [PASS] SQLite storage active and queryable                2 persisted incident(s)

=== Result: 8/8 checks passed ===
```

See [docs/TEST_RESULTS.md](docs/TEST_RESULTS.md) for the full breakdown of all **287 unit tests**, ESLint checks, security audit verification, and end-to-end test logs.

---

## Architecture

```text
                            +----------------------------------+
                            |   agent6  ORCHESTRATOR (:8080)   |
   operator --------------->|   supervises agents 1-5 & 7-10   |
   (Bearer token auth)      |   validates & distributes config |
                            |   CORRELATES findings -----------+---> GET /api/incidents
                            +--------+----------------+--------+     (no AI key needed)
                                     | spawn          | GET /api/findings
                    +----------------+------+         |
                    v                       v         |
        +-----------------------------------------+   |
        |   DETERMINISTIC CORE (never calls AI)   |   |
        |                                         |   |
        |   agent1 (:9090)  monitoring & alerts   |<--+
        |   agent2 (:9091)  resilience & failover |
        |   agent3 (:9092)  security & IDS        |
        |   agent4 (:9093)  performance & QoS     |
        |   agent5 (:9094)  governance & healing  |
        +--------------------+--------------------+
                             | SNMP v2c / syslog / ICMP
                             v
                  +---------------------+
                  |  router-sim (:8090) |  or real router hardware:
                  |  SNMP :1161/udp     |  change 1 host in agent6/router.yml
                  +---------------------+

        +-----------------------------------------+
        |   OPTIONAL AI LAYER (BYOK, agents 7-10) |
        |                                         |
        |   agent7 (:9096)  incident narration    |
        |   agent8 (:9097)  audit digests         |
        |   agent9 (:9098)  remediation runbooks  |
        |   agent10 (:9099) gated ChatOps         |
        +-----------------------------------------+
```

Full architectural design rationale: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## The Ten Agents

| # | Workspace | Port | Role | Uses AI |
|---|---|---|---|---|
| 1 | `agent1` (monitoring) | `9090` | SNMP polling, syslog ingestion, EWMA/MAD baselining, deduped alerts | No |
| 2 | `agent2` (resilience) | `9091` | ICMP/SNMP heartbeats, failover state machine, backup readiness | No |
| 3 | `agent3` (security) | `9092` | Rate-based brute force, password spraying, port-scan detection | No |
| 4 | `agent4` (performance) | `9093` | Latency percentiles, RFC 3550 jitter, burst-aware loss, saturation | No |
| 5 | `agent5` (governance) | `9094` | Policy checks, config backups, allowlisted dry-run self-healing | No |
| 6 | `agent6` (orchestrator) | `8080` | Process supervision, config distribution, deterministic correlation, SQLite | No |
| 7 | `agent7` (correlation) | `9096` | Turns correlated incidents from agent6 into human-readable summaries | Optional |
| 8 | `agent8` (reporting) | `9097` | Scheduled operational and audit digest reports | Optional |
| 9 | `agent9` (remediation) | `9098` | Advisory runbooks and config review (suggest-only, never executes) | Optional |
| 10 | `agent10` (chatops) | `9099` | Natural language query and confirmation-gated agent control | Optional |

### Shared Workspace Packages

| Package | Purpose |
|---|---|
| `@ragent/agent-protocol` | Zod schemas for `Finding`, `HealthReport`, and traced events shared across all 10 agents |
| `@ragent/agent-common` | Structured Winston logger with secret redaction, schema-validated YAML config loader, hardened Express server factory, `FindingStore`, SQLite persistence, and correlation tracing |
| `@ragent/analytics` | EWMA/MAD anomaly baselining, hysteresis alarms, flap damping, percentiles, RFC 3550 jitter, burst-aware loss, saturation forecasting, and root-cause correlation |
| `@ragent/ai-core` | Provider-agnostic LLM client with retries, circuit breaker, 24h call/token budgets, and defensive JSON parsing |

---

## Complete Usage Guide

### 1. Run Interactively Against the Router Simulator

Start the simulator in terminal 1:

```sh
npm run sim
```

Start the orchestrator in terminal 2 with an operator API token:

```sh
# macOS / Linux
cd agent6
export AGENT_API_TOKEN=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
npm start
```

```powershell
# Windows PowerShell
cd agent6
$env:AGENT_API_TOKEN = node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
npm start
```

Wait ~15 seconds for agents 1-5 to boot, then query the gateway:

```sh
# Live overview of all agents
curl -H "Authorization: Bearer $AGENT_API_TOKEN" http://127.0.0.1:8080/api/overview

# Trigger simulated network faults
curl -X POST http://127.0.0.1:8090/fault/interface_flap
curl -X POST http://127.0.0.1:8090/fault/auth_failure_burst

# Inspect deterministic correlated incidents (works with no AI key)
curl -H "Authorization: Bearer $AGENT_API_TOKEN" http://127.0.0.1:8080/api/incidents

# Inspect persisted SQLite incident history
curl -H "Authorization: Bearer $AGENT_API_TOKEN" http://127.0.0.1:8080/api/incidents/history

# Clear active simulator faults
curl -X POST http://127.0.0.1:8090/faults/clear
```

### 2. Enable the Optional AI Layer (Agents 7-10)

Agents 1-6 work completely offline without any API key. To activate AI narration, digests, remediation advice, and ChatOps, add three variables in `agent6/.env`:

```sh
AI_API_KEY=your-api-key
AI_MODEL=nvidia/nemotron-3-nano-30b-a3b:free
AI_BASE_URL=https://openrouter.ai/api/v1

# Optional spend guardrails (enforced locally per rolling 24h window)
AI_DAILY_CALL_BUDGET=500      # 0 disables model calls cleanly
AI_DAILY_TOKEN_BUDGET=0       # 0 means no token cap
```

Supported providers (no model allowlist):

| Provider | `AI_BASE_URL` | Notes |
|---|---|---|
| OpenRouter | `https://openrouter.ai/api/v1` | Default; free and paid models supported |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta/openai` | OpenAI-compatible endpoint |
| Groq / Together / Fireworks | Provider `/v1` URL | Any OpenAI-compatible host |
| Ollama (local) | `http://localhost:11434/v1` | No key needed; pass any non-empty string |
| Anthropic | Omit `AI_BASE_URL` | Set `AI_PROVIDER=anthropic` and install `@anthropic-ai/sdk` |

### 3. Point at Real Router Hardware

Edit `agent6/router.yml` (the single source of truth; `agent6` validates it and distributes slices to all agents on startup):

```yaml
router:
  primary:
    host: "192.168.1.1"
    snmp_port: 161
    snmp_community: "replace-with-your-community"
    snmp_version: "2c"
```

See [docs/CONFIGURATION.md](docs/CONFIGURATION.md) and [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for the full production security checklist and Docker Compose instructions (agents 1-5 + Prometheus + Grafana).

### 4. Automated Verification Commands

| Command | What It Verifies |
|---|---|
| `npm run build` | Compiles all 4 TypeScript workspace packages |
| `npm test` | Runs all **287 unit tests** across packages, simulator, and all 10 agents |
| `npm run demo` | Boots simulator + orchestrator, injects faults, verifies live correlation and SQLite storage (8/8 checks) |
| `npm run verify` | Full live behavioral suite across all 10 agents, auth gates, SNMP/syslog, and restart persistence (21/21 checks) |
| `npm run lint` | Runs ESLint across the entire monorepo (0 errors, 0 warnings) |
| `npm run format:check` | Verifies Prettier code formatting across all files |
| `npm audit --omit=dev --audit-level=high` | Checks production dependencies for high/critical advisories |

---

## Capability Transparency (Real vs. Partial vs. Simulated)

RouteWatch was engineered and tested against its bundled SNMP/syslog simulator rather than physical lab hardware. Every simulated path logs a `SIMULATED:` warning on first run, tags its output `simulated: true`, and forces that agent's `/health` status to `degraded` (HTTP 200) so simulated data can never pass as measured telemetry.

| Agent | Capability | Status | Notes |
|---|---|---|---|
| 1 monitoring | SNMP polling (CPU, memory, uptime, interfaces) | Partial | Real SNMP v2c client; verified against simulator, needs hardware validation |
| 1 monitoring | Syslog ingestion and failed-login detection | Real | Parses live received UDP syslog |
| 1 monitoring | Threshold alerting, dedupe, resolution | Real | Hysteresis + cooldown suppression |
| 2 resilience | ICMP/SNMP heartbeat | Partial | Real probes; unverified against hardware failover |
| 2 resilience | Failover execution | Simulated | Records state transitions; needs VRRP/BGP/vendor API |
| 2 resilience | Config fetch and apply via NETCONF/RESTCONF | Simulated | Placeholder responses |
| 3 security | Syslog auth failure, brute force, spraying, port scan | Real | Rate-based sliding windows over received syslog |
| 3 security | SNMP trap ingestion | Partial | Real listener; unverified against vendor traps |
| 3 security | Config validation and traffic volume | Simulated | Needs NETCONF/NetFlow/sFlow/IPFIX |
| 4 performance | ICMP latency percentiles, RFC 3550 jitter, burst loss | Real | Falls back to simulated values only when host is unreachable |
| 4 performance | QoS class metrics and traffic optimization | Simulated | Needs CISCO-CLASS-BASED-QOS-MIB and write path |
| 5 governance | SNMP and syslog policy checks | Real / Partial | Evaluates live SNMP gets and syslog patterns |
| 5 governance | Self-healing SNMP writes | Real (gated) | Off by default behind 3 gates: enable, allowlist, dry-run |
| 5 governance | Firmware / CVE lookup and config compliance | Simulated | Needs advisory feed and NETCONF/RESTCONF |
| 6 orchestrator | Supervision, config distribution, correlation, SQLite | Real | Fully deterministic; zero AI dependency |
| 7-10 AI layer | Narration, digests, remediation advice, ChatOps | Real | Real LLM calls; inherits `simulated` flags from upstream inputs |

---

## Safety Guarantees

1. **Control endpoints fail closed:** Without `AGENT_API_TOKEN`, destructive routes return `503` rather than running open.
2. **Loopback by default:** Every listener binds `127.0.0.1` unless `BIND_HOST` is explicitly overridden.
3. **Agent 9 never executes:** Every suggestion carries `requiresHumanApproval: true, autoApply: false`.
4. **Agent 10 requires explicit confirmation:** Start/stop/restart chat requests return a `pendingAction` requiring a separate authenticated `/api/chat/confirm` round-trip.
5. **Agent 5 self-healing is triple-gated:** Disabled by default, requires explicit per-action allowlist, and defaults to `dry_run: true`.

See [SECURITY.md](SECURITY.md) for the trust model and private vulnerability reporting.

---

## Documentation

* [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): System diagram, correlation layers, health states, and port map
* [docs/TEST_RESULTS.md](docs/TEST_RESULTS.md): Full verified unit, lint, security, and end-to-end test report
* [docs/CONFIGURATION.md](docs/CONFIGURATION.md): Master `router.yml`, environment variables, and safety gates
* [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): Local runbook, Docker Compose, and production checklist
* [CHANGELOG.md](CHANGELOG.md): Release history

## License

MIT. See [LICENSE](LICENSE).
