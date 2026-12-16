import { Counter } from 'k6/metrics';
import http from 'k6/http';
import { check, sleep } from 'k6';

const statusCodes = new Counter('http_status_codes');

export const options = {
  stages: [
    { duration: '30s', target: 2 },
    { duration: '1m', target: 5 },
    { duration: '30s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<1500'],
  },
};

const BASE_URL = __ENV.BASE_URL || 'https://task-bridge.duckdns.org';

export default function () {
  const token = __ENV.AUTH_TOKEN;

  if (!token) {
    throw new Error('Set AUTH_TOKEN to a valid JWT before running this test.');
  }

  const response = http.get(`${BASE_URL}/api/v1/tasks`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
  });

  if (response.status !== 200) {
    console.log(
      `FAILED status=${response.status} body=${response.body.slice(0, 200)}`
    );
  }

  console.log(`HTTP status: ${response.status}`);
  console.log(`Response body: ${response.body.slice(0, 200)}`);

  statusCodes.add(1, {
    status: String(response.status),
  });

  check(response, {
    'tasks endpoint returns 200': (r) => r.status === 200,
    'response is not a server error': (r) => r.status < 500,
  });

  sleep(1);
}
