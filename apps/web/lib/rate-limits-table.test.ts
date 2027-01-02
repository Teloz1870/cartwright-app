import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * APP-RATELIMIT-ONE-TABLE (owner decision B141 (c), 2026-12-19): the rate-limit
 * page names every engine limit with its number exactly once, in one table.
 * Three review rounds on app#490 kept finding the same matrix repeated in five
 * prose sections, each one a little less complete than the others.
 *
 * The engine is a separate repository and CI has no checkout of it, so the
 * values below are a transcript of engine v0.71.0 (commit 0de55aee: v0.70.0 2b6501dc
 * plus #933 aae06e32, #935 b119700e and #936 024b207b), with the file and line each
 * one comes from. When an engine release changes a limit,
 * change the row here and on the page together.
 */
const PAGE = join(__dirname, '..', 'content/docs/features/api-rate-limiting.mdx');

// countedIn is pinned only where the engine's mechanism is easy to misread.
type Row = { size: string; countedIn?: string; vercel: string; trusted: string; untrusted: string };

const IP = 'per client IP';
const SHARED = 'one bucket for the whole shop';
const CONFIRM_OWNER = 'per cart cookie in the storefront, per admin account in the admin';

const ENGINE_V0_72_0: Record<string, Row> = {
  // proxy.ts:52-61 (slidingWindow), :78-80 (trustedClientIp), :366 + :409 (oauth / api buckets)
  'Global limiter: every `/api` path `proxy.ts` sees, and `/oauth/*` in a bucket of its own': {
    size: '20 requests per 10 seconds (sliding window)', vercel: IP, trusted: IP, untrusted: SHARED,
  },
  // lib/public-agent-rate-limit.ts:13, :52 (tokenBucket(1, "1 s", 60)), :89-91
  'Public agent API: anonymous calls to `/api/mcp` and to the public tools on `/api/v1/tools/<name>`': {
    size: '60 in a burst, then 1 per second', vercel: IP, trusted: IP, untrusted: SHARED,
  },
  // lib/auth-attempt-rate-limit.ts:8, :11-14; app/api/v1/tools/[name]/route.ts:58, app/api/mcp/route.ts:423.
  // Without a client address, a key whose lookup succeeded is remembered per server process
  // (lib/auth-attempt-rate-limit.ts:32-33, :80-104, engine #935 b119700e) and draws from
  // `apikey:<sha256>`; every other token draws from the shared "unknown" bucket.
  'Authentication attempts: API calls with an `Authorization` header, and anonymous REST calls to a tool outside the public list': {
    size: '120 in a burst, then 2 per second', vercel: IP, trusted: IP,
    untrusted:
      'one bucket for the whole shop, except that an API key that has authenticated once on that server instance gets a bucket of its own',
  },
  // lib/rate-limit.ts:165-168; app/api/inquiries/route.ts:189
  'Contact form message (`/api/inquiries`)': {
    size: '5 in a burst, then 1 per minute', vercel: IP, trusted: IP, untrusted: SHARED,
  },
  // lib/rate-limit.ts:198-201; app/api/support/triage/route.ts:22
  'Contact form AI answer (`/api/support/triage`)': {
    size: '3 in a burst, then 1 per minute', vercel: IP, trusted: IP, untrusted: SHARED,
  },
  // lib/rate-limit.ts:205-208; app/api/contact/upload/route.ts:55
  'Contact form attachments (`/api/contact/upload`, with `contactAttachments` on)': {
    size: '6 in a burst, then 1 every 2 minutes', vercel: IP, trusted: IP, untrusted: SHARED,
  },
  // lib/rate-limit.ts:174-177; app/[locale]/account/actions.ts:60-61; lib/auth/register-guard.ts:27
  'Customer sign-up (`/account/signup`)': {
    size: '5 in a burst, then 1 every 5 minutes', vercel: IP, trusted: IP,
    untrusted: 'off: only the bot checks, a hidden field and a minimum fill time of three seconds',
  },
  // lib/rate-limit.ts:153-156; lib/auth.ts:110
  'Magic-link sign-in, per address': {
    size: '3 in a burst, then 1 every 20 minutes',
    vercel: 'per email address', trusted: 'per email address', untrusted: 'per email address',
  },
  // lib/rate-limit.ts:158-161; lib/auth.ts:102-103
  'Magic-link sign-in, per client': {
    size: '10 in a burst, then 1 every 6 minutes', vercel: IP, trusted: IP, untrusted: 'off',
  },
  // lib/rate-limit.ts:213-216; app/[locale]/account/forgot-password/actions.ts:50-52
  'Password reset, per address': {
    size: '3 in a burst, then 1 every 20 minutes',
    vercel: 'per email address', trusted: 'per email address', untrusted: 'per email address',
  },
  // lib/rate-limit.ts:218-221; app/[locale]/account/forgot-password/actions.ts:37-52
  'Password reset, per client': {
    size: '10 in a burst, then 1 every 6 minutes', vercel: IP, trusted: IP, untrusted: 'off',
  },
  // lib/rate-limit.ts:266-269; lib/auth/login-throttle.ts:35
  'Password sign-in, per address': {
    size: '5 in a burst, then 1 every 30 seconds',
    vercel: 'per email address', trusted: 'per email address', untrusted: 'per email address',
  },
  // lib/rate-limit.ts:271-274; lib/auth/login-throttle.ts:33-38
  'Password sign-in, per client': {
    size: '10 in a burst, then 1 every 12 seconds', vercel: IP, trusted: IP, untrusted: 'off',
  },
  // lib/rate-limit.ts:138-141; app/api/assistant/chat/route.ts:72
  'Storefront AI chat (`/api/assistant/chat`), per client': {
    size: '30 in a burst, then 1 every 4 seconds', vercel: IP, trusted: IP, untrusted: SHARED,
  },
  // lib/rate-limit.ts:124-127; app/api/assistant/chat/route.ts:69-73
  'Storefront AI chat, per conversation': {
    size: '10 in a burst, then 1 every 6 seconds',
    vercel: 'per cart cookie', trusted: 'per cart cookie', untrusted: 'per cart cookie',
  },
  // app/api/assistant/chat/route.ts:122, :395-406
  'Storefront AI chat, messages sent to the model': {
    size: '1000 per UTC day by default, set with `CARTWRIGHT_CHAT_DAILY_LIMIT`',
    vercel: 'whole shop', trusted: 'whole shop', untrusted: 'whole shop',
  },
  // lib/ai/client.ts:315; app/api/assistant/chat/route.ts:161 (one counter per request), :171-177, :351
  'Tool calls the storefront AI chat makes for one message': {
    size: '20 per message', vercel: 'per message', trusted: 'per message', untrusted: 'per message',
  },
  // lib/tools/customer.ts: bumpLookupCount(ctx.actor); the storefront chat has not had these tools since CW-2026-013
  'Customer lookups by an API key (`customer.lookup_by_email`, `customer.lookup_by_phone`)': {
    size: '5 per API key for both tools together, until the server instance restarts',
    vercel: 'per API key', trusted: 'per API key', untrusted: 'per API key',
  },
  // lib/rate-limit.ts:229-232; app/api/live/token/route.ts:50, :86
  'Voice shop session start (`/api/live/token`)': {
    size: '3 in a burst, then 1 every 20 minutes', vercel: IP, trusted: IP, untrusted: SHARED,
  },
  // lib/voice/settings.ts:66, :120-121; app/admin/integrations/actions.ts:1069-1085 (1 to 60).
  // Engine #933 (aae06e32): the minutes go into the token's expireTime, mint + minutes + one
  // minute of grace, and newSessionExpireTime is the 60 s window to open the session
  // (app/api/live/token/route.ts:127-130, :236-277). Google ends the session at expireTime; the
  // browser's countdown, started at the connect, closes it first
  // (components/voice/VoiceShopOverlay.tsx:132-142).
  'Voice shop minutes, per session': {
    size: '5 minutes per session by default, set in `/admin/integrations`',
    countedIn:
      "the token's expiry: Google ends the session at most a minute after the configured minutes; the voice overlay's countdown closes it first",
    vercel: 'per voice session', trusted: 'per voice session', untrusted: 'per voice session',
  },
  // lib/voice/settings.ts:67, :122-123, :153-161, :257-266 (UTC date)
  'Voice shop minutes, per day': {
    size: '60 minutes per UTC day by default, set in `/admin/integrations`',
    vercel: 'whole shop', trusted: 'whole shop', untrusted: 'whole shop',
  },
  // lib/confirmation-tokens.ts:26-28, :44-48, :93-94. Owner: the cart cookie in
  // app/api/assistant/chat/route.ts:139, :205-212 and app/api/live/tool-dispatch/route.ts:53, :142-152;
  // the admin account in lib/ai/admin-chat-executor.ts:157-160 and app/api/admin/annotate/route.ts:157-164, :250-257
  'Orders and changes waiting for a confirmation click (storefront AI chat, voice shop, admin AI chat, in-place editing)': {
    size: '5 open at a time, each for up to 5 minutes',
    vercel: CONFIRM_OWNER, trusted: CONFIRM_OWNER, untrusted: CONFIRM_OWNER,
  },
  // lib/rate-limit.ts:188-191; app/[locale]/checkout/actions.ts:88-98. Engine #936 (024b207b):
  // orders.create checks the same placeOrderPerIpLimiter on ctx.ip before createOrder
  // (lib/tools/customer.ts:649-660), and ctx.ip is auditClientIp, null without proxy trust, so
  // the tool is not limited there either (app/api/assistant/chat/route.ts:144, :253-265;
  // app/api/live/tool-dispatch/route.ts:107, :215-227).
  'Placing an order (checkout, and `orders.create` in the storefront AI chat and the voice shop)': {
    size: '5 in a burst, then 1 every 2 minutes', vercel: IP, trusted: IP, untrusted: 'off',
  },
  // lib/cart-limits.ts:25; app/[locale]/cart/actions.ts:287
  'One cart line, checked again at checkout': {
    size: '999 of a product',
    vercel: 'per cart line', trusted: 'per cart line', untrusted: 'per cart line',
  },
  // plugins/reviews/api/submit.ts:38-41 (5, 5/3600), :48-51, :56-64, :138-143
  'Review submission': {
    size: '5 in a burst, then 5 an hour', vercel: IP, trusted: IP,
    untrusted: 'per product instead, in a bucket of the same size',
  },
  // lib/rate-limit.ts:148-151; app/api/admin/chat/route.ts:53, annotate/route.ts:70, magic/stream/route.ts:38
  'Admin AI chat (`/api/admin/chat`, in-place editing, the Magic builder)': {
    size: '30 in a burst, then 1 every 3 seconds',
    vercel: 'per admin account', trusted: 'per admin account', untrusted: 'per admin account',
  },
  // lib/ai/client.ts:321; lib/ai/admin-chat-executor.ts:68, :111-117; app/api/admin/chat/route.ts:94, :148
  'Tool calls the admin AI chat makes for one message': {
    size: '50 per message', vercel: 'per message', trusted: 'per message', untrusted: 'per message',
  },
  // lib/v0/client.ts:26, :110-112 (UTC date), :120-142, :174; app/api/admin/vibe/generate/route.ts:88-89,
  // app/admin/visual-builder/actions.ts:121, lib/magic/sources/v0.ts:32
  "Generations with v0 (the Vibe sandbox, the Visual builder, the Magic builder's v0 source)": {
    size: '800 per UTC day', vercel: 'whole shop', trusted: 'whole shop', untrusted: 'whole shop',
  },
  // lib/rate-limit.ts:241-244; app/api/account/export/route.ts:21
  'Customer data export (`/api/account/export`)': {
    size: '3 in a burst, then 1 every 10 minutes',
    vercel: 'per signed-in customer', trusted: 'per signed-in customer', untrusted: 'per signed-in customer',
  },
};

const page = readFileSync(PAGE, 'utf8');
const lines = page.split('\n');

/** The table under "## Every limit": its line range and its body rows. */
function limitTable() {
  const heading = lines.indexOf('## Every limit');
  const start = lines.findIndex((line, i) => i > heading && line.startsWith('|'));
  let end = start;
  while (end < lines.length && lines[end].startsWith('|')) end++;
  const cells = (line: string) =>
    line.slice(1, line.endsWith('|') ? -1 : undefined).split(' | ').map((c) => c.trim());
  const rows = lines.slice(start + 2, end).map(cells);
  return { heading, start, end, header: cells(lines[start]), rows };
}

/**
 * Lines outside the table, outside code blocks and outside the frontmatter.
 * "## Changed in" is prose like the rest, so the number guards scan it too: a
 * release note that names a limit's size ("got a ceiling of 50 a minute") is a
 * second copy of the table just the same. Only its full version tags are allowed.
 */
function proseLines(): string[] {
  const { start, end } = limitTable();
  const out: string[] = [];
  let inCode = false;
  let frontmatter = 0;
  lines.forEach((line, i) => {
    if (frontmatter < 2 && line === '---') {
      frontmatter++;
      return;
    }
    if (frontmatter < 2) return;
    if (/^\s*```/.test(line)) {
      inCode = !inCode;
      return;
    }
    if (!inCode && (i < start || i >= end)) out.push(line);
  });
  return out;
}

const n = String.raw`(?:\d+|one|two|three|four|five|six|ten|twenty|thirty|sixty)`;
const limitPhrase = new RegExp(
  [
    String.raw`\b${n} in a (?:burst|row)\b`,
    String.raw`\bthen ${n} (?:per|every|an?)\b`,
    String.raw`\b${n} requests?\b`,
    String.raw`\bevery ${n} (?:seconds?|minutes?|hours?)\b`,
    String.raw`\b${n} (?:per|an|a) (?:second|minute|hour|day|UTC day|chat session)\b`,
    String.raw`\b${n} (?:of a product|minutes per)\b`,
    String.raw`\b\d{2,} (?:messages|orders|calls|resets|reviews)\b`,
    String.raw`\bper ${n} (?:seconds?|minutes?|hours?)\b`,
    String.raw`\b(?:bucket|default) of ${n}\b`,
    // An engine literal quoted in inline code repeats the number just as well:
    // `refillRate: 1`, `capacity: 60`, `tokenBucket(1, "1 s", …)`, `X_LIMIT = 60`.
    String.raw`\b(?:refillRate|capacity)\s*[:=]\s*\d`,
    String.raw`\b(?:tokenBucket|slidingWindow|fixedWindow|createRateLimiter)\(\s*\d`,
    String.raw`\b[A-Z_]*LIMIT[A-Z_]*\s*=\s*\d`,
  ].join('|'),
  'i',
);

/**
 * An engine version, full (`v0.70.0`) or short (`v0.70`, `v1`). Not the product
 * v0 ("Generations with v0", also when a full stop or a file extension follows it:
 * "with v0.", `v0.ts`) and not a path segment (`/api/v1/tools`, `lib/v0/`). A `v0`
 * counts as a version only when a digit, or a dot and a digit, follows it.
 */
const VERSION = String.raw`(?<![\w/])v(?!0(?!\d|\.\d))\d+(?:\.\d+)*(?![\w/])`;
const FULL_VERSION = /\bv\d+\.\d+\.\d+\b/g;

const NOT_LIMITS = [
  'Next.js 16',
  '429',
  'the next 30 seconds',
  'VERCEL=1',
  '`true` or `1`',
  '`true` (or `1`)',
  'set to "true" or "1"',
];

/**
 * A number in digits: any digit (or ½, ²…) that does not sit inside a word such as
 * `IPv6`, glued to a unit or not (`10s`, `60m`, `5x`), whole or decimal (`5.0`,
 * `0.5`, `.5`); and a short version, which a full-version strip leaves behind.
 */
const DIGITS = new RegExp(String.raw`(?<!\w)\p{N}|${VERSION}`, 'u');

/** The lines that write a number in digits, after the numbers that are not limits are taken out. */
function digitOffenders(prose: string[]): string[] {
  const rest = (line: string) =>
    NOT_LIMITS.reduce((left, allowed) => left.split(allowed).join(''), line)
      .replace(FULL_VERSION, '')
      .replace(/^\s*\d+\.\s/, '');
  return prose.filter((line) => DIGITS.test(rest(line)));
}

// Spelled out, a number counts when a unit follows it: "sixty seconds", "three attempts".
// "one" is left out: "one message", "one bucket" name a single thing, and "one per
// second" is caught by the phrase list above.
const spelled = new RegExp(
  String.raw`\b(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)\s+` +
    String.raw`(?:seconds?|minutes?|hours?|days?|requests?|attempts?|messages?|calls?|units?|sessions?|orders?|generations?|resets?|reviews?)\b`,
  'i',
);

describe('the number guards themselves', () => {
  it('count a number in digits however it is written', () => {
    const limits = [
      'limited to 10s',
      'a 60m window',
      'up to 5x the burst',
      'a factor of 5.0',
      'refills 0.5 a second',
      'refills .5 a second',
      'refills ½ a second',
      'a burst of 60.',
      'see [60 a minute](#every-limit)',
      'the bucket holds `60`',
      'since v0.70 the chat is limited',
      'before v1 it was not',
    ];
    for (const line of limits) expect({ line, flagged: digitOffenders([line]).length }).toEqual({ line, flagged: 1 });
  });

  it('leave alone what only looks like a number', () => {
    const fine = [
      'Generations with v0',
      'Generations with v0.',
      'the builder in `v0.ts`',
      'calls to `/api/v1/tools/<name>`',
      '`DAILY_MESSAGE_LIMIT` in `lib/v0/client.ts`',
      'a valid IPv4 or IPv6 address',
      'The table describes engine v0.70.0.',
      '1. **Create an Upstash Database**',
      'answers `429 Too Many Requests`',
      "proxy.ts (Next.js 16's name for middleware)",
    ];
    expect(digitOffenders(fine)).toEqual([]);
  });

  it('count a number spelled out past sixty', () => {
    for (const line of ['ninety seconds', 'fifteen requests', 'seventy attempts']) {
      expect({ line, flagged: spelled.test(line) }).toEqual({ line, flagged: true });
    }
  });

  it('scan "Changed in" like the rest of the prose, its full version tags apart', () => {
    const changedIn = lines.indexOf('## Changed in');
    const notes = lines.slice(changedIn + 1).filter((line) => line.trim() !== '');
    expect(notes.length).toBeGreaterThan(0);
    for (const note of notes) expect(proseLines()).toContain(note);
    expect(digitOffenders(['- **v0.70.0:** the cart line got its ceiling.'])).toEqual([]);
    const sized = '- **v0.70.0:** the cart line got a ceiling of 50 requests.';
    expect(digitOffenders([sized])).toEqual([sized]);
    expect(limitPhrase.test(sized)).toBe(true);
  });

  it('find every engine version, full or short, and no product name or path', () => {
    const all = new RegExp(VERSION, 'g');
    expect('since v0.70, v1 and v0.70.0'.match(all)).toEqual(['v0.70', 'v1', 'v0.70.0']);
    expect('Generations with v0 at /api/v1/tools and lib/v0/client.ts'.match(all)).toBeNull();
    expect('Generations with v0. The `v0.ts` source, v0, and v0: too.'.match(all)).toBeNull();
    expect('since v0.7.'.match(all)).toEqual(['v0.7']);
  });
});

describe('the rate-limit page is one table of the engine limits', () => {
  const table = limitTable();

  it('has the table, with the three setups as columns', () => {
    expect(table.heading).toBeGreaterThan(0);
    expect(table.header).toEqual([
      'Limit',
      'Size',
      'Counted in',
      'On Vercel',
      'Self-hosted with `CARTWRIGHT_TRUST_PROXY_IP_HEADERS`',
      'Self-hosted without it',
    ]);
    for (const row of table.rows) expect(row).toHaveLength(6);
  });

  it('lists every engine limit, and nothing the engine does not have', () => {
    expect(table.rows.map((r) => r[0]).sort()).toEqual(Object.keys(ENGINE_V0_72_0).sort());
  });

  it("gives each limit the engine's size and keying", () => {
    for (const [name, size, countedIn, vercel, trusted, untrusted] of table.rows) {
      const engine = ENGINE_V0_72_0[name];
      const pinned = engine?.countedIn === undefined ? {} : { countedIn };
      expect({ name, size, ...pinned, vercel, trusted, untrusted }).toEqual({ name, ...engine });
    }
  });

  it('names each size exactly as many times on the page as there are rows with it', () => {
    const rowsWith = new Map<string, number>();
    for (const { size } of Object.values(ENGINE_V0_72_0)) {
      rowsWith.set(size, (rowsWith.get(size) ?? 0) + 1);
    }
    for (const [size, rows] of rowsWith) {
      expect({ size, onPage: page.split(size).length - 1 }).toEqual({ size, onPage: rows });
    }
  });

  it('repeats no limit number outside the table', () => {
    const offenders = proseLines().filter((line) => limitPhrase.test(line));
    expect(offenders).toEqual([]);
  });

  it('writes no number in digits outside the table, apart from a short list that are not limits', () => {
    // Phrase lists miss phrasings ("a burst of 60", "120 attempts", `q=60`), so
    // any number in digits is refused here. Full versions (dated by the test below)
    // and the numbers of an ordered list are not counted.
    expect(digitOffenders(proseLines())).toEqual([]);
    expect(proseLines().filter((line) => spelled.test(line))).toEqual([]);
  });

  it('says the voice overlay ends a voice session at its minutes, and Google cuts one that ignores it', () => {
    // Engine #933 (aae06e32): the browser's countdown closes the session at zero
    // (components/voice/VoiceShopOverlay.tsx:132-142). The token's expireTime is the mint
    // plus the minutes plus one minute of grace (app/api/live/token/route.ts:236-277), and
    // Google ends the session then. No engine route closes a running session itself.
    const sees = lines.indexOf('### What a client sees over a limit');
    const next = lines.findIndex((line, i) => i > sees && line.startsWith('## '));
    const bullets = lines
      .slice(sees, next)
      .filter((line) => line.startsWith("- **The voice shop's minutes per session:**"));
    expect(bullets).toHaveLength(1);
    expect(bullets[0]).toMatch(/\bthe voice overlay ends the session\b/);
    expect(bullets[0]).toMatch(/\bcut off by Google when the voice token expires\b/);
    expect(bullets[0]).not.toMatch(/\bserver (?:ends|cuts|closes|stops|terminates)\b/);
    expect(bullets[0]).not.toMatch(/\bdoes not cut\b/);
  });

  it('says an order through the chat or the voice shop is refused before it takes stock', () => {
    // Engine #936 (024b207b): orders.create returns { ok: false, code: "RATE_LIMITED" } with
    // "Try again in N seconds" before createOrder (lib/tools/customer.ts:649-660, the code at :191),
    // and both routes hand the tool result back to the model (app/api/assistant/chat/route.ts:253-290,
    // app/api/live/tool-dispatch/route.ts:208-245).
    const sees = lines.indexOf('### What a client sees over a limit');
    const next = lines.findIndex((line, i) => i > sees && line.startsWith('## '));
    const bullets = lines
      .slice(sees, next)
      .filter((line) => line.startsWith('- **An order through the storefront AI chat or the voice shop:**'));
    expect(bullets).toHaveLength(1);
    expect(bullets[0]).toContain('`orders.create`');
    expect(bullets[0]).toContain('`RATE_LIMITED`');
    expect(bullets[0]).toMatch(/\bbefore any stock is taken\b/);
  });

  it('does not promise self-hosted shops the limits without the proxy-trust variable', () => {
    const setup = lines.indexOf('## Setup');
    const next = lines.findIndex((line, i) => i > setup && line.startsWith('## '));
    const section = lines.slice(setup, next).join('\n');
    expect(section).toContain('On Vercel the limits work without any setup');
    expect(section).toContain('A self-hosted shop also needs `CARTWRIGHT_TRUST_PROXY_IP_HEADERS`');
  });

  it('names engine versions only in "Changed in", apart from the one line dating the table', () => {
    const changedIn = lines.indexOf('## Changed in');
    expect(changedIn).toBeGreaterThan(table.end);
    const before = lines.slice(0, changedIn).join('\n');
    expect(before.match(new RegExp(VERSION, 'g'))).toEqual(['v0.72.0']);
    expect(page).not.toMatch(/release after/i);
  });

  it('dates the table to the newest release in "Changed in", and an unreleased entry only to fixes after it', () => {
    // Engine v0.71.0 (0de55aee) shipped #933, #935 and #936, which this page had listed as
    // "Unreleased, on the engine's main since v0.70.0" while create-cartwright already
    // scaffolded v0.71.0. When a tag ships the fixes, the dating line and the entry move together.
    const dating = lines.filter((line) => line.startsWith('The table describes engine '));
    expect(dating).toHaveLength(1);
    const dated = dating[0].match(FULL_VERSION);
    expect(dated).toHaveLength(1);
    const changedIn = lines.indexOf('## Changed in');
    const next = lines.findIndex((line, i) => i > changedIn && line.startsWith('## '));
    const labels = lines
      .slice(changedIn, next === -1 ? undefined : next)
      .filter((line) => line.startsWith('- **'))
      .map((line) => /^- \*\*(.+?):\*\*/.exec(line)?.[1] ?? line);
    const released = labels.filter((label) => /^v\d+\.\d+\.\d+$/.test(label));
    expect(released.at(-1)).toBe(dated![0]);
    const unreleased = labels.filter((label) => !released.includes(label));
    for (const label of unreleased) {
      expect(label).toBe(`Unreleased, on the engine's \`main\` since ${dated![0]}`);
    }
    expect(unreleased.length > 0).toBe(/engine's `main`/.test(dating[0]));
  });
});
