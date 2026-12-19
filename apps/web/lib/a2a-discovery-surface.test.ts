import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The A2A page's "Discovery surface" list names every agent-discovery path the
 * engine serves, each with the gate its route actually checks.
 *
 * Until 2026-12-19 the list named four entry points while the engine at
 * v0.70.0 served more under app/.well-known/: the agent card, the ARD v0.91
 * catalog (ard.json) and its v0.9 address (ai-catalog.json), the RFC 9727 API
 * catalog and the agent skills index — and no docs page mentioned ard.json,
 * ai-catalog.json or agent-card.json. The gates below were read from each
 * route at engine tag v0.70.0:
 *
 *  - agent-card.json re-exports app/api/agent-card/route.ts, which answers 404
 *    unless brand.features.a2a is on (lib/a2a/http.ts a2aDisabledResponse).
 *  - ard.json, ai-catalog.json, mcp.json, api-catalog, agent-skills/index.json
 *    and /api/v1/tools call mcpPublicDisabledResponse (lib/tools/public-gate.ts)
 *    first: 404 unless mcpPublic is on.
 *  - the OAuth metadata pair answers 404 unless ucpIdentityLinking is on.
 *  - /llms.txt has no gate.
 *
 * Each path must sit in the section's own bullet that names its gate, so a
 * path that is dropped, or listed without the flag that closes it, goes red.
 * /.well-known/ucp is listed only: what the page claims about it waits on an
 * owner decision, so this test pins its presence and nothing more.
 */
const ROOT = join(__dirname, '..');
const PAGE = 'content/docs/features/a2a-endpoints.mdx';

/** Path → the gate its bullet must name (null: listed, no gate claimed). */
const GATED: Record<string, string | null> = {
  '/.well-known/agent-card.json': 'features.a2a',
  '/.well-known/ard.json': 'mcpPublic',
  '/.well-known/ai-catalog.json': 'mcpPublic',
  '/.well-known/mcp.json': 'mcpPublic',
  '/.well-known/api-catalog': 'mcpPublic',
  '/.well-known/agent-skills/index.json': 'mcpPublic',
  '/api/v1/tools': 'mcpPublic',
  '/.well-known/ucp': null,
  '/llms.txt': null,
};

function discoverySection(): string {
  const text = readFileSync(join(ROOT, PAGE), 'utf8');
  const start = text.indexOf('\n## Discovery surface\n');
  expect(start, 'the page has a "## Discovery surface" section').toBeGreaterThan(-1);
  const end = text.indexOf('\n## ', start + 1);
  return text.slice(start, end === -1 ? undefined : end);
}

/** The bullet that opens with this path in backticks. */
function bulletFor(section: string, path: string): string | undefined {
  return section.split('\n').find((line) => line.startsWith(`- \`${path}\``));
}

describe('the A2A discovery surface matches the engine at v0.70.0', () => {
  const section = discoverySection();

  it.each(Object.entries(GATED))('lists %s with the gate its route checks', (path, gate) => {
    const bullet = bulletFor(section, path);
    expect(bullet, `${path} has its own bullet`).toBeDefined();
    if (gate) expect(bullet).toContain(`\`${gate}\``);
  });

  it('names the two MCP server card aliases in the mcp.json bullet', () => {
    const bullet = bulletFor(section, '/.well-known/mcp.json');
    expect(bullet).toContain('`/.well-known/mcp`');
    expect(bullet).toContain('`/.well-known/mcp/server-card.json`');
  });

  // /.well-known/ucp and /llms.txt have no gate at v0.70.0 (both answer on
  // every shop), so no prose line may say each/every/all listed path 404s.
  it('claims 404 only for gated paths, never for the whole list', () => {
    const universal = section
      .split('\n')
      .filter((line) => !line.startsWith('- ') && /\b(each|every|all)\b[^.]*`?404`?/i.test(line));
    expect(universal).toEqual([]);
  });

  it('says /llms.txt is not gated', () => {
    expect(bulletFor(section, '/llms.txt')).toMatch(/no gate/i);
  });

  it('names the OAuth metadata pair with its ucpIdentityLinking gate and a link', () => {
    expect(section).toContain('`/.well-known/oauth-authorization-server`');
    expect(section).toContain('`/.well-known/oauth-protected-resource`');
    expect(section).toContain('`ucpIdentityLinking`');
    expect(section).toContain('](/docs/features/ucp-identity-linking)');
  });

  it('calls no listed path always on except /llms.txt', () => {
    const offenders = section
      .split('\n')
      .filter((line) => line.startsWith('- `') && /always/i.test(line) && !line.startsWith('- `/llms.txt`'));
    expect(offenders).toEqual([]);
  });
});
