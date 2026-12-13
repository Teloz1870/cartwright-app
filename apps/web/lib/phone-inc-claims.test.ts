import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The Phone.inc pages describe the scaffold the engine ships, not the one it
 * was meant to become.
 *
 * Until 2026-11-28 the docs page said the webhook was "signature-verified" with
 * an HMAC over `phoneIncWebhookSecret`, idempotent on `event_id`, and wrote
 * `PhoneCall` / `PhoneVoicemail` rows matched to customers via libphonenumber;
 * that the IVR editor saved to `PhoneIvrConfig`; that `/admin/telefon` had
 * three tabs and `/api/phone/*` returned 503 when off. On engine v0.68.0
 * (13cccb35) none of that exists:
 *   - prisma/schema.prisma has no Phone* model; IntegrationSettings has only
 *     phoneIncWorkspaceId + phoneIncApiKey (:1043-1044)
 *   - plugins/phone-widget/admin/TelefonDashboard.tsx: two tabs, sample rows
 *   - plugins/phone-widget/api/admin.ts: the IVR save logs and stores nothing
 *   - plugins/phone-widget/api/token.ts: `phone_inc_mock_…`, no session check
 *   - plugins/phone-widget/api/webhook.ts + lib/verify-webhook.ts: stores
 *     nothing; on v0.68.0 an optional shared secret from env PHONE_INC_WEBHOOK_SECRET
 *
 * Engine v0.69.0 (1e695dc0, create-cartwright's DEFAULT_REF since app #477)
 * changed the webhook and the flag gates, and the page follows it:
 *   - #815 plugins/phone-widget/lib/verify-webhook.ts: Phone.inc's own
 *     signature, `v1=` HMAC-SHA256 over `<timestamp>.<raw body>` with
 *     X-Phone-Inc-Timestamp at most 300 s away; webhook.ts answers 404 with
 *     `phoneWidget` off, 503 without PHONE_INC_WEBHOOK_SECRET, 413 over 1 MiB,
 *     401 unsigned, 400 for a body that is not a JSON object; `?token=` still
 *     passes, deprecated, with a warning (hasLegacyUrlToken)
 *   - #799 webhook.ts: logs the event name only (`loggableEventName`), never
 *     the `data` object
 *   - #831 TelefonAdminPage.tsx, api/admin.ts, api/token.ts: 404 with the flag
 *     off; lib/admin/nav.ts hides "Telephony"; app/admin/setup/actions.ts
 *     encrypts phoneIncApiKey (encryptSecret, lib/secret-encryption.ts)
 * So the guard is a real signature now: the page must name it, and neither the
 * page nor the integrations card may still describe the shared-secret compare
 * or the old log line. The changelog is history and keeps what each release said.
 */
const WEB = join(__dirname, '..');
const read = (rel: string) => readFileSync(join(WEB, rel), 'utf8');

const PAGE = 'content/docs/features/phone-inc-telephony.mdx';
const INTEGRATIONS = 'app/(home)/integrations/page.tsx';

/** The Phone.inc fields IntegrationSettings has on engine v0.68.0 and v0.69.0 (prisma/schema.prisma:1050-1051). */
const ENGINE_PHONE_FIELDS = ['phoneIncWorkspaceId', 'phoneIncApiKey'];

/** Models the engine does not have: naming one anywhere is an invented feature. */
const INVENTED_MODELS = /\bPhone(?:Call|Voicemail|IvrConfig)\b/g;

/** What the old page promised and the engine does not do. */
const OVERCLAIMS: [string, RegExp][] = [
  ['idempotency key', /\bevent_id\b|\bevent_ts\b/],
  ['customer matching', /libphonenumber|Customer\.phone|\/admin\/customers\//],
  ['three admin tabs', /three tabs/i],
  // v0.69.0 answers 503 while no signing secret is set; with the flag off it is a 404.
  ['a 503 when off', /\b503\b[^.\n|]*\b(?:off|disabled)\b/i],
  ['"✓ wired" rows', /✓ wired/],
  ['voicemail transcription', /voicemail transcription|transcribed voicemails/i],
];

/**
 * What the page said about the webhook on v0.68.0 and is false on v0.69.0: a
 * guard that lets everything through without a secret, a secret compared as it
 * is, the whole `data` object in the log, and routes that stay up with the flag
 * off. `phoneIncWebhookSecret` was never a field.
 */
const STALE_WEBHOOK_CLAIMS: [string, RegExp][] = [
  ['no secret lets every request in', /accepts every request/i],
  ['the secret compared as it is', /compared as it is|not a signature computed over the request body/i],
  ['the data object in the server log', /writes the event name and its `data` object/],
  ['the routes up with the flag off', /stay reachable with the flag off/i],
  ['an invented settings field', /phoneIncWebhookSecret/],
];

function phoneCard(src: string): string {
  const m = /\{\s*brand: 'phone-inc',[\s\S]*?\n\s*\},/.exec(src);
  if (!m) throw new Error(`${INTEGRATIONS} no longer has a 'phone-inc' card`);
  return m[0];
}

function surfaces(): string[] {
  const found: string[] = [];
  const skip = new Set(['node_modules', '.next', '.source', 'changelog']);
  const walk = (rel: string) => {
    for (const entry of readdirSync(join(WEB, rel), { withFileTypes: true })) {
      if (skip.has(entry.name)) continue;
      const child = `${rel}/${entry.name}`;
      if (entry.isDirectory()) walk(child);
      else if (/\.(?:ts|tsx|md|mdx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
        found.push(child);
      }
    }
  };
  for (const dir of ['app', 'components', 'content', 'lib']) walk(dir);
  return found;
}

describe('Phone.inc claims match the engine scaffold', () => {
  const page = read(PAGE);
  const card = phoneCard(read(INTEGRATIONS));

  it('names no Phone.inc model the engine does not have, on any page', () => {
    const files = surfaces();
    expect(files).toContain(PAGE);
    const offenders: string[] = [];
    for (const rel of files) {
      for (const m of read(rel).matchAll(INVENTED_MODELS)) offenders.push(`${rel}: ${m[0]}`);
    }
    expect(offenders).toEqual([]);
  });

  it('names only the IntegrationSettings fields the engine has, on the page and the card', () => {
    const named = new Set([...`${page}\n${card}`.matchAll(/\bphoneInc[A-Z]\w*/g)].map((m) => m[0]));
    expect([...named].filter((f) => !ENGINE_PHONE_FIELDS.includes(f))).toEqual([]);
    for (const field of ENGINE_PHONE_FIELDS) expect(page).toContain(field);
  });

  it.each(OVERCLAIMS)('does not promise %s', (_what, claim) => {
    expect(page).not.toMatch(claim);
    expect(card).not.toMatch(claim);
  });

  it('describes the webhook guard as the Phone.inc signature it is, on the page and the card', () => {
    // verify-webhook.ts: SIGNATURE = /^v1=[0-9a-f]{64}$/, HMAC-SHA256 over `${timestamp}.` + raw body,
    // SIGNATURE_TOLERANCE_SECONDS = 300; webhook.ts: 503 without a secret, ?token= deprecated.
    expect(page).toMatch(/the HMAC-SHA256 of `<timestamp>\.<raw body>`, keyed with the subscription's signing secret/);
    expect(page).toContain('`X-Phone-Inc-Signature` carries `v1=` and 64 lowercase hex characters');
    expect(page).toMatch(/`X-Phone-Inc-Timestamp`[^\n]*more than 300 seconds from the server's clock/);
    expect(page).toMatch(/While `PHONE_INC_WEBHOOK_SECRET` is unset or blank it answers `503`/);
    expect(page).toMatch(/`\?token=`[^\n]*It is deprecated/);
    expect(card).toMatch(/verifies the signature Phone\.inc sends/);
  });

  it.each(STALE_WEBHOOK_CLAIMS)('no longer says %s, on the page or the card', (_what, claim) => {
    expect(page).not.toMatch(claim);
    expect(card).not.toMatch(claim);
  });

  it('logs only the event name, and every phone route answers 404 with the flag off (v0.69.0)', () => {
    // webhook.ts loggableEventName (#799); TelefonAdminPage.tsx, api/admin.ts, api/token.ts (#831).
    expect(page).toMatch(/The server log gets the event name only/);
    expect(page).toContain('`(not a Phone.inc event)`');
    expect(page).toMatch(/`\/admin\/telefon`, `\/api\/admin\/phone`, `\/api\/phone\/token` and `\/api\/phone\/webhook` then answer `404`/);
  });

  it('describes engine v0.69.0, and no older release as the current one', () => {
    expect(page).toContain('This page describes what engine **v0.69.0** ships.');
    expect(page).not.toMatch(/v0\.68\.0/);
  });

  it('says the flag is off by default and that the backend is a scaffold', () => {
    expect(page).toMatch(/`phoneWidget` flag \(runtime, \*\*off by default\*\*\)/);
    expect(page).toMatch(/stores nothing/);
    expect(card).toMatch(/scaffold/);
  });
});
