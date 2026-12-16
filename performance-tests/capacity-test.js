import http from 'k6/http';
import { check, fail, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';

// ---- Measured workload metrics (isolated from setup() login & warm-up) ----
const workloadRequests = new Counter('workload_requests');
const status200 = new Counter('workload_status_200');
const status429 = new Counter('workload_status_429');
const statusAuthErr = new Counter('workload_status_401_403');
const status5xx = new Counter('workload_status_5xx');
const statusOther = new Counter('workload_status_other');

const workloadErrorRate = new Rate('workload_error_rate');
const workloadLatency = new Trend('workload_latency_ms', true);
const workload200Latency = new Trend('workload_200_latency_ms', true);
const warmupLatency = new Trend('warmup_latency_ms', true);

const BASE_URL = (__ENV.BASE_URL || 'https://task-bridge.duckdns.org').replace(/\/+$/, '');
const PROFILE = (__ENV.PROFILE || '10vu').toLowerCase();
const SKIP_WARMUP = (__ENV.SKIP_WARMUP || 'false').toLowerCase() === 'true';
const THINK_TIME_SEC = Number(__ENV.THINK_TIME_SEC || '1');
const VERBOSE = (__ENV.VERBOSE || 'false').toLowerCase() === 'true';

function buildScenarios(profile, skipWarmup) {
  const warmupVus = profile === '10vu' ? 3 : 2;
  const startOffset = skipWarmup ? '0s' : '15s';

  const scenarios = {};
  if (!skipWarmup && profile !== 'ramp10') {
    scenarios.warmup = {
      executor: 'constant-vus',
      vus: warmupVus,
      duration: '15s',
      exec: 'warmupRequest',
      gracefulStop: '5s',
    };
  }

  switch (profile) {
    case '2vu':
      scenarios.workload = {
        executor: 'constant-vus',
        vus: 2,
        duration: '60s',
        startTime: startOffset,
        exec: 'workloadRequest',
      };
      break;

    case '5vu':
      scenarios.workload = {
        executor: 'constant-vus',
        vus: 5,
        duration: '60s',
        startTime: startOffset,
        exec: 'workloadRequest',
      };
      break;

    case '10vu':
      scenarios.workload = {
        executor: 'constant-vus',
        vus: 10,
        duration: '60s',
        startTime: startOffset,
        exec: 'workloadRequest',
      };
      break;

    case 'ramp10':
      scenarios.workload = {
        executor: 'ramping-vus',
        startVUs: 0,
        stages: [
          { duration: '30s', target: 5 },
          { duration: '1m', target: 10 },
          { duration: '30s', target: 0 },
        ],
        exec: 'workloadRequest',
      };
      break;

    case 'baseline':
      scenarios.workload = {
        executor: 'ramping-vus',
        startTime: startOffset,
        startVUs: 2,
        stages: [
          { duration: '1m', target: 2 },
          { duration: '1m', target: 5 },
          { duration: '1m', target: 10 },
          { duration: '1m', target: 20 },
          { duration: '1m', target: 30 },
          { duration: '30s', target: 0 },
        ],
        exec: 'workloadRequest',
      };
      break;

    default:
      throw new Error(
        `Unknown PROFILE="${profile}". Supported profiles: 2vu, 5vu, 10vu, ramp10, baseline`
      );
  }

  return scenarios;
}

export const options = {
  scenarios: buildScenarios(PROFILE, SKIP_WARMUP),
  thresholds: {
    workload_latency_ms: ['p(95)<1500'],
    workload_error_rate: ['rate<0.01'],
    'http_req_duration{phase:workload}': ['p(95)<1500'],
    'http_req_failed{phase:workload}': ['rate<0.01'],
  },
};

// ---- setup() acquires or validates a fresh JWT before any VU starts ----
export function setup() {
  let token = __ENV.AUTH_TOKEN;

  if (!token) {
    const email = __ENV.TEST_EMAIL;
    const password = __ENV.TEST_PASSWORD;

    if (!email || !password) {
      fail(
        'Provide either AUTH_TOKEN or both TEST_EMAIL and TEST_PASSWORD environment variables.'
      );
    }

    const loginRes = http.post(
      `${BASE_URL}/api/v1/auth/login`,
      JSON.stringify({ email, password }),
      {
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        tags: { phase: 'setup', endpoint: 'auth_login' },
      }
    );

    if (loginRes.status === 200) {
      token = loginRes.json('accessToken');
    } else if (
      (__ENV.AUTO_REGISTER || 'false').toLowerCase() === 'true' &&
      (loginRes.status === 401 || loginRes.status === 404)
    ) {
      const regRes = http.post(
        `${BASE_URL}/api/v1/auth/register`,
        JSON.stringify({
          email,
          password,
          fullName: __ENV.TEST_FULL_NAME || 'k6 Capacity Runner',
        }),
        {
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          tags: { phase: 'setup', endpoint: 'auth_register' },
        }
      );

      if (regRes.status !== 201 && regRes.status !== 200) {
        fail(`Auto-register failed (HTTP ${regRes.status}): ${regRes.body}`);
      }
      token = regRes.json('accessToken');
    } else {
      fail(`Login failed in setup() (HTTP ${loginRes.status}): ${loginRes.body}`);
    }
  }

  // Pre-flight check to ensure JWT works before VUs ramp up
  const verifyRes = http.get(`${BASE_URL}/api/v1/tasks`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
    tags: { phase: 'setup', endpoint: 'tasks_preflight' },
  });

  if (verifyRes.status !== 200) {
    fail(
      `JWT pre-flight check failed on GET /api/v1/tasks (HTTP ${verifyRes.status}): ${verifyRes.body}`
    );
  }

  return { token };
}

export function warmupRequest(data) {
  const res = http.get(`${BASE_URL}/api/v1/tasks`, {
    headers: {
      Authorization: `Bearer ${data.token}`,
      Accept: 'application/json',
    },
    tags: { phase: 'warmup', endpoint: 'list_tasks' },
  });

  warmupLatency.add(res.timings.duration);
  sleep(THINK_TIME_SEC);
}

export function workloadRequest(data) {
  const res = http.get(`${BASE_URL}/api/v1/tasks`, {
    headers: {
      Authorization: `Bearer ${data.token}`,
      Accept: 'application/json',
    },
    tags: { phase: 'workload', endpoint: 'list_tasks' },
  });

  workloadRequests.add(1);
  workloadLatency.add(res.timings.duration);
  workloadErrorRate.add(res.status !== 200);

  if (res.status === 200) {
    status200.add(1);
    workload200Latency.add(res.timings.duration);
  } else if (res.status === 429) {
    status429.add(1);
  } else if (res.status === 401 || res.status === 403) {
    statusAuthErr.add(1);
  } else if (res.status >= 500) {
    status5xx.add(1);
  } else {
    statusOther.add(1);
  }

  if (res.status !== 200 && VERBOSE) {
    const bodyPreview = res.body ? String(res.body).slice(0, 200) : '';
    console.log(`FAILED status=${res.status} body=${bodyPreview}`);
  }

  check(res, {
    'tasks endpoint returns 200': (r) => r.status === 200,
    'response is not a server error': (r) => r.status > 0 && r.status < 500,
  });

  sleep(THINK_TIME_SEC);
}

function metricVal(data, name, key, fallback = 0) {
  const m = data.metrics[name];
  if (!m || !m.values || m.values[key] === undefined) return fallback;
  return m.values[key];
}

function fmtMs(val) {
  return `${Number(val).toFixed(2)} ms`;
}

export function handleSummary(data) {
  const total = metricVal(data, 'workload_requests', 'count', 0);
  const rps = metricVal(data, 'workload_requests', 'rate', 0);
  const ok200 = metricVal(data, 'workload_status_200', 'count', 0);
  const rl429 = metricVal(data, 'workload_status_429', 'count', 0);
  const authErr = metricVal(data, 'workload_status_401_403', 'count', 0);
  const err5xx = metricVal(data, 'workload_status_5xx', 'count', 0);
  const errOther = metricVal(data, 'workload_status_other', 'count', 0);

  const avgMs = metricVal(data, 'workload_latency_ms', 'avg', 0);
  const p95Ms = metricVal(data, 'workload_latency_ms', 'p(95)', 0);
  const maxMs = metricVal(data, 'workload_latency_ms', 'max', 0);

  const avg200Ms = metricVal(data, 'workload_200_latency_ms', 'avg', 0);
  const p95200Ms = metricVal(data, 'workload_200_latency_ms', 'p(95)', 0);

  const warmupP95 = metricVal(data, 'warmup_latency_ms', 'p(95)', 0);
  const warmupMax = metricVal(data, 'warmup_latency_ms', 'max', 0);
  const errRatePct = metricVal(data, 'workload_error_rate', 'rate', 0) * 100;

  const lines = [
    '',
    '============================================================',
    ` TaskBridge Capacity Summary — PROFILE=${PROFILE}`,
    ` Target: ${BASE_URL}/api/v1/tasks`,
    '============================================================',
    ` Total requests (measured) : ${total} (${rps.toFixed(2)} req/s overall)`,
    ` HTTP 200 responses        : ${ok200}`,
    ` HTTP 429 responses        : ${rl429}`,
    ` HTTP 401/403 responses    : ${authErr}`,
    ` HTTP 5xx responses        : ${err5xx}`,
    ` Other non-200 responses   : ${errOther}`,
    ` Error rate                : ${errRatePct.toFixed(2)}%`,
    '------------------------------------------------------------',
    ` Average latency (all)     : ${fmtMs(avgMs)}`,
    ` p95 latency (all)         : ${fmtMs(p95Ms)}`,
    ` Max latency (all)         : ${fmtMs(maxMs)}`,
    ` Average latency (200 OK)  : ${fmtMs(avg200Ms)}`,
    ` p95 latency (200 OK)      : ${fmtMs(p95200Ms)}`,
  ];

  if (!SKIP_WARMUP && PROFILE !== 'ramp10') {
    lines.push('------------------------------------------------------------');
    lines.push(` Warm-up p95 / max latency : ${fmtMs(warmupP95)} / ${fmtMs(warmupMax)}`);
  }

  lines.push('============================================================');
  lines.push('');

  const outputs = {
    stdout: lines.join('\n'),
  };

  if ((__ENV.SAVE_SUMMARY || 'true').toLowerCase() !== 'false') {
    outputs[`performance-tests/results/${PROFILE}-summary.json`] = JSON.stringify(
      {
        profile: PROFILE,
        baseUrl: BASE_URL,
        timestamp: new Date().toISOString(),
        skipWarmup: SKIP_WARMUP,
        thinkTimeSec: THINK_TIME_SEC,
        totals: {
          requests: total,
          rps: Number(rps.toFixed(3)),
          http200: ok200,
          http429: rl429,
          http401or403: authErr,
          http5xx: err5xx,
          other: errOther,
          errorRatePct: Number(errRatePct.toFixed(3)),
        },
        latencyMs: {
          avg: Number(avgMs.toFixed(2)),
          p95: Number(p95Ms.toFixed(2)),
          max: Number(maxMs.toFixed(2)),
          http200Avg: Number(avg200Ms.toFixed(2)),
          http200P95: Number(p95200Ms.toFixed(2)),
          warmupP95: Number(warmupP95.toFixed(2)),
          warmupMax: Number(warmupMax.toFixed(2)),
        },
      },
      null,
      2
    );
  }

  return outputs;
}
