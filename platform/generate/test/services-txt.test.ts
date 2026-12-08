import { describe, expect, it } from 'vitest';
import { buildServicesTxt } from '../services-txt.ts';

const base = `services:
  postgres:
    restart: unless-stopped
  pg-init:
    restart: "no"
  migrate-like:
    image: x
  openfga:
    depends_on:
      migrate-like:
        condition: service_completed_successfully
      postgres:
        condition: service_healthy
  kong: {}
`;
const generated = `services:
  sample: {}
  edge-auth:
    restart: unless-stopped
`;

describe('buildServicesTxt', () => {
  it('lists long-running services from every file, sorted, without one-shots', () => {
    expect(buildServicesTxt(base, generated)).toBe('edge-auth\nkong\nopenfga\npostgres\nsample\n');
  });

  it('drops a service waited on as service_completed_successfully even without restart "no"', () => {
    expect(buildServicesTxt(base)).not.toMatch(/^migrate-like$/m);
  });

  it('lists a service defined in two files once', () => {
    expect(buildServicesTxt(generated, generated)).toBe('edge-auth\nsample\n');
  });
});
