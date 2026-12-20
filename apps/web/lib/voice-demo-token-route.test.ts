/**
 * Behavioral tests for POST /api/voice-demo/token — APP-VOICE-DEMO-TOKEN-SWAP.
 *
 * Google's `AuthToken`: `expireTime` is when the session's messages are
 * rejected (the session cut); `newSessionExpireTime` is the window to OPEN a
 * session. The demo's 30-second session cap belongs on the cut, counted from
 * the latest possible connect, and the returned `expiresAt` must name the cut
 * — not the open deadline, which is what it returned before. The cut itself
 * must not move later than it was (60 s after the mint): that is the demo's
 * cost rail. Google is mocked; no network.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({ create: vi.fn() }));

vi.mock('botid/server', () => ({ checkBotId: async () => ({ isBot: false }) }));
vi.mock('@google/genai', () => ({
  GoogleGenAI: vi.fn(function GoogleGenAI() {
    return { authTokens: { create: mocks.create } };
  }),
}));

const NOW = new Date('2026-12-20T12:00:00.000Z');
const SECOND = 1000;
const ENV = ['VOICE_DEMO_ENABLED', 'GOOGLE_GENAI_API_KEY', 'VERCEL_ENV'] as const;
const saved: Record<string, string | undefined> = {};

async function mint(): Promise<{
  status: number;
  config: { expireTime: string; newSessionExpireTime: string; uses: number };
  body: { expiresAt: string; token: string };
}> {
  const { POST } = await import('@/app/api/voice-demo/token/route');
  const res = await POST(
    new NextRequest('http://localhost/api/voice-demo/token', {
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.7' },
    }),
  );
  expect(mocks.create).toHaveBeenCalledTimes(1);
  return {
    status: res.status,
    config: mocks.create.mock.calls[0][0].config,
    body: await res.json(),
  };
}

function offsetMs(iso: string): number {
  return new Date(iso).getTime() - NOW.getTime();
}

beforeEach(() => {
  for (const name of ENV) saved[name] = process.env[name];
  process.env.VOICE_DEMO_ENABLED = '1';
  process.env.GOOGLE_GENAI_API_KEY = 'test-key';
  delete process.env.VERCEL_ENV;
  // Fresh module per test: the per-IP rate-limit map lives at module scope.
  vi.resetModules();
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  mocks.create.mockResolvedValue({ name: 'auth_tokens/demo' });
});

afterEach(() => {
  vi.useRealTimers();
  for (const name of ENV) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
});

describe('POST /api/voice-demo/token — token expiry (APP-VOICE-DEMO-TOKEN-SWAP)', () => {
  it('gives 30 s to open the session and cuts it 30 s after the latest connect', async () => {
    const { status, config } = await mint();
    expect(status).toBe(200);
    expect(offsetMs(config.newSessionExpireTime)).toBe(30 * SECOND);
    expect(offsetMs(config.expireTime)).toBe(30 * SECOND + 30 * SECOND);
    expect(config.uses).toBe(1);
  });

  it('never lets Google keep the session past 60 s after the mint (the cost rail)', async () => {
    const { config } = await mint();
    expect(offsetMs(config.expireTime)).toBeLessThanOrEqual(60 * SECOND);
    // Opening must close before the cut, or a late connect gets no session.
    expect(offsetMs(config.newSessionExpireTime)).toBeLessThan(
      offsetMs(config.expireTime),
    );
  });

  it('returns expiresAt as the session cut, not the deadline to open it', async () => {
    const { body, config } = await mint();
    expect(body.token).toBe('auth_tokens/demo');
    expect(body.expiresAt).toBe(config.expireTime);
    expect(body.expiresAt).not.toBe(config.newSessionExpireTime);
  });
});
