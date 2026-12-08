import { describe, it, expect, afterAll } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';

// A stand-in for client/dist, set before the app reads its config.
const dist = mkdtempSync(path.join(tmpdir(), 'planeta-dist-'));
writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>planeta-test-page</title>');
writeFileSync(path.join(dist, 'sw.js'), '// test worker');
process.env.CLIENT_DIST = dist;
process.env.TRUST_PROXY = '1';
const { app } = await import('../src/app.js');

afterAll(() => {
  rmSync(dist, { recursive: true, force: true });
  delete process.env.CLIENT_DIST;
  delete process.env.TRUST_PROXY;
});

describe('serving the built client', () => {
  it.each(['/', '/due', '/plants', '/settings', '/login'])('returns the page for %s', async (url) => {
    const res = await request(app).get(url);
    expect(res.status).toBe(200);
    expect(res.text).toContain('planeta-test-page');
  });

  it('serves real files', async () => {
    const res = await request(app).get('/sw.js');
    expect(res.status).toBe(200);
    expect(res.text).toContain('test worker');
  });

  it('does not answer a missing file with the page', async () => {
    const res = await request(app).get('/assets/missing.js');
    expect(res.status).toBe(404);
    expect(res.text).not.toContain('planeta-test-page');
  });

  it('answers an unknown API path with a JSON 404, not the page', async () => {
    const res = await request(app).get('/api/nothing-here');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('trusts the configured number of proxies', () => {
    expect(app.get('trust proxy')).toBe(1);
  });
});
