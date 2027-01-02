# create-cartwright

## 2.9.26

### Patch Changes

- 70fa271: Bump default template ref to v0.72.0 (was v0.71.0).

## 2.9.25

### Patch Changes

- d61e9cb: A light scaffold's `.cartwright/profile.json` → `keptDesigns` and the "Cartwright Light" note now also name `crema`, `ember` and `agentic-showcase`, the three design packs light has always kept on disk without listing them; the packs in your project do not change.
- bc68723: Bump default template ref to v0.71.0 (was v0.70.0).

## 2.9.24

### Patch Changes

- 80de71f: The success banner's check for a git remote no longer lets git's own error reach your terminal: if `git remote` fails in the new project, the CLI quietly treats it as "no remote" instead of printing a `fatal:` line in the middle of the banner.
- 7305e38: Bump default template ref to v0.70.0 (was v0.69.1).

## 2.9.23

### Patch Changes

- e2d3e65: Scaffolding engine v0.69.1 or later no longer prints a "footer GitHub block … anchor not found" warning: the engine now hides the GitHub link itself when `footer.githubUrl` is empty, so there is nothing for the CLI to patch.
- e2d3e65: Bump default template ref to v0.69.1 (was v0.69.0).

## 2.9.22

### Patch Changes

- 26bdd18: The AI scaffolder's interview now checks the shop brief the model returns against the brief schema before anything is built: an invalid slug, a colour that is not hex, an unknown country or currency code, or more than 40 products is sent back to the model with the problems listed (at most twice), and if it is still wrong the CLI stops with one clear message instead of scaffolding from it. The interview also ends: after 12 questions the model is told to finish with what it has.
- 01daf18: `--start` no longer prints `open http://localhost:3000/en` before the server runs: it reads the port from Next's own `Local:` line and then prints `➜ Open: <that URL>/<your defaultLocale>`, so with port 3000 taken you are sent to 3001, not to somebody else's server. The site-profile agent block now points at the `--profile site` scaffold? callouts in `.claude/CLAUDE.md` instead of a "first line" that is the file's title, and the package README says to open the URL `pnpm dev` prints (3000 is only the default) and tells agents about `pnpm dev:agent` and `.cartwright/dev-url`.
- ad4fb91: Bump default template ref to v0.69.0 (was v0.68.0).

## 2.9.21

### Patch Changes

- 206eb4b: The "AI agents reading this" block after a scaffold now says what the project's own rules files say: read "Start the dev server (agents)" in AGENTS.md or .claude/CLAUDE.md first, start `pnpm dev:agent` in the background, and take the URL from `.cartwright/dev-url` instead of assuming `localhost:3000`. An agent no longer waits on port 3000 while the server it started runs on 3001.
- 728b896: `cartwright doctor` warns on Node 22.0–22.11: the engine's floor is 22.12, where `pnpm build` stops throwing ERR_REQUIRE_ESM.
- 55e0a72: Bump default template ref to v0.68.0 (was v0.67.0).
- b7158f2: `create-cartwright` now depends on zod 4.6.7 (was 4.4.3), which closes GHSA-mrhx-c7xc-m3w5 in the installed dependency: zod before 4.6.6 parsed every element of an array before checking its size limit. The CLI itself was not exposed, because it declares its shop-brief schema with zod but does not parse the model's brief with it at run time. This is a patched dependency with no behaviour change: the CLI's test suite passes on the new version.

## 2.9.20

### Patch Changes

- b0fa8b3: Bump default template ref to v0.67.0 (was v0.66.0).

## 2.9.19

### Patch Changes

- 740cdbf: Bump default template ref to v0.66.0 (was v0.65.1).

## 2.9.18

### Patch Changes

- 2c099a3: Bump default template ref to v0.65.1 (was v0.65.0).

## 2.9.17

### Patch Changes

- 2c0b8a8: `cartwright design install <slug>` now also brings the self-hosted font folders the design imports. A design such as `brutalist`, `editorial-ink` or `meridian` imports its fonts from `@/app/fonts/<family>/font`, a folder outside `designs/<slug>/`, so installing it into a project that lacked the folder (a `--profile site` scaffold, for one) left a design that would not build. The command now reads the pack's imports and fetches each `app/fonts/<family>/` from the same template ref as the pack, and prints which font folders it added. A folder you already have is never overwritten, even with `--force`: when it matches the template it is reported as already present, and when it differs it is kept and the output says so. When your own folder lacks the module the design imports, it is still left alone and the output warns that the design won't build until you add it; when the template's copy can't be fetched but your folder already has every module the design imports, that is reported as already present rather than as a failure. An import path that leaves `app/fonts/<family>/`, such as `@/app/fonts/../../x` or `../../app/fonts/archivo/../../x`, is refused and named, never fetched. The imports are read with a small lexer rather than a text search, so an import that only appears in a comment, in another string, or after a regex or a template literal is read correctly. A symlink where a font folder would go is left alone rather than written through, and when `app/` or `app/fonts/` is itself a symlink or a file, nothing is written and the output names the folders to copy by hand. A design with no font imports installs exactly as before. Not covered: fonts a design loads in any other way than an import, such as a CSS `url()` to a file outside its folder.
- 803eeac: Bump default template ref to v0.65.0 (was v0.64.0).

## 2.9.16

### Patch Changes

- 179c98c: Bump default template ref to v0.64.0 (was v0.63.0).

## 2.9.15

### Patch Changes

- 009a954: `create-cartwright --version` (and `-v`) now prints `create-cartwright <version>` and exits 0; before, the CLI did not know the flag. A flag it does not know, a flag missing its value, or a stray argument to a subcommand now prints one line, such as `Unknown option '--bogus'. Run create-cartwright --help to see the options.`, and exits 2, where it used to print "Unexpected error:" with a Node stack trace and exit 1. This covers `design install`, `vertical install` and `doctor` as well as the scaffolder.
- 9c95f3f: Every new scaffold now ships `.github/dependabot.yml`, so once the project is on GitHub, Dependabot opens the update PRs in your own repository. Each week brings at most two npm PRs: Next.js with React (they move together), and every other minor or patch bump. Major versions are left to you, and a security fix that needs one still arrives, because the majors rule is an `update-types` ignore and Dependabot applies those to version updates only. A version is proposed only once it is as old as the scaffold's `minimumReleaseAge` in `pnpm-workspace.yaml` (three days), through Dependabot's `cooldown`: pnpm refuses to install a younger release, so an earlier PR would fail your own CI. The cooldown does not hold back security fixes, but pnpm still does, so a fix younger than three days fails `ci.yml` until it is old enough or listed in `minimumReleaseAgeExclude`. Security fixes come grouped into one PR once _Dependabot security updates_ is on in the repository's settings. A second entry keeps the actions in `.github/workflows/ci.yml` current. The CLI writes the file for every profile and under `--no-git` too, just as it writes `ci.yml`, and leaves an existing `dependabot.yml` or `dependabot.yaml` alone.
- 7ad8c10: `npx create-cartwright .` works. It used to refuse every directory that already existed, so scaffolding into the current folder failed even when that folder was empty. A folder that is empty, or holds only `.git`, `.gitignore`, `README.md` or `.DS_Store` (what `git init` or a fresh GitHub clone leaves), is now accepted; the template's own `.gitignore` and `README.md` replace those two, and the CLI says so. A folder with anything else in it is still refused, and the message lists what is in the way. Your home directory and the filesystem root are always refused. A folder that already has a git remote, such as a fresh clone, is no longer offered a new GitHub repository, and the closing banner no longer calls it "already on GitHub": the scaffold commit exists only on your machine, so the banner prints `git push -u origin HEAD` and says the CI workflow is inactive until you push. With `--no-git` it prints the commit-and-push command for that remote instead of a `gh repo create --remote=origin` that would clash with it.

  The project name now comes from the last segment of the path you pass, not from the whole path. `npx create-cartwright /tmp/cartwright-new --yes` used to write `storeName: "/tmp/cartwright New"` and a `storeSlug` with slashes into `brand.config.ts`; it now writes `Cartwright New` and `cartwright-new`. The name is made into a slug: spaces and capitals are folded, and æ, ø and å become ae, oe and aa rather than being dropped. A folder called `tmp`, `home` or the same as your user name gets the default `my-cartwright-shop` instead. The "Next steps" lines now print the path to `cd` into, which is the path you passed, or `.`.

- 284a10e: Bump default template ref to v0.63.0 (was v0.62.0).

## 2.9.14

### Patch Changes

- fbdcab8: Bump default template ref to v0.62.0 (was v0.61.0).

## 2.9.13

### Patch Changes

- cb4b20a: Bump default template ref to v0.61.0 (was v0.60.0).

## 2.9.12

### Patch Changes

- db8cfc6: `MODERN_WEB.md`, written into every new scaffold, no longer lists features the engine does not have: the passkey row (no `passkeys` flag, no `/account/security` or `/api/auth/passkey/*` route, no WebAuthn code), the self-hosted Web Vitals row and its "turn it on" step (no `webVitals` flag, no `/api/vitals` or `/admin/performance`), and the `interpolate-size` row (no stylesheet uses it). The Authentication table now says what sign-in really is: email and password, plus magic links once a Resend key is set, and no login at all in a `--profile site` scaffold.
- 090709a: Bump default template ref to v0.60.0 (was v0.59.1).

## 2.9.11

### Patch Changes

- ad49f7a: Bump default template ref to v0.59.1 (was v0.59.0).

## 2.9.10

### Patch Changes

- c478b6d: A new scaffold no longer publishes "Cartwright" as its legal company name: `company.legalName` is set to the store name, so the Organization JSON-LD, the footer owner line and the terms pages name the customer's business until they enter their registered company name.
- 19e8aa3: Bump default template ref to v0.59.0 (was v0.58.2).

## 2.9.9

### Patch Changes

- 14705a3: Bump default template ref to v0.58.2 (was v0.58.1).

## 2.9.8

### Patch Changes

- 0bebece: Bump default template ref to v0.58.1 (was v0.58.0).

## 2.9.7

### Patch Changes

- ce7c395: Bump default template ref to v0.58.0 (was v0.57.0).

## 2.9.6

### Patch Changes

- 520cc74: Security: the CLI no longer pulls `tar@6.2.1` into every scaffold run. `giget` 1.x depended on it, and `pnpm audit` reports one critical, eight high and three moderate advisories against that line (decompression DoS, path traversal, arbitrary file overwrite). `giget` 3.3.1 has no dependencies; it bundles its own copy of node-tar 7.5.21 — every advisory in that audit is patched at 7.5.21 or earlier, and `pnpm audit` cannot see a bundled copy either way — and still unpacks the template tarball in-process (it spawns `git` only for `git:` sources, which the CLI never uses). `downloadTemplate` behaves the same for the three places the CLI calls it; a real `--profile site` scaffold of v0.57.0 through the bumped CLI produced the same 558 files. Measured after the bump: `pnpm why tar` is empty and `pnpm audit --prod` reports 0 critical, 0 high.

  One behaviour does change: giget 1 read `HTTPS_PROXY`/`HTTP_PROXY` itself, giget 3 uses Node's own `fetch`, which honours them only when the process runs with `NODE_USE_ENV_PROXY=1` or `--use-env-proxy` (Node 24.0 / 22.21 and later; older Node cannot proxy `fetch` at all). When a template fetch fails and a proxy variable is set, the CLI now says exactly which of those applies.

- 7095f94: Publish `create-cartwright` with npm build provenance: a SLSA attestation generated by the release workflow through GitHub OIDC, so the package page on npm shows that the published tarball was built from this repository by that workflow. A project that depends on the CLI can verify it with `npm audit signatures`. Nothing changes in the CLI itself. Tashan's independent index (2026-09-13) listed "no build provenance" as the package's primary weakness.
- e79b052: Bump default template ref to v0.57.0 (was v0.56.2).

## 2.9.5

### Patch Changes

- be120d2: `--help` no longer implies a webshop needs `--profile full`: the profile and template notes now say a webshop is `--profile light --template generic`, and that `full` only adds the A2A agent marketplace, UCP identity-linking, the Shopify (Hoptify) importer and the uncurated design packs (MCP, ACP and WebMCP ship in light too). The stale "all 26 designs" count is gone from the help text (the engine ships 30; a number in `--help` drifts). Measured 2026-09-06: three of three AI replays moving a WooCommerce shop scaffolded `--profile full` after reading the old text.
- 3cb67ae: Stop scaffolds from shipping Cartwright's own identity, and gate the anchors so it cannot silently happen again.

  Three leaks, all caused by the same mechanism — a patcher anchored on a string literal the engine later changed, whose "not ours, leave it alone" fallback was **silent**:

  - **`company.sameAs`** kept Cartwright's GitHub + npm profiles. `app/layout.tsx` feeds this into Organization JSON-LD, so every scaffolded site published machine-readable structured data asserting the customer's company _is_ the Cartwright project.
  - **The engine domain** was only stripped when it was `teloz.net`. Since the `Teloz → Cartwright` rebrand the engine brands itself `cartwright.app`, so scaffolds shipped `url: "https://cartwright.app"` as their **canonical URL**, `admin@cartwright.app` as the **seeded admin login**, and `kontakt@cartwright.app` on their `/contact` page. Stripping is now line-aware, so the documentation links in `brand.config.ts` comments survive.
  - **`footer.githubUrl`** matched only the bare profile URL; the engine had moved to a repo path, so the footer's "GitHub Profile" link pointed at our repo.

  Also: the AI-assistant button patch no longer emits two "template drift?" warnings on every scaffold. Engine v0.52.0 fixed those strings upstream via `tSf()`/messages, so the anchors miss by design — the patch stays for older `--ref` targets, which still need it, and stays quiet otherwise.

  New `scaffold-anchor-drift.test.ts` fetches the real template at `DEFAULT_REF` and asserts the **outcome** of each identity patcher, not merely that nothing warned — the leaks above emitted no warnings at all. In CI an unreachable template fails the gate rather than skipping it.

- c491939: A scaffold no longer ships our identity or scripts it cannot run.

  Measured on a real `create-cartwright@2.9.4 --profile site` scaffold: five
  scripts pointed at files the profile had removed (`admin:create`,
  `capture:gallery`, `dev:screenshot`, `capture:locales`, `verify:design` — the
  last of which `DESIGN.md` tells the owner to run), and `brand.config.ts` shipped
  `domain: "cartwright.app"`, `url: "https://cartwright.app"` and
  noreply@/support@/admin@ addresses at our domain; in a database-backed profile
  the seed creates its admin user from that address.

  Dead scripts are now derived from the materialised tree instead of a hand-kept
  key list, and the identity strip covers the engine's current domain as well as
  the one it used to have. The "Built with Cartwright" link and the prose that
  names us are untouched. The site profile's next-steps epilogue now points at
  `docs/simple-site.md` and the online runbook.

## 2.9.4

### Patch Changes

- a7275bf: Bump default template ref to v0.56.2 (was v0.56.1).

## 2.9.3

### Patch Changes

- 5212d84: Bump default template ref to v0.56.1 (was v0.55.0).

## 2.9.2

### Patch Changes

- 396e4bf: Bump default template ref to v0.55.0 (was v0.54.0).

## 2.9.1

### Patch Changes

- d9a55bb: Point the stable scaffold channel at Cartwright v0.52.2 so new projects include the multicurrency release and its single-locale scaffold fixes.
- 2054400: Bump default template ref to v0.54.0 (was v0.52.2).

## 2.9.0

### Minor Changes

- f062675: Ask for country and base currency independently in every scaffold, add matching CLI flags, and re-anchor all six supported currency rates to the selected base.
- c314c07: Scaffold from engine v0.52.2.

  This is a prerequisite, not a routine bump. v0.52.0 is where the currency and
  locale work landed — and the country/currency prompt this release adds is what
  lets a user pick USD in the first place. Measured against the two refs: a USD
  scaffold from v0.51.1 fails 25 assertions, from v0.52.2 it fails none. Shipping
  the prompt while still pointing at v0.51.1 would have handed a new user a red
  suite for choosing the option we just gave them.

### Patch Changes

- 1c452e1: The engine decides which dev-only scripts a `--profile site` scaffold prunes.

  The list was written out by hand in two repositories with nothing checking they
  agreed, so a script added to one and not the other meant either the engine's
  audit asserted a pruning that never happened, or this CLI shipped a scaffold
  containing a script it cannot run. The CLI now reads `sitePrunedScripts` from
  `scaffold/manifest.json`; the old constant remains only as a fallback for
  template refs cut before that field existed.

## 2.8.2

### Patch Changes

- 9d9f7a7: Scaffold from engine v0.51.1. The v0.51.0 tree failed the full-profile scaffold gate (a shipped test hardcoded `webMcp === false`, which is wrong for the webshop templates that now scaffold with the flag on); v0.51.1 fixes the assertion and restores release coherence. Gate against the new ref: light/site/full 3/3.

## 2.8.1

### Patch Changes

- 82b5e06: Bump default template ref to v0.51.0 (was v0.50.1).

## 2.8.0

### Minor Changes

- 1536e79: Webshop templates (`--template coffee | sunglasses | generic`) now scaffold with `brand.features.webMcp: true` — the store is WebMCP-native out of the box: page-contextual browser tools register the moment an agent-capable browser opens it, while the render stays byte-identical everywhere else. Website-mode and agent-marketplace scaffolds keep the flag off (it carries an ecommerce precondition). README/help/docs updated to the same story.

## 2.7.15

### Patch Changes

- 2a3ffcf: Bump default template ref to v0.50.1 (was v0.50.0).

## 2.7.14

### Patch Changes

- 0eacf86: The light (default) profile keeps the full WebMCP surface — and stops shipping a broken scaffold.

  Two pruning bugs made every published light scaffold since 2.7.10 fail `tsc` out of the box:
  `scripts/publish-agent-card.ts` shipped while its `lib/a2a` import was pruned (now excluded with
  its module), and the WebMCP prune list predated engine v0.50.0's surface (nine test files,
  cross-surface imports — the agent-tools showcase imports the registrar's bindings), so 2.7.13
  scaffolds broke on the partial prune. WebMCP is now deliberately KEPT in every profile (owner
  decision): the whole in-browser agent surface ships dormant behind the default-off `webMcp`
  runtime flag, and the layout codemod is gone — `app/[locale]/layout.tsx` materializes
  byte-identically.

## 2.7.13

### Patch Changes

- 619c5db: Bump default template ref to v0.50.0 (was v0.49.0).

## 2.7.12

### Patch Changes

- 6f8acdf: Light profile prunes the WebMCP 2.0 unit-test surface (five upcoming engine
  test files that import light-pruned modules), so a fresh `--profile light`
  scaffold stays green when the engine's per-route WebMCP tools land. The new
  `components/webmcp/` per-page mounts are deliberately kept — they gate on the
  default-off `webMcp` flag and import only core modules.

## 2.7.11

### Patch Changes

- 1548e5a: Bump default template ref to v0.49.0 (was v0.48.0).

## 2.7.10

### Patch Changes

- 9c42ec0: Bump workflow now also updates the web fallback engine version, and the site profile prunes the db-coupled agent-card publish script (mirror of the engine audit list).
- 42c92d9: Bump default template ref to v0.48.0 (was v0.47.0).

## 2.7.9

### Patch Changes

- ae29d5a: Bump default template ref to v0.47.0 (was v0.46.0).

## 2.7.8

### Patch Changes

- 4e76188: Make scaffold migrations idempotent against newer engine refs, remove false dependency warnings from the light profile, and document all three profiles and their support routes.
- a4bc7d8: Bump default template ref to v0.46.0 (was v0.45.0).

## 2.7.7

### Patch Changes

- ad72d46: Bump pinned `modern-web-guidance` version to 0.0.184 (was 0.0.176).

## 2.7.6

### Patch Changes

- 8b805cf: Bump default template ref to v0.45.0 (was v0.44.1).

## 2.7.5

### Patch Changes

- 14f1008: Stop patching `/icon` into the proxy matcher on engines that exempt it themselves.

  Engines from the locale-exempt release (#433) onward handle `/icon` in the proxy
  HANDLER (`lib/locale-exempt.ts` → `isAssetExempt`) and keep it INSIDE the matcher
  on purpose, so merchant redirects still reach it. On such a template the CLI's
  old matcher patch was not a second safety net but a regression: it took `/icon`
  out of the middleware entirely, swallowed sibling names like `/iconography`
  because the exclusion is a prefix, and red-gated the release scaffold gate on the
  engine's own `locale-exempt-routes` test.

  Legacy templates — `--ref stable` is still v0.44.1, which predates #433 — and the
  site profile's `proxy.static.ts` have no such branch and still get the patch.

## 2.7.4

### Patch Changes

- d25d57b: Bump default template ref to v0.44.1 (was v0.44.0).

## 2.7.3

### Patch Changes

- dff23a1: Bump default template ref to v0.44.0 (was v0.43.0).

## 2.7.2

### Patch Changes

- 4a1b9e0: Bump default template ref to v0.43.0 (was v0.42.0).

## 2.7.1

### Patch Changes

- d98c482: Bump default template ref to v0.42.0 (was v0.41.0).

## 2.7.0

### Minor Changes

- b0de9d4: The success banner no longer promises CI that cannot run. Every scaffold gets `.github/workflows/ci.yml`, but a workflow file only runs once GitHub has the repository — so the banner now checks for a git remote and says **"inactive until this project has a remote"** when there is none, with the exact `gh repo create` command to fix it. Adds `--github` for non-interactive runs: `--yes` suppresses the publish prompt rather than answering it, so agents and CI now have an explicit way to ask for the private repo instead of silently ending up without one.

## 2.6.4

### Patch Changes

- 4d17dbb: Bump default template ref to v0.41.0 (was v0.40.0).

## 2.6.3

### Patch Changes

- d312141: Bump pinned `modern-web-guidance` version to 0.0.176 (was 0.0.174).
- 4a9a036: Bump default template ref to v0.40.0 (was v0.39.1).

## 2.6.2

### Patch Changes

- b26f243: Light profile: prune `tests/unit/modules.test.ts` as well — its "every declared module file exists on disk" invariant pins the full module graph (light prunes design packs). The release scaffold-gate's boot step also sets `ALLOW_SQLITE_IN_PRODUCTION=1` so the engine's production sqlite guard (launch-hardening) doesn't fail the sqlite-based gate legs.

## 2.6.1

### Patch Changes

- f97f0de: Light profile: prune the engine's B3 module-manifest tests (scaffold-manifest drift, site-profile import closure) and the newer `ucp-capability-profile` test — they pin the FULL module graph/registry and fail typecheck or assertions in a pruned light scaffold (first surfaced by the ref=next scaffold-gate run).

## 2.6.0

### Minor Changes

- 12e6438: New `--profile site`: a plain website with NO database, admin, auth or commerce — cut from the engine's `scaffold/manifest.json` module graph by the new profile materializer (seam-static copies, manifest-driven file exclusion, registry codemods, package.json rewrite, `.cartwright/profile.json` v2). Optional modules via `--with` (contact-form included by default, Resend-only). Requires a template ref that ships the manifest (engine ≥ the B3 release); `light`/`full` are unchanged. The release scaffold-gate gains a third `site` leg proving the materialization db-free end-to-end.
- f0d290f: New subcommand: `cartwright doctor` — a read-only health check for existing projects.
  Seven checks (project sentinels, `.cartwright/release.json` marker, engine-vs-CLI version
  compare (offline), scaffold profile, Node ≥ 22, env preflight for `AUTH_SECRET` + database
  URL, and the project's own `db:verify` migration-baseline gate), with `--json` output for
  machines. Diagnostic only: no fixes, no mutations, no network. Also consolidates the
  triplicated `DEFAULT_REF`/`REF_ALIASES` constants into a single shared `src/refs.ts`
  module (the bump-template-ref workflow now seds one file).
- 669144b: Every scaffold now ships a CI safety net: the CLI writes `.github/workflows/ci.yml`
  (typecheck · unit tests · migration verify · production build, with dummy env vars) into the
  project before the initial commit. The public template mirror cannot carry workflow files
  (token scope), so the CLI is the delivery path — your repo, your CI.

### Patch Changes

- 323d5ab: npm README: embed the 26-second terminal recording of the real scaffold flow (one command →
  seeded database → dev server → HTTP 200 + rendered H1).

## 2.5.3

### Patch Changes

- 32b283f: npm README: add the "Choose Cartwright when — and when not" decision matrix with honest
  exclusions and a link to the long-form comparison pages.
- b419e7d: Anonymous, opt-out scaffold telemetry: one PII-free ping at the end of a successful
  scaffold (cli version, channel, profile, template, node major, OS, db choice — never a
  name, path or identifier). Opt out with `--no-telemetry`, `CARTWRIGHT_TELEMETRY=0` or
  `DO_NOT_TRACK=1`. Fail-soft with a hard 1.5 s cap; documented in the README's Telemetry
  section.

## 2.5.2

### Patch Changes

- 2854477: npm README overhaul: correct quickstart (the CLI already installs, creates the schema and
  seeds — the published README wrongly instructed `prisma migrate deploy` + `db seed`),
  badges, live-demo links, and richer npm keywords (shopify-alternative, agentic-commerce,
  mcp-server, create-next-app, storefront).

## 2.5.1

### Patch Changes

- e494aca: Bump default template ref to v0.39.1 (was v0.39.0).

## 2.5.0

### Minor Changes

- 26cea03: New `--look <url>` flag — scaffold wearing a shared look (`cartwright-composition-v1`).

  The engine's `/built-with-cartwright` page advertises `npx create-cartwright --look <site>/api/look`; this release makes that command real. The CLI fetches the look JSON (10 s timeout), validates it, sets the skin as `designSlug` in `brand.config.ts`, and writes palette/scene/chrome into the seeded database's branding settings — the exact fields the engine's `composition.apply` writes. Fully fail-soft: a broken look (unreachable URL, bad JSON, wrong schema, pruned design, DB failure) prints one warning and the scaffold completes unchanged. Works with both profiles; under `--profile light` a non-curated skin is skipped with a re-install hint.

### Patch Changes

- 59cf29e: Bump pinned `modern-web-guidance` version to 0.0.174 (was 0.0.170).
- 4c8bcf2: Bump default template ref to v0.39.0 (was v0.38.0).

## 2.4.2

### Patch Changes

- fcab1cd: Bump default template ref to v0.38.0 (was v0.37.1).

## 2.4.1

### Patch Changes

- 22eb8e9: Bump default template ref to v0.37.1 (was v0.37.0).

## 2.4.0

### Minor Changes

- 497d6db: The scaffold can now end with a RUNNING site: interactive runs offer "Start the dev server now?" (default yes; `--start`/`--no-start` to control, never auto-starts under `--yes` or in non-TTY runs), and the success summary now instructs AI agents (Claude/Gemini/Codex) to background `dev` and hand their user a working link instead of instructions. The v2 AI-interview flow and build summary are now English-first (the interviewer mirrors the user's language).

### Patch Changes

- 7cbede0: Light-profile scaffolds now fully remove the full-only `hoptify` plugin, so `pnpm test` is green on a fresh light scaffold. The light profile already pruned hoptify's impl (`lib/hoptify`, `app/admin/hoptify`), but the plugin stayed registered and the shipped `tests/unit/plugins.test.ts` then failed its "every declared file exists" + "route mounts wired" invariants on the now-missing files. The profile now also de-registers hoptify from `plugins/registry.ts` (a codemod mirroring the design-registry prune, so `/api/admin/plugins` doesn't list a pruned plugin), prunes the `plugins/hoptify/` dir, and prunes `tests/unit/plugins.test.ts` (which pins the full plugin registry — including hoptify-specific assertions — and so can't survive the prune, like `design-mixable.test.ts`).
- 0fbb8bb: Light-profile scaffolds no longer ship the Teloz holding-company agency pages (`/priser`, `/cases`, `/services`) — they are `isSaas`-gated corporate pages with no use in a customer website scaffold (the engine keeps them for the Teloz canary; `--profile full` still includes them). The initial git commit is now amended after the post-commit migration-baseline + marketplace-manifest regeneration, so a freshly scaffolded project has a **clean `git status`** instead of two already-modified tracked files.
- 3da88ec: Bump default template ref to v0.37.0 (was v0.36.3).

## 2.3.5

### Patch Changes

- 765b527: npm front door fixed: the published package now carries its README on npmjs.com (pnpm `embedReadme` — `pnpm publish` defaults it off, so every previous version shipped an empty registry readme despite README.md being inside the tarball), the package description now tells the real product story, and the README no longer claims the template repo is private (it is public + MIT).

## 2.3.4

### Patch Changes

- da8fde2: Prefer pnpm when present: `npx create-cartwright` always reports npm in the user agent, but every doc in the scaffold says `pnpm <cmd>` — an npm-locked scaffold guaranteed a package-manager mismatch on the first `pnpm add`. Explicit `--pm` still wins. Also: the light profile no longer warns about deps already removed at the engine source.
- 8e45b8a: Bump default template ref to v0.36.3 (was v0.36.2).

## 2.3.3

### Patch Changes

- 25d3642: Bump default template ref to v0.36.2 (was v0.36.1).

## 2.3.2

### Patch Changes

- af223e9: Vertical-neutral hero/lifestyle image defaults on scaffolds — the engine's clothing-store hero photo read as a leftover from someone else's shop on fresh webshop scaffolds. Anchored + fail-soft like the rest of the first-impression overlay.

## 2.3.1

### Patch Changes

- d39f1dc: Scaffold overlay v2 — remove the last three Teloz/Danish traces from a cold scaffold's /en welcome page: neutralize the Teloz agency paragraph in messages/{en,da}.json (SaaSHome.cartwrightDesc2), set footer.githubUrl to "" and gate the footer "GitHub Profile" block on it, and route the AI assistant button's website-mode texts through brand.ai.\* instead of hardcoded Danish fallbacks. All patches are fail-soft (anchored exact-string, warn on template drift) in the established applyFirstImpressionPatches style.
- 0bf8075: Bump default template ref to v0.36.1 (was v0.36.0).

## 2.3.0

### Minor Changes

- 19a1b34: English-first scaffolds + first-run welcome activation. Every scaffold is now born en-only (`locales: ["en"]`, `defaultLocale: "en"`, English footer copy, `"<Store> · All rights reserved."` disclaimer) with neutral website hero copy (`"Welcome to <Store>"` instead of the upstream Teloz studio pitch). The seed codemod flips `setupComplete: true → false` so the documented first-login → `/admin/setup` wizard actually fires, and `firstRunWelcome` is flipped on when the template ships it (templates ≤ v0.35.1 warn + skip — fail-soft both ways). Success output now points at `/en` and notes how to add languages back.

### Patch Changes

- 6b2b440: Bump default template ref to v0.36.0 (was v0.35.1).

## 2.2.1

### Patch Changes

- f53b5b7: Bump default template ref to v0.35.1 (was v0.35.0).

## 2.2.0

### Minor Changes

- 39a39e6: `--profile light|full` — Cartwright Light is now the DEFAULT scaffold profile. One engine, two scaffold profiles: `light` (default) scaffolds a website-mode site with the curated design set (aurora-site, fable, stillwater, halo, jungle, meridian, brutalist, apex + the structural aurora-shop/studio) and prunes the FULL-ONLY modules (A2A/agent-marketplace, UCP identity-linking, WebMCP, hoptify, and 16 non-curated design packs — re-installable via `cartwright design install <slug>`). `--profile full` keeps everything and is byte-identical to the pre-profile scaffold; `--template agent-marketplace` requires it. Also adds `--help`. A real site — design, database, backend — live in minutes.

### Patch Changes

- 6f5ba35: DX-trim for the light profile: light scaffolds now prune three proven-orphan dependencies from package.json before install — `@ai-sdk/openai` (the engine only ever imports `@ai-sdk/openai-compatible`), `fast-check` (sole consumer is the pruned `tests/unit/negotiation` property test), and `ts-node` (everything runs via `tsx`; prisma.config.ts documents this explicitly). The committed `pnpm-lock.yaml` is surgically kept in sync (root-importer entries removed) so the first `pnpm install` still skips the resolution step and keeps every remaining version pinned exactly as tested — verified e2e (install → db:setup → build → 1016 scaffold tests → /da 200). −18 packages / ~17 MB in node_modules; `--profile full` remains byte-identical to before.
- d3ebec5: Bump default template ref to v0.35.0 (was v0.34.0).

## 2.1.3

### Patch Changes

- b90a0ca: Bump default template ref to v0.34.0 (was v0.33.0).

## 2.1.2

### Patch Changes

- cb6a510: Fix `cartwright vertical install`: its `DEFAULT_REF` was pinned to v0.32.0 (before the verticals registry existed), so `stable` resolved to a tag with no `verticals/` directory and the install failed. Bumped to v0.33.0 and wired into the auto-bump workflow so it tracks future releases alongside the scaffolder and design-install.

## 2.1.1

### Patch Changes

- f115a49: Bump default template ref to v0.33.0 (was v0.32.0).

## 2.1.0

### Minor Changes

- bbb0fae: Add `cartwright design install <slug>` — install a marketplace design into an existing Cartwright project.

  Fetches just `designs/<slug>/` from the public template mirror (giget subdir clone), then registers it in `designs/index.ts` (import + `DESIGNS` map entry) and `designs/options.ts` (a `DESIGN_OPTIONS` entry built from the pack's own metadata). Falls back to printing manual steps if the registry files don't match the expected shape. Run from a project root: `npx create-cartwright design install engineered` (a `cartwright` bin alias is also installed for global installs). Closes the marketplace loop — browse at cartwright.app/designs, then install the code.

## 2.0.49

### Patch Changes

- d49f277: Bump default template ref to v0.32.0 (was v0.31.0).

## 2.0.48

### Patch Changes

- b8a7d13: Bump default template ref to v0.31.0 (was v0.30.0).

## 2.0.47

### Patch Changes

- 00249f2: Bump default template ref to v0.30.0 (was v0.29.0).

## 2.0.46

### Patch Changes

- cd857a4: Bump default template ref to v0.29.0 (was v0.28.0).

## 2.0.45

### Patch Changes

- 732ca6b: Bump default template ref to v0.28.0 (was v0.27.1).

## 2.0.44

### Patch Changes

- ce839a7: Bump default template ref to v0.27.1 (was v0.27.0).

## 2.0.43

### Patch Changes

- 22ff22a: Bump default template ref to v0.27.0 (was v0.26.0).

## 2.0.42

### Patch Changes

- 917b5cc: Scaffold first-run now prefers the engine's robust `db:setup` (v0.27.0+): it tries `prisma db push` and, if the intermittent Prisma 7.8 schema-engine error hits, falls back to applying the schema via the libSQL client (bypassing the flaky schema engine) before seeding — so onboarding can't get stuck. Older templates without `db:setup` keep the legacy push (+retry) + seed path. The "Next steps" list and the failure message now point at `db:setup` instead of telling the user to "just run it again."

## 2.0.41

### Patch Changes

- beaaa8e: Bump default template ref to v0.26.0 (was v0.25.0).

## 2.0.40

### Patch Changes

- e7a2e5f: Bump default template ref to v0.25.0 (was v0.24.1).

## 2.0.39

### Patch Changes

- 7625e0a: Bump default template ref to v0.24.1 (was v0.24.0).

## 2.0.38

### Patch Changes

- 4a491c1: Bump default template ref to v0.24.0 (was v0.23.0).

## 2.0.37

### Patch Changes

- f088e34: Bump default template ref to v0.23.0 (was v0.21.0).

## 2.0.36

### Patch Changes

- 071bf39: Bump default template ref to v0.21.0 (was v0.19.0).

## 2.0.35

### Patch Changes

- 3510b05: Bump default template ref to v0.19.0 (was v0.18.0).

## 2.0.34

### Patch Changes

- 43a18b5: Default scaffold to engine v0.18.0 — Prisma 7 (Rust-free client + driver adapters), opt-in marketing automations via Resend Automations, a security/architecture docs pass (API keys, scopes/tools, MCP, Supabase/Postgres), Stripe apiVersion 2026-05-27.dahlia + native Tailwind v4.3 scrollbars, and removal of the vestigial npm lockfile.

## 2.0.33

### Patch Changes

- de78837: Bump default template ref to v0.14.0 (was v0.11.0).
- a797f48: Bump default template ref to v0.17.0 (was v0.14.0). Ships v0.15.0 (true multi-currency + multi-language), v0.16.0 (AI-agent editability), and v0.17.0 (per-page Open Graph share cards) — all additive / default-off.

## 2.0.32

### Patch Changes

- ac8b18a: Onboarding: the CLI now headlines the GitHub → Vercel path in its next-steps and offers an optional "Publish to GitHub now?" step (uses `gh`, fail-soft to manual instructions). Adds a `--no-github` flag (skipped under `--yes`). Links the new beginner guide at cartwright.app/docs/getting-started/from-code-to-live.
- 46c2c8b: Bump default template ref to v0.11.0 (was v0.10.0).

## 2.0.31

### Patch Changes

- 8ef59da: Onboarding: the CLI now headlines the GitHub → Vercel path in its next-steps and offers an optional "Publish to GitHub now?" step (uses `gh`, fail-soft to manual instructions). Adds a `--no-github` flag (skipped under `--yes`). Links the new beginner guide at cartwright.app/docs/getting-started/from-code-to-live.
- 0ea626e: Bump default template ref to v0.10.0 (was v0.9.11).

## 2.0.30

### Patch Changes

- 46c705d: Bump default template ref to v0.9.11 (was v0.9.10).

## 2.0.29

### Patch Changes

- 838a2f0: Bump default template ref to v0.9.10 (was v0.9.9).

## 2.0.28

### Patch Changes

- e8a7713: Bump default template ref to v0.9.9 (was v0.9.8).

## 2.0.27

### Patch Changes

- e33c816: Bump default template ref to v0.9.8 (was v0.9.7).

## 2.0.26

### Patch Changes

- ad02efc: Bump default template ref to v0.9.7 (was v0.9.6).

## 2.0.25

### Patch Changes

- 63be864: Bump default template ref to v0.9.6 (was v0.9.5).

## 2.0.24

### Patch Changes

- b2ba50b: Bump default template ref to v0.9.5 (was v0.9.4).

## 2.0.23

### Patch Changes

- b495bbe: Bump default template ref to v0.9.4 (was v0.9.3).

## 2.0.22

### Patch Changes

- 0fa3727: Bump default template ref to v0.9.3 (was v0.9.2).

## 2.0.21

### Patch Changes

- 0179819: Bump default template ref to v0.9.2 (was v0.9.1).

## 2.0.20

### Patch Changes

- 5ca5514: Bump default template ref to v0.9.1 (was v0.9.0).

## 2.0.19

### Patch Changes

- ad79dc6: Bump default template ref to v0.9.0 (was v0.8.0).

## 2.0.18

### Patch Changes

- 99ca2d9: Personalize the v2 AI shop's homepage hero with the brief's brand.

  The active homepage (designs/webshop-classic/homepage.tsx) hardcoded "Your shop starts here" and the hero sub-headline only showed a generic default, so a v2 shop's landing didn't reflect the brand even after the palette + catalog were applied. `injectBriefFiles` now seeds `BrandingSettings.tagline` from the brief (drives the hero sub-headline) and swaps the hardcoded H1 for the brief's store name. The landing now reads e.g. "KaffeMekka" / "Din destination for kvalitetskaffe." in the brand palette.

## 2.0.17

### Patch Changes

- b34bd0f: Make the v2 AI-scaffolder actually produce a webshop in its own design + catalog.

  Previously the AI brief was inert: the generated theme used non-existent token names (`--color-accent` instead of `--color-sol-*`) and was never activated, and the generated catalog was written to an unregistered path with a product shape that didn't match the seed — so a v2 "custom" shop rendered as the generic demo shop with a different name.

  Now `injectBriefFiles` activates the brief end-to-end (all on the customer's scaffold copy):

  - **Catalog** — `generateSeedData` emits the engine's `IndustryTemplate` shape (slug/description/priceDkk/images/stock/featured derived from the brief; priceDkk = priceMinor) and overwrites the registered `industry-templates/generic/seed-data.ts`, so `brand.industryTemplate: "generic"` seeds the brief's categories + products.
  - **Theme** — recolours `themes/generic.css` core `--color-sol-*` values AND seeds `BrandingSettings.themeJson` (via a `prisma/seed.ts` patch) with the 6-token palette derived from the brief, which wins the runtime cascade over the design-pack defaults.
  - `generateThemeCss` now emits the correct `--color-sol-*` tokens.

  Verified end-to-end on a deterministic brief and a live AI brief (KaffeMekka): custom palette renders, the AI catalog seeds, `npm run build` passes, zero console errors.

## 2.0.16

### Patch Changes

- 5db63ac: Make `prisma migrate deploy` work on a fresh scaffold.

  The template's migration history is drifted: four models (`Lead`, `MigrationJob`, `Service`, `Subscription`) exist in `schema.prisma` but no migration creates them (the schema moved ahead via `db push` during development), so `prisma migrate deploy` failed on a fresh DB with `P3018: no such table: Service`. After install, the scaffolder now regenerates the migrations as a single clean from-empty baseline derived from `schema.prisma`, so `migrate deploy` applies the full schema successfully. `db push` continues to work as before. Best-effort and sqlite/turso only; if generation fails the existing migrations are left untouched.

## 2.0.15

### Patch Changes

- 3847968: Remove the Prisma 7 deprecation warning and the favicon 404 from fresh scaffolds.

  - **Prisma config:** the template kept its seed command in `package.json#prisma`, which Prisma 6.19 warns is deprecated (removed in Prisma 7) on every command. The scaffolder now migrates it to a `prisma.config.ts` that also loads dotenv (`.env` then `.env.local`) — required because Prisma stops auto-loading `.env` once a config file exists, so DATABASE_URL keeps resolving.
  - **Favicon 404:** the Next metadata icon route (`/icon`, no file extension) was caught by the proxy matcher and locale-prefixed to `/da/icon`, which 404s. The scaffolder adds `icon` to the matcher exclusion so it serves directly.

  Both verified end-to-end: a fresh scaffold runs `prisma db push` + `db seed` with no deprecation warning, serves `/icon` 200, and passes `npm run build`.

## 2.0.14

### Patch Changes

- 43a64e8: Make `next build` (and Vercel deploys) actually pass on a fresh scaffold.

  Two issues broke the production build of every scaffold (dev did not catch them because `next dev` does not fail on type errors):

  - **industryTemplate narrowed to a literal.** The brand-config patch wrote `industryTemplate: "generic"` as a bare literal. Seven files compare `brand.industryTemplate === "saas"`, which then became a "no overlap" type error. It is now emitted with a union cast (`as "saas" | "coffee" | …`), matching the existing `mode` cast.
  - **Dependency drift from lockfile deletion.** `tryInstall` deleted the template's committed `package-lock.json`, so `npm install` resolved `^` ranges to newer, untested versions — e.g. a newer Stripe SDK that rejects the pinned `apiVersion` literal. It now keeps the lockfile matching the chosen package manager, so installs are deterministic and match the versions the template was tested against.

  Verified end-to-end: a fresh `--db=sqlite` scaffold now passes `npm run build`.

## 2.0.13

### Patch Changes

- ce8b501: Polish the default storefront: no hero-video 404, no empty eyewear filters.

  - The template's `HeroVideo` hardcodes `<source>` tags for `/hero/hero-v4.webm`+`.mp4`, demo-specific assets not shipped in the base template, so a fresh scaffold 404s twice on the homepage. The scaffolder now removes those `<source>` tags from the customer copy, leaving a poster-only hero (no network request, no 404).
  - The catalog filters rendered "Frame color" / "Lens color" selects unconditionally — eyewear-specific fields that appear as empty dropdowns on non-eyewear shops. They're now wrapped in a length guard, so they only show when the shop actually has those attributes.

  Both are wrapping/removal edits that keep all referenced variables in use, so the customer's build is unaffected.

## 2.0.12

### Patch Changes

- af1898a: Remove the upstream Teloz footer attribution from scaffolded projects.

  `components/Footer.tsx` hardcodes "Ejet og drevet af Teloz ApS" (linking to teloz.net) plus a personal GitHub link — correct for the engine repo (which is the live Teloz site) but wrong on every customer's footer. The scaffolder now rewrites the customer's footer copy (store name, neutral URL, GitHub link removed) and also neutralizes `legalName` + the footer disclaimer in `brand.config.ts`. Pure-text replacements, so the customer's build is unaffected.

## 2.0.11

### Patch Changes

- 490e31c: Make a fresh scaffold's identity, DB setup and config internally consistent.

  - **Branding leak:** the scaffolder only replaced `storeName`/`storeSlug`, so every project (including the v2 AI path) shipped the upstream template's Teloz identity — `metadata.title: "Teloz Agency"`, `domain`/`url` `teloz.net`, and `@teloz.net` contact + seeded-admin emails (the seed creates its admin user from `brand.emails.admin`). `patchBrandConfigContent` now also neutralizes the SEO title/description, domain, URL and email addresses based on the project name (`example.com` placeholders).
  - **Inconsistent ecommerce flag:** a `webshop`/`generic` scaffold left `ecommerceEnabled: false` while `mode: "webshop"`, so the storefront rendered with cart + product nav gated off. `ecommerceEnabled` now tracks the template's `webshop` feature.
  - **DB setup:** the printed next steps used `prisma migrate deploy`, which fails on a fresh DB due to migration-history drift. They now use `prisma db push` (the correct path for a brand-new project), and an "Admin login" hint explains the magic-link `.mail-previews/` flow.

## 2.0.10

### Patch Changes

- 5e2fa59: Fix `prisma migrate` / `prisma db seed` failing on a fresh scaffold with `Environment variable not found: DATABASE_URL`.

  The scaffolder wrote `DATABASE_URL` only into `.env.local`, but the Prisma CLI auto-loads `.env` — never `.env.local` (a Next.js-only convention). So the documented next steps (`npx prisma migrate deploy`, `npx prisma db seed`) failed out of the box for every new project. `patchEnvLocal` now also mirrors `DATABASE_URL` into `.env`; Next.js still reads `.env.local` at runtime, and `.env` is already gitignored in the template.

## 2.0.9

### Patch Changes

- 12c63de: Fix v2 AI-scaffolder crashing with `Unexpected status 404` on Gemini key validation.

  The hardcoded `gemini-1.5-flash` model has been retired in the Gemini API, so `validateKey` received a 404 even for valid keys and crashed the whole scaffolder. Updated to `gemini-2.0-flash`.

  Also hardened `resolveKeyMode`: an unexpected/thrown validation result (404, 5xx, network) now degrades gracefully to the manual (v1) scaffold instead of crashing, so a future model retirement can't brick the CLI. Fixed the stale `v2.0.0-beta` intro banner to read the real version from `package.json`.

## 2.0.8

### Patch Changes

- 2d86d70: Bump default template ref to v0.8.0 (was v0.7.0).

## 2.0.7

### Patch Changes

- 6228bfb: Bump default template ref to v0.7.0 (was v0.6.0).

## 2.0.6

### Patch Changes

- 5ec8c2b: Bump default template ref to v0.6.0 (was v0.5.0).

## 2.0.5

### Patch Changes

- 7fbf19e: Bump default template ref to v0.5.0 (was v0.4.0).

## 2.0.4

### Patch Changes

- 90dc086: Bump default template ref to v0.4.0 (was v0.3.0).

## 2.0.3

### Patch Changes

- 30cd494: Fix `ERR_MODULE_NOT_FOUND` at runtime — relative imports now include the `.js` suffix required by Node.js ESM resolution. The package is `"type": "module"` and tsconfig uses `moduleResolution: "Bundler"` which permits extension-less imports at compile time but Node.js cannot resolve them at runtime without the explicit extension. Affected: 2.0.1 (deprecated) and 2.0.0-beta.1 if anyone tried to actually run them.
- 1057a96: Bump default template ref to v0.3.0 (was v0.2.0).

## 2.0.1

### Patch Changes

- 597dd0c: Bump default template ref to v0.2.0 (was v0.1.0-beta).

## 2.0.0

### Minor Changes

- e688c9e: Add `--ref stable` and `--ref next` channel aliases.

  - `--ref stable` (default) resolves to the latest tagged template release — same behaviour as before, but explicit.
  - `--ref next` opts into the bleeding-edge `next` branch of `Teloz1870/cartwright-template`, which is updated on every push to `cartwright-private/main`. Not recommended for production scaffolds; useful for trying new features that haven't been tagged for stable release yet.
  - `--ref <tag-or-branch>` continues to work for pinning to a specific historical tag or arbitrary mirror branch.

  The spinner now shows `alias → resolved-ref` so users can see which tag was actually pulled (helpful for support tickets).

- 3f76968: Add `--template <slug>` flag for industry-specific scaffolding.

  Choose between `generic` (default, webshop mode), `website-corporate` (corporate / holding site, no shop), `coffee` (modern ecommerce reference), `sunglasses` (legacy eyewear retail), or `agent-marketplace` (pure A2A backend with Anchor-Resume engine + Guardian middleware enabled by default).

  The flag patches `brand.config.ts` after download to set `industryTemplate`, `mode`, and the four mode-defining feature flags (`features.{webshop, acp, a2a, adminAgenticDashboard}`) to the right starting values for that template. Customers can override any field manually after scaffold.
