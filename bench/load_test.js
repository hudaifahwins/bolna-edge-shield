import http from 'k6/http';
import { check } from 'k6';

export const options = {
  vus: 25,
  iterations: 500,
  thresholds: {
    http_req_duration: ['p(95)<50'],
    http_req_failed: ['rate<0.01'],
  },
};

const BASE_URL = __ENV.BASE_URL || 'http://127.0.0.1:8000';

export default function () {
  const payload = JSON.stringify({
    call_id: `k6-call-${__VU}-${__ITER}`,
    tenant_id: `tenant-bench-${__VU}`,
    agent_id: 'agent-support-in',
    transcript: 'Can you check my order status for delivery today?',
    language: 'en-IN',
    stream: false,
  });

  const res = http.post(`${BASE_URL}/api/v1/turns`, payload, {
    headers: { 'Content-Type': 'application/json' },
  });

  check(res, {
    'status is 200': (r) => r.status === 200,
    'has turn_id': (r) => JSON.parse(r.body).turn_id !== undefined,
  });
}
