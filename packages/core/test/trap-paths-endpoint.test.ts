// The admin endpoint that lets a reverse proxy read the effective trap path set.
import { describe, expect, it } from 'vitest';
import {
  applyProbe,
  combinedRegexSource,
  createAdminHandler,
  probeCandidates,
} from '../src/index.js';
import { makeTrap } from './helpers.js';

const TOKEN = 'admin-token-0123456789abcdef';

function adminFor(trap: Parameters<typeof createAdminHandler>[0]) {
  return createAdminHandler(trap, { token: TOKEN });
}

function get(handler: (r: Request) => Promise<Response>, path: string, auth = true) {
  return handler(
    new Request(`http://admin${path}`, {
      headers: auth ? { authorization: `Bearer ${TOKEN}` } : {},
    }),
  );
}

describe('GET /api/trap-paths', () => {
  it('requires the admin token', async () => {
    const { trap } = makeTrap();
    const res = await get(adminFor(trap), '/api/trap-paths', false);
    expect(res.status).toBe(401);
  });

  it('returns the effective patterns, combined regex and mounts', async () => {
    const { trap } = makeTrap();
    const res = await get(adminFor(trap), '/api/trap-paths');
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      patterns: string[];
      regex: string;
      caseInsensitive: boolean;
      count: number;
      mounts: Record<string, string>;
    };
    expect(body.patterns).toEqual(trap.trapPatterns);
    expect(body.regex).toBe(combinedRegexSource(trap.trapPatterns));
    expect(body.caseInsensitive).toBe(true);
    expect(body.count).toBe(trap.trapPatterns.length);
    expect(body.mounts.admin).toBe('/admin');
    // The combined regex is usable as-is (the proxy adds the case-insensitive flag).
    const re = new RegExp(body.regex, 'i');
    expect(re.test('/.env')).toBe(true);
    expect(re.test('/products/42')).toBe(false);
  });

  it('omits paths the app serves after probing, and the regex follows', async () => {
    const { trap } = makeTrap();
    const candidates = probeCandidates(trap.trapPatterns, trap.config.paths.mounts);
    const { config } = applyProbe(trap.config, candidates, (p) => p === '/.env' || p === '/admin');
    const { trap: probed } = makeTrap(config);

    const res = await get(adminFor(probed), '/api/trap-paths');
    const body = (await res.json()) as {
      patterns: string[];
      regex: string;
      mounts: Record<string, string>;
    };
    expect(body.patterns).not.toContain('/.env');
    expect(body.patterns).not.toContain('/admin');
    expect(body.mounts.admin).toBe('/_admin');

    const re = new RegExp(body.regex, 'i');
    expect(re.test('/.env')).toBe(false);
    expect(re.test('/admin')).toBe(false);
    expect(re.test('/.git/config')).toBe(true);
  });
});
