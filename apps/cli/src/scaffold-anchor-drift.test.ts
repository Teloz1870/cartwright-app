import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { DEFAULT_REF } from "./refs";
import { MODERN_WEB_MD } from "./inject";
import {
  AGENT_RULES_SECTION,
  DEV_AGENT_SCRIPT,
  DEV_URL_FILE,
  SITE_PROFILE_CALLOUT,
} from "./next-steps";
import { LIGHT_EXCLUDED_PATHS, LIGHT_KEPT_DESIGNS, LIGHT_PRUNED_DESIGNS } from "./profile-light";
import {
  SITE_PRUNED_SCRIPTS_FALLBACK,
  SITE_PRUNED_ZONES,
  computeMaterializationPlan,
  pruneDeadScriptReferences,
  resolveProfileModules,
  rewritePackageJsonForSite,
  sitePrunedScriptsFor,
  type ScaffoldManifest,
} from "./materializer";
import {
  ENGINE_DOMAINS,
  patchAIStylistButtonContent,
  patchBrandConfigContent,
  patchBrandConfigSameAs,
  patchBrandConfigLegalName,
  patchBrandConfigForEnglishFirst,
  patchBrandConfigGithubUrl,
  patchFooterGithubUrlGate,
  patchLogoForScaffold,
  type PatchResult,
} from "./scaffold";

/**
 * The scaffolder rewrites the engine template with ~20 string/regex anchors.
 * Every anchor is a promise about source code living in ANOTHER repo at a ref
 * this file does not control — `bump-template-ref.yml` moves DEFAULT_REF on its
 * own schedule. Nothing tested those anchors against a real template, so a bump
 * could (and did) break several at once, in silence.
 *
 * Measured failure this gate exists for: the v0.51.1 → v0.54.0 bump (PR #328,
 * released as 2.9.1) broke `patchBrandConfigGithubUrl`. Its anchor required the
 * bare profile URL, the engine had moved to a repo path, and the fallback branch
 * treated "not Teloz" as "the customer already edited it" — so every scaffold
 * published a footer "GitHub Profile" link pointing at OUR repo, with no warning.
 *
 * Two lessons are baked into the shape of this file:
 *
 *  1. **Assert OUTCOMES, not the absence of warnings.** The bug above emitted
 *     zero warnings. A "nothing warned" gate would have been green through it.
 *     Each case therefore states what must be TRUE of the patched output.
 *  2. **A skipped gate is a silent pass.** In CI a fetch failure FAILS. A 404
 *     fails everywhere: GitHub answering "no such tag" is not being offline.
 *     A local run with no answer at all reads the anchors' files at the tag from
 *     the engine checkout `$CARTWRIGHT_ENGINE_DIR` names (`git show <ref>:<path>`)
 *     and runs every case against them. Only with no such checkout may it skip,
 *     and the skip names its reason in the reporter and on stderr.
 */

const TEMPLATE_REPO = "Teloz1870/cartwright-template";
const RAW = `https://raw.githubusercontent.com/${TEMPLATE_REPO}/${DEFAULT_REF}`;
const NET_TIMEOUT_MS = 30_000;
/** Opt-in, local only: an engine checkout whose tags answer "does DEFAULT_REF exist?" offline. */
const ENGINE_DIR_ENV = "CARTWRIGHT_ENGINE_DIR";

/** Files the anchors below read. Fetched once. */
const NEEDED = [
  "brand.config.ts",
  "components/AIStylistButton.tsx",
  "components/Footer.tsx",
  // The agent block in "Next steps" (next-steps.ts) names these.
  "package.json",
  "scripts/dev-agent.mjs",
  "AGENTS.md",
  ".claude/CLAUDE.md",
  "scaffold/manifest.json",
  // Registers every design pack; light's kept + pruned lists must name each one.
  "designs/index.ts",
] as const;

type NeededFile = (typeof NEEDED)[number];

/**
 * Why the template could not be read. The two kinds are NOT alike:
 *  - `answered`: GitHub answered, and the answer is "not here" (404) or an empty
 *    body. The network worked; DEFAULT_REF names a tag that does not exist, or a
 *    file the anchors read is gone at that tag. That is drift, on any machine.
 *  - `unreachable`: no usable answer (DNS, offline, a 5xx/429). Nothing is known.
 * The old gate treated both as "offline" and skipped outside CI, so a local run
 * with DEFAULT_REF at a tag that does not exist was green.
 */
type FetchFailure = { kind: "answered" | "unreachable"; detail: string };

/** What `git tag --list` in `$CARTWRIGHT_ENGINE_DIR` says about DEFAULT_REF. */
type EngineTag = "present" | "absent" | "unknown";

/**
 * What an offline local run learned from `$CARTWRIGHT_ENGINE_DIR`. The mirror
 * is an rsync of the engine minus secrets and private workflows, so every
 * NEEDED file at the engine's tag is the template's file at that tag:
 *  - `read`:    every NEEDED file came out of the tag's git objects;
 *  - `absent`:  the checkout has no such tag;
 *  - `missing`: the tag is there, a file the anchors read is not — drift;
 *  - `unknown`: no checkout named, or git could not answer.
 */
type EngineRead =
  | { state: "read"; files: Map<NeededFile, string> }
  | { state: "absent" }
  | { state: "missing"; detail: string }
  | { state: "unknown"; detail: string };

/** The part of an `EngineRead` the verdict needs: the files stay out of the pure rule. */
type EngineEvidence = Exclude<EngineRead, { state: "read" }> | { state: "read" };

type GateVerdict =
  | { action: "run"; note?: string }
  | { action: "fail"; message: string }
  | { action: "skip"; message: string };

/**
 * The one rule for whether the anchor cases run, fail or skip. Pure, so the
 * rule itself is pinned below — a skip is only ever "unreachable, not CI, and
 * no engine checkout that could answer", and it always names why.
 */
function anchorGateVerdict(input: {
  failure: FetchFailure | null;
  ci: boolean;
  engine: EngineEvidence;
  ref: string;
}): GateVerdict {
  const { failure, ci, engine, ref } = input;
  if (!failure) return { action: "run" };
  const where = `${TEMPLATE_REPO}@${ref}`;
  if (failure.kind === "answered") {
    return {
      action: "fail",
      message:
        `anchor-drift gate: GitHub answered for ${where}, and the answer is not the template: ` +
        `${failure.detail}. Either DEFAULT_REF names a tag that does not exist, or a file the ` +
        `anchors read is gone at that tag. This fails locally as well as in CI.`,
    };
  }
  if (ci) {
    return {
      action: "fail",
      message:
        `anchor-drift gate could not reach ${where}. ` +
        `In CI this is a failure, never a skip — an unrun drift gate is a silent pass. ` +
        `Cause: ${failure.detail}`,
    };
  }
  if (engine.state === "absent") {
    return {
      action: "fail",
      message:
        `anchor-drift gate: offline (${failure.detail}), and the engine checkout in ` +
        `$${ENGINE_DIR_ENV} has no tag ${ref}. DEFAULT_REF names a tag that does not exist — ` +
        `or that checkout is stale: run \`git fetch --tags\` there.`,
    };
  }
  if (engine.state === "missing") {
    return {
      action: "fail",
      message:
        `anchor-drift gate: offline (${failure.detail}); tag ${ref} is in $${ENGINE_DIR_ENV}, ` +
        `but a file the anchors read is not at it: ${engine.detail}. That is drift, not an outage.`,
    };
  }
  if (engine.state === "read") {
    return {
      action: "run",
      note:
        `anchor-drift: offline (${failure.detail}) — anchors checked against \`git show ${ref}:<path>\` ` +
        `in $${ENGINE_DIR_ENV}, the engine tag the template mirrors`,
    };
  }
  return {
    action: "skip",
    message:
      `anchor-drift SKIPPED (offline, not CI): ${failure.detail} — tag ${ref} and the anchors ` +
      `are unverified: ${engine.detail}`,
  };
}

/**
 * The environment every git call in this file runs with: the caller's, minus
 * every `GIT_*` variable. A git hook exports `GIT_DIR` (absolute in a worktree)
 * and `GIT_INDEX_FILE`, and git honours them over `-C <dir>` — so without this a
 * run from a pre-commit hook read the caller's repo instead of `<dir>`, and the
 * fixture below committed into it (and re-entered the hook). Measured 2026-12-19.
 */
function isolatedGitEnv(): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
}

/** Reads the tag from a local engine checkout; never touches the network. */
function engineTagState(dir: string | undefined, ref: string): EngineTag {
  if (!dir) return "unknown";
  const res = spawnSync("git", ["-C", dir, "tag", "--list", ref], {
    encoding: "utf8",
    env: isolatedGitEnv(),
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (res.status !== 0) return "unknown"; // not a git repo, git missing, …
  const tags = res.stdout.split("\n").map((t) => t.trim()).filter(Boolean);
  return tags.includes(ref) ? "present" : "absent";
}

/**
 * Reads every NEEDED file at tag `ref` out of a local engine checkout's git
 * objects (`git show refs/tags/<ref>:<path>`) — never its working tree, never
 * HEAD, never the network. Before this, an offline run with the tag present
 * skipped: it knew the tag existed and nothing about the anchors.
 */
function readEngineAt(dir: string | undefined, ref: string): EngineRead {
  if (!dir) {
    return { state: "unknown", detail: `set $${ENGINE_DIR_ENV} to an engine checkout to check them without network` };
  }
  const tag = engineTagState(dir, ref);
  if (tag === "absent") return { state: "absent" };
  if (tag === "unknown") return { state: "unknown", detail: `$${ENGINE_DIR_ENV}=${dir} is not a git checkout git can read` };
  const read = new Map<NeededFile, string>();
  for (const path of NEEDED) {
    const res = spawnSync("git", ["-C", dir, "show", "--no-textconv", `refs/tags/${ref}:${path}`], {
      encoding: "utf8",
      // LC_ALL=C: the "not in that tree" check below reads git's own words.
      env: { ...isolatedGitEnv(), LC_ALL: "C" },
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
    if (res.status !== 0) {
      const err = (res.stderr ?? "").trim() || String(res.error ?? `exit ${res.status}`);
      const detail = `git show ${ref}:${path}: ${err}`;
      return /does not exist in|exists on disk, but not in/.test(err)
        ? { state: "missing", detail }
        : { state: "unknown", detail };
    }
    // Same rule as an empty HTTP body: an empty file would make every anchor vacuously pass.
    if (res.stdout.trim().length === 0) return { state: "missing", detail: `${ref}:${path} is empty` };
    read.set(path, res.stdout);
  }
  return { state: "read", files: read };
}

const files = new Map<NeededFile, string>();
let fetchFailure: FetchFailure | null = null;
let verdict: GateVerdict = { action: "run" };

/** Fetches one file into `files`, or says why it could not. */
async function fetchNeeded(path: NeededFile): Promise<FetchFailure | null> {
  let res: Response;
  try {
    res = await fetch(`${RAW}/${path}`);
  } catch (err) {
    return { kind: "unreachable", detail: `GET ${path}: ${String(err)}` };
  }
  // 404 is GitHub saying the ref or the path is not there — an answer, not an outage.
  if (res.status === 404) {
    return { kind: "answered", detail: `GET ${path} @ ${DEFAULT_REF} → HTTP 404` };
  }
  if (!res.ok) {
    return { kind: "unreachable", detail: `GET ${path} @ ${DEFAULT_REF} → HTTP ${res.status}` };
  }
  let body: string;
  try {
    body = await res.text();
  } catch (err) {
    return { kind: "unreachable", detail: `GET ${path} @ ${DEFAULT_REF}: body: ${String(err)}` };
  }
  // A truncated/empty body would make every assertion below vacuously
  // "not the Teloz value" — the exact false-green this gate is for.
  if (body.trim().length === 0) {
    return { kind: "answered", detail: `GET ${path} @ ${DEFAULT_REF} → empty body` };
  }
  files.set(path, body);
  return null;
}

/**
 * Fetches the template, decides the verdict, and — offline with an engine
 * checkout that has the tag — swaps in the tag's files, so the anchor cases
 * below run against them instead of skipping. Parameterised so the wiring is
 * pinned below, not only the pure rule.
 */
async function resolveGate(env: {
  ci: boolean;
  engineDir: string | undefined;
  log: (line: string) => void;
}): Promise<void> {
  const failures = (await Promise.all(NEEDED.map(fetchNeeded))).filter(
    (f): f is FetchFailure => f !== null,
  );
  // One definitive answer outweighs any number of outages.
  fetchFailure = failures.find((f) => f.kind === "answered") ?? failures[0] ?? null;
  // Only consulted offline and outside CI, so CI never spawns git for it.
  const engine: EngineRead =
    fetchFailure?.kind === "unreachable" && !env.ci
      ? readEngineAt(env.engineDir, DEFAULT_REF)
      : { state: "unknown", detail: "not consulted" };
  verdict = anchorGateVerdict({
    failure: fetchFailure,
    ci: env.ci,
    engine: engine.state === "read" ? { state: "read" } : engine,
    ref: DEFAULT_REF,
  });
  if (verdict.action === "run" && engine.state === "read") {
    // One source for every case: never half template, half engine.
    files.clear();
    for (const [path, src] of engine.files) files.set(path, src);
  }
  // Once, on stderr, where a green run still shows it.
  if (verdict.action === "skip") env.log(`\n[${verdict.message}]\n\n`);
  if (verdict.action === "run" && verdict.note) env.log(`\n[${verdict.note}]\n\n`);
}

beforeAll(
  () =>
    resolveGate({
      ci: Boolean(process.env.CI),
      engineDir: process.env[ENGINE_DIR_ENV],
      log: (line) => process.stderr.write(line),
    }),
  NET_TIMEOUT_MS,
);

/**
 * Returns the file, or fails/skips per `anchorGateVerdict`. Never returns "" —
 * an empty string would let the assertions pass without reading anything.
 */
function templateFile(ctx: { skip: (note?: string) => never }, path: NeededFile): string {
  if (verdict.action === "fail") throw new Error(verdict.message);
  if (verdict.action === "skip") ctx.skip(verdict.message);
  const src = files.get(path);
  if (!src) throw new Error(`missing fetched file ${path}`);
  return src;
}

/**
 * The packs designs/index.ts registers: every value import from a folder beside
 * it (`import { xDesign } from "./<slug>";` today), in whatever shape it is
 * written — wrapped over lines, aliased, single-quoted, `/index` — so a pack
 * cannot hide from the check by its formatting. `import type` is not a pack.
 */
function registeredDesignPacks(indexSrc: string): string[] {
  return [...indexSrc.matchAll(/^import\s+(?!type\s)[^;]*?\bfrom\s*["']\.\/([a-z0-9-]+)(?:\/index)?(?:\.js)?["']/gm)].map((m) => m[1]);
}

/** Fails with the patcher's own warnings attached, so drift reads as drift. */
function expectNoWarnings(label: string, result: PatchResult): void {
  expect(result.warnings, `${label} warned against ${DEFAULT_REF}`).toEqual([]);
}

describe(`scaffold anchors vs the real template @ ${DEFAULT_REF}`, () => {
  it("neutralises footer.githubUrl — a scaffold must never link to our repo", (ctx) => {
    const src = templateFile(ctx, "brand.config.ts");

    // Guard against a vacuous pass: prove the input really does carry a Teloz
    // URL, so the assertion below is exercised rather than trivially true.
    expect(src, "template no longer ships a Teloz githubUrl at all").toMatch(
      /githubUrl:\s*"https:\/\/github\.com\/Teloz1870/,
    );

    const result = patchBrandConfigGithubUrl(src);
    expectNoWarnings("patchBrandConfigGithubUrl", result);
    expect(result.src).toMatch(/githubUrl:\s*""/);
    expect(result.src).not.toMatch(/githubUrl:\s*"https:\/\/github\.com\/Teloz1870/);
  });

  it("gates the footer GitHub block so the emptied URL renders nothing", (ctx) => {
    const src = templateFile(ctx, "components/Footer.tsx");
    const result = patchFooterGithubUrlGate(src);
    expectNoWarnings("patchFooterGithubUrlGate", result);
    // v0.69.1+ gates the link in the engine (footerGithubHref); older refs get the CLI's gate.
    if (/footerGithubHref\(/.test(src)) {
      expect(result.src).toBe(src);
      expect(src).toMatch(/\{\s*githubHref\s*&&\s*\(/);
    } else {
      expect(result.src).toContain("{brand.footer.githubUrl && (");
    }
  });

  it("swaps the Teloz logo mark and leaves a Cartwright favicon palette", (ctx) => {
    const src = templateFile(ctx, "brand.config.ts");
    const result = patchLogoForScaffold(src);
    expectNoWarnings("patchLogoForScaffold", result);

    // The Teloz stacked-layers mark must not survive into a customer scaffold.
    expect(result.src).not.toContain("M12 2L2 7l10 5 10-5-10-5z");
    expect(result.src).toContain("M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z");

    const bg = result.src.match(/faviconBg:\s*["']([^"']+)["']/)?.[1];
    const fg = result.src.match(/faviconFg:\s*["']([^"']+)["']/)?.[1];
    // Legacy Teloz navy must never be what a scaffold ships.
    expect([bg, fg]).not.toEqual(["#1e3f5a", "#f4efe6"]);
    expect(
      [
        ["#c33f16", "#ffffff"],
        ["#18181b", "#fafafa"],
      ].some(([b, f]) => b === bg && f === fg),
      `favicon palette ${bg}/${fg} is not a known Cartwright pair`,
    ).toBe(true);
  });

  it("empties company.sameAs — no scaffold may assert it is Cartwright in JSON-LD", (ctx) => {
    const src = templateFile(ctx, "brand.config.ts");
    expect(src, "template no longer ships a sameAs list").toMatch(/sameAs:\s*\[/);

    const result = patchBrandConfigSameAs(src);
    expectNoWarnings("patchBrandConfigSameAs", result);
    const after = result.src.match(/sameAs:\s*\[([\s\S]*?)\]/)?.[1] ?? "";
    expect(after.trim()).toBe("");
  });

  it("sets company.legalName to the store name — no scaffold may call itself Cartwright", (ctx) => {
    const src = templateFile(ctx, "brand.config.ts");
    expect(src, "template no longer ships a legalName field").toMatch(/\blegalName\s*:\s*["']/);

    const result = patchBrandConfigLegalName(src, "Anchor Test Shop");
    expectNoWarnings("patchBrandConfigLegalName", result);
    expect(result.src).toMatch(/\blegalName\s*:\s*["']Anchor Test Shop["']/);
    expect(result.src).not.toMatch(/\blegalName\s*:\s*["'](Cartwright|Teloz ApS)["']/);
  });

  it("leaves no engine domain in any identity field", (ctx) => {
    const src = templateFile(ctx, "brand.config.ts");

    // Vacuity guard: the engine really does brand itself in this file.
    expect(
      ENGINE_DOMAINS.some((d) => src.includes(d)),
      "template carries none of the known engine domains — has it rebranded again?",
    ).toBe(true);

    const out = patchBrandConfigContent(src, "my-shop");
    for (const domain of ENGINE_DOMAINS) {
      // Identity FIELDS must be clean. Comments may still mention us.
      const leaked = out
        .split("\n")
        .filter((l) => {
          const t = l.trimStart();
          if (t.startsWith("*") || t.startsWith("//") || t.startsWith("/*")) return false;
          return new RegExp(`"[^"]*${domain.replace(".", "\\.")}`).test(l);
        });
      expect(leaked, `${domain} still in scaffold identity fields`).toEqual([]);
    }
  });

  it("forces the scaffold to be born en-only", (ctx) => {
    const src = templateFile(ctx, "brand.config.ts");
    const result = patchBrandConfigForEnglishFirst(src, "Test Shop");
    expectNoWarnings("patchBrandConfigForEnglishFirst", result);
    expect(result.src).toMatch(/locales:\s*\["en"\]\s*as const/);
    expect(result.src).toMatch(/defaultLocale:\s*"en"/);
  });

  it("leaves no hardcoded Danish AI-assistant labels in the button", (ctx) => {
    const src = templateFile(ctx, "components/AIStylistButton.tsx");
    const result = patchAIStylistButtonContent(src);

    // From v0.52.0 the engine fixed this upstream via tSf()/messages, so the
    // anchors miss BY DESIGN and the patch must stay quiet. Below that ref the
    // anchors must still hit. Either way the outcome is the same and it is the
    // outcome — not the anchor — that this asserts.
    expectNoWarnings("patchAIStylistButtonContent", result);
    expect(result.src).not.toContain('"AI Konsulent"');
    expect(result.src).not.toContain('"Spørg AI Konsulenten"');
  });

  it("names in MODERN_WEB.md only brand.features flags the template has", (ctx) => {
    const src = templateFile(ctx, "brand.config.ts");
    // The doc names a flag two ways: `brand.features.reviews` in a table, and
    // `reviews: true` in the "Turning features on" list.
    const named = new Set(
      [...MODERN_WEB_MD.matchAll(/brand\.features\.(\w+)|`(\w+): true`/g)].map(
        (m) => m[1] ?? m[2],
      ),
    );
    // Vacuity guard: an extraction that finds nothing would pass trivially.
    expect(named.size, "MODERN_WEB.md names no flags at all").toBeGreaterThan(3);
    const missing = [...named].filter(
      (flag) => !new RegExp(`^\\s*${flag}\\s*:`, "m").test(src),
    );
    expect(missing, `flags MODERN_WEB.md names that ${DEFAULT_REF} does not have`).toEqual([]);
  });

  it("ships what the agent block in Next steps tells agents to use, in every profile", (ctx) => {
    const pkg = JSON.parse(templateFile(ctx, "package.json")) as {
      scripts?: Record<string, string>;
    };
    const command = pkg.scripts?.[DEV_AGENT_SCRIPT];
    expect(command, `${DEFAULT_REF} has no "${DEV_AGENT_SCRIPT}" script`).toBe(
      "node scripts/dev-agent.mjs",
    );
    expect(templateFile(ctx, "scripts/dev-agent.mjs")).toContain(`"dev-url"`);

    // No profile may remove it: not the engine-only ledger, not the light prune
    // list, and not the site materializer — which removes paths (module claims,
    // static seam variants, its own zones, sitePrunedScripts) AND script keys
    // (its own hand-kept SITE_PRUNED_SCRIPT_KEYS, then every script whose file
    // is gone). The site half replays that pipeline on the real template.
    const manifestSrc = templateFile(ctx, "scaffold/manifest.json");
    expect(manifestSrc, "the manifest names dev-agent.mjs — some profile drops it").not.toContain(
      "scripts/dev-agent.mjs",
    );
    // A pruned path removes itself and, when it is a directory, all below it.
    const under = (rel: string, pruned: string) => {
      const dir = pruned.replace(/\/+$/, "");
      return rel === dir || rel.startsWith(`${dir}/`);
    };
    const covers = (pruned: string) => under("scripts/dev-agent.mjs", pruned);
    expect(LIGHT_EXCLUDED_PATHS.filter(covers)).toEqual([]);

    const manifest = JSON.parse(manifestSrc) as ScaffoldManifest;
    const plan = computeMaterializationPlan(
      manifest,
      resolveProfileModules(manifest, "site").included,
    );
    const siteRemoved = [
      ...plan.deletePaths,
      ...plan.staticCleanup,
      ...SITE_PRUNED_ZONES,
      ...sitePrunedScriptsFor(manifest),
      ...SITE_PRUNED_SCRIPTS_FALLBACK,
    ];
    expect(siteRemoved.filter(covers), "--profile site deletes dev-agent.mjs").toEqual([]);
    const sitePkg = pruneDeadScriptReferences(
      rewritePackageJsonForSite(templateFile(ctx, "package.json")).src,
      (rel) => !siteRemoved.some((pruned) => under(rel, pruned)),
    ).src;
    expect(
      (JSON.parse(sitePkg) as { scripts?: Record<string, string> }).scripts?.[DEV_AGENT_SCRIPT],
      `--profile site drops the "${DEV_AGENT_SCRIPT}" script the agent block names`,
    ).toBe("node scripts/dev-agent.mjs");

    for (const rules of ["AGENTS.md", ".claude/CLAUDE.md"] as const) {
      const src = templateFile(ctx, rules);
      expect(src, `${rules} has no "${AGENT_RULES_SECTION}" heading`).toMatch(
        new RegExp(`^#+ ${AGENT_RULES_SECTION.replace(/[()]/g, "\\$&")}$`, "m"),
      );
      expect(src).toContain(DEV_URL_FILE);
      expect(src).toContain(`pnpm ${DEV_AGENT_SCRIPT}`);
    }
  });

  it("carries the site callouts the site agent block points at, in a file the site profile keeps", (ctx) => {
    const src = templateFile(ctx, ".claude/CLAUDE.md");
    // The block names the callouts by their bold label; backticks are markup.
    const callouts = src
      .split("\n")
      .filter((l) => l.startsWith("> **"))
      .map((l) => l.slice(4, l.indexOf("**", 4)).replaceAll("`", ""))
      .filter((label) => label === SITE_PROFILE_CALLOUT);
    expect(callouts.length, `.claude/CLAUDE.md has no "${SITE_PROFILE_CALLOUT}" callout`).toBeGreaterThan(0);
    // The old sentence said the FIRST line named the missing sections; it is the title.
    expect(src.split("\n")[0]).not.toContain("profile site");

    const manifest = JSON.parse(templateFile(ctx, "scaffold/manifest.json")) as ScaffoldManifest;
    const plan = computeMaterializationPlan(manifest, resolveProfileModules(manifest, "site").included);
    const siteRemoved = [
      ...plan.deletePaths,
      ...plan.staticCleanup,
      ...SITE_PRUNED_ZONES,
      ...sitePrunedScriptsFor(manifest),
      ...SITE_PRUNED_SCRIPTS_FALLBACK,
    ].map((p) => p.replace(/\/+$/, ""));
    const removesRules = siteRemoved.filter(
      (p) => ".claude/CLAUDE.md" === p || ".claude/CLAUDE.md".startsWith(`${p}/`),
    );
    expect(removesRules, "--profile site deletes .claude/CLAUDE.md").toEqual([]);
  });

  it("light's kept and pruned lists name exactly the design packs the template registers", (ctx) => {
    // A pack in neither list ships in light unnamed — crema, ember and
    // agentic-showcase did (LIGHT-UNLISTED-PACKS). A bump that brings a new
    // pack goes red here until the owner puts it on one of the two lists; a
    // bump that retires a pack goes red until it leaves them (keptDesigns
    // would otherwise name a pack that is not on disk).
    const named = [...LIGHT_KEPT_DESIGNS, ...LIGHT_PRUNED_DESIGNS.map((d) => d.slug)];
    const packs = registeredDesignPacks(templateFile(ctx, "designs/index.ts"));
    expect(packs.length, "designs/index.ts no longer reads as pack imports").toBeGreaterThanOrEqual(20);
    expect([...new Set(packs)].sort()).toEqual([...new Set(named)].sort());
  });

  it("is not vacuous: the pack reader sees a pack however its import is written", () => {
    const src = [
      `import type { DesignPack } from "./types";`,
      `import type {\n  DesignHomepageProps,\n} from "./types";`,
      `import { newPackDesign } from "./new-pack";`,
      `import {\n  wrappedLongNameDesign,\n} from "./wrapped-long-name";`,
      `import { design as quotedDesign } from './quoted'`,
      `import { indexedDesign } from "./indexed/index";`,
    ].join("\n");
    expect(registeredDesignPacks(src)).toEqual(["new-pack", "wrapped-long-name", "quoted", "indexed"]);
  });

  it("is not vacuous: a drifted anchor is caught, not silently tolerated", () => {
    // The regression that motivated this file, replayed on a synthetic input:
    // a githubUrl the old exact-match anchor could not see. The patcher must
    // now either neutralise it or say something — never both-silent-and-unchanged,
    // which is what shipped in 2.9.1.
    const drifted = `  footer: {\n    githubUrl: "https://github.com/Teloz1870/some-new-repo" as string,\n  },`;
    const result = patchBrandConfigGithubUrl(drifted);
    expect(result.src).toMatch(/githubUrl:\s*""/);

    // And a genuinely foreign URL is preserved but reported, so the silent
    // branch that hid the bug cannot come back.
    const foreign = `  footer: {\n    githubUrl: "https://github.com/acme/shop" as string,\n  },`;
    const kept = patchBrandConfigGithubUrl(foreign);
    expect(kept.src).toContain("https://github.com/acme/shop");
    expect(kept.warnings.join(" ")).toContain("acme/shop");
  });
});

describe("anchor-drift gate: when it runs, fails or skips", () => {
  const ref = "v99.0.0";
  const notFound: FetchFailure = { kind: "answered", detail: "GET brand.config.ts @ v99.0.0 → HTTP 404" };
  const offline: FetchFailure = { kind: "unreachable", detail: "GET brand.config.ts: TypeError: fetch failed" };
  const engines: EngineEvidence[] = [
    { state: "read" },
    { state: "absent" },
    { state: "missing", detail: "git show v99.0.0:designs/index.ts: fatal: path does not exist" },
    { state: "unknown", detail: "not consulted" },
  ];
  const v = (failure: FetchFailure | null, ci: boolean, engine: EngineEvidence) =>
    anchorGateVerdict({ failure, ci, engine, ref });

  it("runs the anchors when every file was read", () => {
    expect(v(null, false, { state: "unknown", detail: "not consulted" })).toEqual({ action: "run" });
    expect(v(null, true, { state: "unknown", detail: "not consulted" })).toEqual({ action: "run" });
  });

  it("fails on a 404 outside CI too — GitHub answering 'no such tag' is not being offline", () => {
    for (const engine of engines) {
      const out = v(notFound, false, engine);
      expect(out.action, `engine=${engine.state}`).toBe("fail");
      expect(out.action === "fail" && out.message).toContain("HTTP 404");
    }
    expect(v(notFound, true, { state: "unknown", detail: "not consulted" }).action).toBe("fail");
  });

  it("fails in CI when the template is unreachable, whatever a local checkout says", () => {
    for (const engine of engines) {
      expect(v(offline, true, engine).action, `engine=${engine.state}`).toBe("fail");
    }
  });

  it("fails offline when the configured engine checkout has no such tag", () => {
    const out = v(offline, false, { state: "absent" });
    expect(out.action).toBe("fail");
    expect(out.action === "fail" && out.message).toContain(ENGINE_DIR_ENV);
  });

  it("fails offline when the tag is in the engine checkout but a file the anchors read is not", () => {
    const out = v(offline, false, engines[2]);
    expect(out.action).toBe("fail");
    expect(out.action === "fail" && out.message).toContain("designs/index.ts");
  });

  it("runs offline against the engine tag's files, and says that is where they came from", () => {
    const out = v(offline, false, { state: "read" });
    expect(out.action).toBe("run");
    expect(out.action === "run" && out.note).toContain("fetch failed");
    expect(out.action === "run" && out.note).toContain(`git show ${ref}:<path>`);
    expect(out.action === "run" && out.note).toContain(ENGINE_DIR_ENV);
  });

  it("skips offline only with a reason that names the cause and what stays unverified", () => {
    const blind = v(offline, false, { state: "unknown", detail: "no checkout named" });
    expect(blind.action).toBe("skip");
    expect(blind.action === "skip" && blind.message).toContain("fetch failed");
    expect(blind.action === "skip" && blind.message).toContain("no checkout named");
    expect(blind.action === "skip" && blind.message).toContain("unverified");
  });

  it("puts the skip reason in the reporter's skip note, not a bare skip", () => {
    // The stderr line is easy to scroll past; the note is what `vitest` lists
    // beside the skipped case. A bare `ctx.skip()` dropped it and stayed green.
    const saved = verdict;
    const message = "anchor-drift SKIPPED (offline, not CI): the reason";
    const notes: Array<string | undefined> = [];
    const ctx = {
      skip: (note?: string): never => {
        notes.push(note);
        throw new Error("skipped");
      },
    };
    try {
      verdict = { action: "skip", message };
      expect(() => templateFile(ctx, "brand.config.ts")).toThrow("skipped");
      expect(notes).toEqual([message]);
    } finally {
      verdict = saved;
    }
  });

  it("classifies a 404 or an empty body as an answer, and a thrown fetch or a 5xx as unreachable", async () => {
    const answer = (status: number, body = "x") => async () => new Response(body, { status });
    const cases: Array<[string, () => Promise<Response>, FetchFailure["kind"] | null]> = [
      ["404", answer(404), "answered"],
      ["200 empty body", answer(200, "  \n"), "answered"],
      ["503", answer(503), "unreachable"],
      ["thrown", async () => Promise.reject(new TypeError("fetch failed")), "unreachable"],
      ["200 with a body", answer(200, "export const brand = {};"), null],
    ];
    const kept = files.get("brand.config.ts");
    try {
      for (const [label, impl, kind] of cases) {
        vi.stubGlobal("fetch", vi.fn(impl));
        expect((await fetchNeeded("brand.config.ts"))?.kind ?? null, label).toBe(kind);
      }
    } finally {
      vi.unstubAllGlobals();
      if (kept === undefined) files.delete("brand.config.ts");
      else files.set("brand.config.ts", kept);
    }
  });

  /**
   * A throwaway repo. Isolated from the caller's git state (`GIT_*` stripped,
   * no global/system config, no hooks), and every step must succeed — a
   * silently failed commit would turn "present" into a false red.
   */
  function scratchRepo() {
    const dir = mkdtempSync(join(tmpdir(), "cw-anchor-tags-"));
    const env = { ...isolatedGitEnv(), GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
    const git = (...args: string[]) => {
      const res = spawnSync(
        "git",
        ["-C", dir, "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", "-c", "tag.gpgSign=false", ...args],
        { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
      );
      expect(res.status, `git ${args.join(" ")}: ${res.stderr}`).toBe(0);
    };
    const write = (path: string, src: string) => {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), src);
    };
    const commit = () => {
      git("add", "-A");
      git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "--allow-empty", "-m", "x");
    };
    git("init", "-q");
    return { dir, git, write, commit };
  }

  /** A throwaway repo with the given tags on one empty commit. */
  function taggedRepo(tags: string[]): string {
    const repo = scratchRepo();
    repo.commit();
    for (const tag of tags) repo.git("tag", tag);
    return repo.dir;
  }

  /** Every NEEDED file, each with a body that names where it came from. */
  const tree = (origin: string, without: NeededFile[] = []) =>
    NEEDED.filter((p) => !without.includes(p)).map((p) => [p, `${origin}:${p}\n`] as const);

  /** An engine checkout: `files` committed and tagged `tag`. */
  function engineRepo(tag: string, files: ReadonlyArray<readonly [string, string]>) {
    const repo = scratchRepo();
    for (const [path, src] of files) repo.write(path, src);
    repo.commit();
    repo.git("tag", tag);
    return repo;
  }

  it("reads the tag from a local engine checkout without the network", () => {
    const dir = taggedRepo(["v1.2.3"]);
    try {
      expect(engineTagState(dir, "v1.2.3")).toBe("present");
      // "v1.2" must not match "v1.2.3": the answer is about the exact tag.
      expect(engineTagState(dir, "v1.2")).toBe("absent");
      expect(engineTagState(dir, ref)).toBe("absent");
      expect(engineTagState(undefined, ref)).toBe("unknown");
      expect(engineTagState(join(dir, "no-such-dir"), ref)).toBe("unknown");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("reads every file the anchors need at the tag — not at HEAD, not from the working tree", () => {
    const repo = engineRepo("v1.2.3", tree("tag"));
    try {
      // The checkout moved on after the tag, and has an uncommitted edit on top.
      repo.write("brand.config.ts", "head:brand.config.ts\n");
      repo.commit();
      repo.write("brand.config.ts", "worktree:brand.config.ts\n");
      repo.write("designs/index.ts", "worktree:designs/index.ts\n");

      const out = readEngineAt(repo.dir, "v1.2.3");
      expect(out.state).toBe("read");
      const read = out.state === "read" ? out.files : new Map();
      expect([...read.keys()].sort()).toEqual([...NEEDED].sort());
      for (const path of NEEDED) expect(read.get(path), path).toBe(`tag:${path}\n`);
    } finally {
      rmSync(repo.dir, { recursive: true, force: true });
    }
  });

  it("calls a file the anchors read that is not at the tag drift, on disk or not", () => {
    const repo = engineRepo("v1.2.3", tree("tag", ["designs/index.ts"]));
    try {
      // A localized git words "not in that tree" in German, which the check
      // does not read: the lookup must ask git for its own (C) words.
      vi.stubEnv("LC_ALL", "de_DE.UTF-8");
      vi.stubEnv("LANG", "de_DE.UTF-8");
      vi.stubEnv("LANGUAGE", "de");
      const gone = readEngineAt(repo.dir, "v1.2.3");
      expect(gone.state).toBe("missing");
      expect(gone.state === "missing" && gone.detail).toContain("designs/index.ts");

      // git words it differently when the path is in the working tree.
      repo.write("designs/index.ts", "worktree:designs/index.ts\n");
      const onDisk = readEngineAt(repo.dir, "v1.2.3");
      expect(onDisk.state).toBe("missing");
      expect(onDisk.state === "missing" && onDisk.detail).toContain("designs/index.ts");
    } finally {
      vi.unstubAllEnvs();
      rmSync(repo.dir, { recursive: true, force: true });
    }
  });

  it("calls an empty file at the tag drift — it would let every anchor pass without reading anything", () => {
    const repo = engineRepo("v1.2.3", [...tree("tag", ["AGENTS.md"]), ["AGENTS.md", " \n"]]);
    try {
      const out = readEngineAt(repo.dir, "v1.2.3");
      expect(out.state).toBe("missing");
      expect(out.state === "missing" && out.detail).toContain("AGENTS.md");
    } finally {
      rmSync(repo.dir, { recursive: true, force: true });
    }
  });

  it("says absent for a checkout without the tag, and unknown, naming why, with no checkout", () => {
    const dir = taggedRepo(["v1.2.3"]);
    try {
      expect(readEngineAt(dir, "v9.9.9")).toEqual({ state: "absent" });
      const unset = readEngineAt(undefined, "v1.2.3");
      expect(unset.state).toBe("unknown");
      expect(unset.state === "unknown" && unset.detail).toContain(ENGINE_DIR_ENV);
      const notRepo = readEngineAt(join(dir, "no-such-dir"), "v1.2.3");
      expect(notRepo.state).toBe("unknown");
      expect(notRepo.state === "unknown" && notRepo.detail).toContain("no-such-dir");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("offline with the tag in $CARTWRIGHT_ENGINE_DIR, the anchor cases run against the tag's files", async () => {
    const repo = engineRepo(DEFAULT_REF, tree("engine"));
    repo.write("brand.config.ts", "worktree:brand.config.ts\n");
    const saved = { files: new Map(files), verdict, fetchFailure };
    const lines: string[] = [];
    const log = (line: string) => void lines.push(line);
    try {
      vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("fetch failed"))));

      await resolveGate({ ci: false, engineDir: repo.dir, log });
      expect(verdict.action).toBe("run");
      for (const path of NEEDED) expect(files.get(path), path).toBe(`engine:${path}\n`);
      expect(templateFile({ skip: () => { throw new Error("skipped"); } }, "brand.config.ts")).toBe(
        "engine:brand.config.ts\n",
      );
      expect(lines.join("")).toContain(ENGINE_DIR_ENV);

      // CI never reads a checkout: unreachable there is a failure, whatever it holds.
      files.clear();
      await resolveGate({ ci: true, engineDir: repo.dir, log });
      expect(verdict.action).toBe("fail");
      expect(files.size).toBe(0);

      // No checkout named: the one case left that may skip, and it says so.
      lines.length = 0;
      await resolveGate({ ci: false, engineDir: undefined, log });
      expect(verdict.action).toBe("skip");
      expect(lines.join("")).toContain("SKIPPED");
    } finally {
      vi.unstubAllGlobals();
      files.clear();
      for (const [path, src] of saved.files) files.set(path, src);
      verdict = saved.verdict;
      fetchFailure = saved.fetchFailure;
      rmSync(repo.dir, { recursive: true, force: true });
    }
  });

  it("ignores a GIT_DIR / GIT_INDEX_FILE a git hook exported — it neither reads nor writes the caller's repo", () => {
    // The caller's repo, as a pre-commit hook in a worktree would export it.
    const caller = taggedRepo([]);
    let dir: string | undefined;
    try {
      vi.stubEnv("GIT_DIR", join(caller, ".git"));
      vi.stubEnv("GIT_INDEX_FILE", join(caller, ".git", "index"));
      dir = taggedRepo(["v1.2.3"]);
      expect(engineTagState(dir, "v1.2.3")).toBe("present");
      expect(engineTagState(caller, "v1.2.3")).toBe("absent");
    } finally {
      vi.unstubAllEnvs();
      if (dir) rmSync(dir, { recursive: true, force: true });
      rmSync(caller, { recursive: true, force: true });
    }
  });

  it("reads the files from the checkout it is given, not the caller's repo a hook exported", () => {
    // The caller has the same tag with other bodies: a leaked GIT_DIR reads those.
    const caller = engineRepo("v1.2.3", tree("caller"));
    let engine: ReturnType<typeof engineRepo> | undefined;
    try {
      vi.stubEnv("GIT_DIR", join(caller.dir, ".git"));
      vi.stubEnv("GIT_INDEX_FILE", join(caller.dir, ".git", "index"));
      engine = engineRepo("v1.2.3", tree("engine"));
      const out = readEngineAt(engine.dir, "v1.2.3");
      expect(out.state).toBe("read");
      expect(out.state === "read" && out.files.get("brand.config.ts")).toBe("engine:brand.config.ts\n");
    } finally {
      vi.unstubAllEnvs();
      if (engine) rmSync(engine.dir, { recursive: true, force: true });
      rmSync(caller.dir, { recursive: true, force: true });
    }
  });
});

