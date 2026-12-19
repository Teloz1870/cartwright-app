import { describe, it, expect } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import {
  isProfile,
  pruneLockfileForLight,
  LIGHT_KEPT_DESIGNS,
  LIGHT_PRUNED_DESIGNS,
  LIGHT_PRUNED_PLUGINS,
  LIGHT_EXCLUDED_PATHS,
  LIGHT_PRUNED_DEPENDENCIES,
  LIGHT_PRUNED_DEV_DEPENDENCIES,
  pruneDesignIndexSource,
  prunePluginsRegistrySource,
  pruneDesignOptionsSource,
  pruneDesignMotifsSource,
  prunePackageJsonForLight,
  patchBrandConfigForLightContent,
  applyLightProfile,
  lightProfileNote,
} from "./profile-light.js";

/**
 * Every design pack in the engine at the template tag the CLI defaults to:
 * `git ls-tree --name-only v0.70.0 designs/` in cartwright-private, the
 * folders only (30). Move it, and its name, with each DEFAULT_REF bump.
 * (`test-template/` in this repo is a v0.1.0 fixture, not the engine.)
 */
const ENGINE_DESIGN_PACKS_V0_70_0 = [
  "aerospace", "agentic-showcase", "apex", "atelier", "aurora-shop", "aurora-site",
  "blank", "brutalist", "corporate-baseline", "crema", "drive", "editorial-ink",
  "ember", "engineered", "fable", "flux", "halo", "hoptify", "jungle", "meridian",
  "nocturne", "northern-coffee", "saas-dark", "stack", "stillwater", "studio",
  "webshop-bold", "webshop-classic", "webshop-editorial", "webshop-minimal",
] as const;

// Fixtures mirror the REAL shapes shipped in the v0.34.0 template (the shapes
// the codemods are anchored to). If the upstream files change shape, the
// e2e scaffold test is the net — these pin the pure transforms.

const INDEX_SRC = `import type { DesignPack } from "./types";
import { auroraSiteDesign } from "./aurora-site";
import { auroraShopDesign } from "./aurora-shop";
import { saasDarkDesign } from "./saas-dark";
import { studioDesign } from "./studio";
import { atelierDesign } from "./atelier";
import { hoptifyDesign } from "./hoptify";
import { editorialInkDesign } from "./editorial-ink";
import { fableDesign } from "./fable";

const DESIGNS: Record<string, DesignPack> = {
  "aurora-site": auroraSiteDesign,
  "aurora-shop": auroraShopDesign,
  "saas-dark": saasDarkDesign,
  studio: studioDesign,
  atelier: atelierDesign,
  hoptify: hoptifyDesign,
  "editorial-ink": editorialInkDesign,
  fable: fableDesign,
};

export function getDesign(slug: string | null | undefined): DesignPack | null {
  if (!slug) return null;
  return DESIGNS[slug] ?? null;
}
`;

const OPTIONS_SRC = `export const DESIGN_OPTIONS: DesignOption[] = [
  {
    slug: "aurora-site",
    name: "Aurora — Website (Cartwright default)",
    description: "The flagship Cartwright website default.",
    mode: "website",
    premium: false,
  },
  {
    slug: "saas-dark",
    name: "SaaS Dark (futurist / cyber)",
    description: "Dark bg with indigo accents, animated grid + glow.",
    mode: "website",
    premium: false,
  },
  {
    slug: "hoptify",
    name: "Hoptify",
    description: "Parody import-from-Shopify pack.",
    mode: "webshop",
    premium: false,
  },
  {
    slug: "fable",
    name: "Fable",
    description: "Metamorphosis story page.",
    mode: "website",
    premium: true,
  },
];

export const MIXABLE_DESIGN_SLUGS: ReadonlySet<string> = new Set([
  "aurora-site",
  "aurora-shop",
  "studio",
  "jungle",
  "hoptify",
  "apex",
  "fable",
  "stillwater",
]);
`;

const LAYOUT_SRC = `import Header from "@/components/Header";
import VoiceShopMount from "@/components/voice/VoiceShopMount";
import WebMcpRegistrar from "@/components/WebMcpRegistrar";
import WelcomeGuide from "@/components/WelcomeGuide";

export default async function LocaleLayout() {
  return (
    <body>
      {brandConfig.ecommerceEnabled && brandConfig.features.webMcp && <WebMcpRegistrar />}
      <main>x</main>
    </body>
  );
}
`;

const BRAND_SRC = `  features: {
    webshop: false,
    aiStylist: true,
    newsletter: true,
    mcpPublic: true,
    webMcp: false,
  },
`;

describe("isProfile", () => {
  it("accepts light and full only", () => {
    expect(isProfile("light")).toBe(true);
    expect(isProfile("full")).toBe(true);
    expect(isProfile("lite")).toBe(false);
    expect(isProfile(undefined)).toBe(false);
  });
});

describe("light design curation invariants", () => {
  it("keeps the 8 owner-curated slugs + the 2 structural keeps", () => {
    for (const slug of [
      "aurora-site",
      "fable",
      "stillwater",
      "halo",
      "jungle",
      "meridian",
      "brutalist",
      "apex",
      "aurora-shop", // webshop-mode default (inferDesignFromIndustry)
      "studio", // shared section library (lib/builder/section-registry)
    ]) {
      expect(LIGHT_KEPT_DESIGNS).toContain(slug);
    }
  });

  it("prunes the three site packs the outgrow guides name (DRØM31-c)", () => {
    // The plain-website guide (apps/web/content/docs/getting-started/plain-website.mdx)
    // and the engine's docs/simple-site.md both tell a site owner moving to
    // light: "saas-dark, corporate-baseline and stack ship in site but not in
    // light — run `design install <slug>` first". Un-pruning one makes that
    // step wrong; change the two guides in the same PR.
    const pruned = LIGHT_PRUNED_DESIGNS.map((d) => d.slug);
    for (const slug of ["saas-dark", "corporate-baseline", "stack"]) {
      expect(pruned).toContain(slug);
      expect(LIGHT_KEPT_DESIGNS).not.toContain(slug);
      expect(LIGHT_EXCLUDED_PATHS).toContain(`designs/${slug}`);
    }
  });

  it("kept and pruned are disjoint and together name every engine pack at v0.70.0", () => {
    // A pack in neither list ships in light unnamed (crema, ember and
    // agentic-showcase did, LIGHT-UNLISTED-PACKS). The online twin in
    // scaffold-anchor-drift.test.ts reads the template at DEFAULT_REF; this
    // offline copy must move with each template bump.
    const pruned = LIGHT_PRUNED_DESIGNS.map((d) => d.slug);
    for (const slug of pruned) expect(LIGHT_KEPT_DESIGNS).not.toContain(slug);
    const named = [...LIGHT_KEPT_DESIGNS, ...pruned];
    expect(new Set(named).size, "a slug is listed twice").toBe(named.length);
    expect([...named].sort()).toEqual([...ENGINE_DESIGN_PACKS_V0_70_0].sort());
  });

  it("every pruned design dir is in the excluded-path list", () => {
    for (const { slug } of LIGHT_PRUNED_DESIGNS) {
      expect(LIGHT_EXCLUDED_PATHS).toContain(`designs/${slug}`);
    }
  });

  it("prunes the Teloz/saas agency pages (priser/cases/services)", () => {
    for (const page of ["priser", "cases", "services"]) {
      expect(LIGHT_EXCLUDED_PATHS).toContain(`app/[locale]/${page}`);
    }
  });

  it("never excludes a kept design or a core module path", () => {
    for (const rel of LIGHT_EXCLUDED_PATHS) {
      for (const kept of LIGHT_KEPT_DESIGNS) {
        expect(rel).not.toBe(`designs/${kept}`);
      }
      // Spot-guard: the audit's CORE clusters must never appear here.
      expect(rel.startsWith("lib/builder")).toBe(false);
      expect(rel.startsWith("lib/tools")).toBe(false);
      expect(rel.startsWith("lib/genome")).toBe(false);
      expect(rel.startsWith("lib/search")).toBe(false); // dynamic-import coupled — kept
      expect(rel.startsWith("prisma")).toBe(false);
    }
  });
});

describe("pruneDesignIndexSource", () => {
  const pruned = [
    { slug: "saas-dark", exportName: "saasDarkDesign" },
    { slug: "atelier", exportName: "atelierDesign" },
    { slug: "hoptify", exportName: "hoptifyDesign" },
    { slug: "editorial-ink", exportName: "editorialInkDesign" },
  ];

  it("removes import lines and map entries (quoted + bare-ident keys)", () => {
    const { src, missing } = pruneDesignIndexSource(INDEX_SRC, pruned);
    expect(missing).toEqual([]);
    expect(src).not.toContain("saasDarkDesign");
    expect(src).not.toContain("atelierDesign");
    expect(src).not.toContain("hoptifyDesign");
    expect(src).not.toContain("editorialInkDesign");
    // kept designs untouched
    expect(src).toContain(`import { auroraSiteDesign } from "./aurora-site";`);
    expect(src).toContain(`"aurora-shop": auroraShopDesign,`);
    expect(src).toContain("studio: studioDesign,");
    expect(src).toContain("fable: fableDesign,");
    expect(src).toContain("export function getDesign");
  });

  it("reports slugs it could not find without failing", () => {
    const { src, missing } = pruneDesignIndexSource(INDEX_SRC, [
      { slug: "not-a-design", exportName: "notADesign" },
    ]);
    expect(missing).toEqual(["not-a-design"]);
    expect(src).toBe(INDEX_SRC);
  });
});

describe("prunePluginsRegistrySource", () => {
  const REGISTRY_SRC = `import {
  toCatalogueEntry,
  type CartwrightPluginManifest,
} from "@/lib/plugins/spec";
import { phoneWidgetPlugin } from "./phone-widget/manifest";
import { hoptifyPlugin } from "./hoptify/manifest";
import { wishlistPlugin } from "./wishlist/manifest";

export const PLUGINS: readonly CartwrightPluginManifest[] = [
  phoneWidgetPlugin,
  hoptifyPlugin,
  wishlistPlugin,
];
`;

  it("removes a pruned plugin's import line + PLUGINS entry, keeps the rest", () => {
    const { src, missing } = prunePluginsRegistrySource(REGISTRY_SRC, [
      { slug: "hoptify", exportName: "hoptifyPlugin" },
    ]);
    expect(missing).toEqual([]);
    expect(src).not.toContain("hoptifyPlugin");
    expect(src).not.toContain(`from "./hoptify/manifest"`);
    // kept plugins untouched + array still closes cleanly
    expect(src).toContain(`import { phoneWidgetPlugin } from "./phone-widget/manifest";`);
    expect(src).toContain("phoneWidgetPlugin,");
    expect(src).toContain("wishlistPlugin,");
    expect(src).toContain("];");
  });

  it("reports unknown slugs without modifying the source", () => {
    const { src, missing } = prunePluginsRegistrySource(REGISTRY_SRC, [
      { slug: "not-a-plugin", exportName: "notAPlugin" },
    ]);
    expect(missing).toEqual(["not-a-plugin"]);
    expect(src).toBe(REGISTRY_SRC);
  });

  it("default LIGHT_PRUNED_PLUGINS de-registers hoptify + excludes its dir", () => {
    expect(LIGHT_PRUNED_PLUGINS.map((p) => p.slug)).toContain("hoptify");
    for (const p of LIGHT_PRUNED_PLUGINS) {
      expect(LIGHT_EXCLUDED_PATHS).toContain(`plugins/${p.slug}`);
    }
  });
});

describe("pruneDesignOptionsSource", () => {
  it("removes DESIGN_OPTIONS entries and mixable-set lines", () => {
    const { src, missing } = pruneDesignOptionsSource(OPTIONS_SRC, ["saas-dark", "hoptify"]);
    expect(missing).toEqual([]);
    expect(src).not.toContain(`slug: "saas-dark"`);
    expect(src).not.toContain(`slug: "hoptify"`);
    expect(src).not.toContain(`"hoptify",`); // removed from MIXABLE_DESIGN_SLUGS
    // kept entries + structure intact
    expect(src).toContain(`slug: "aurora-site"`);
    expect(src).toContain(`slug: "fable"`);
    expect(src).toContain(`"stillwater",`);
    expect(src).toContain("];");
    expect(src).toContain("]);");
  });

  it("reports unknown slugs without modifying the source", () => {
    const { src, missing } = pruneDesignOptionsSource(OPTIONS_SRC, ["nope"]);
    expect(missing).toEqual(["nope"]);
    expect(src).toBe(OPTIONS_SRC);
  });
});

describe("pruneDesignMotifsSource", () => {
  const MOTIFS_SRC = `export const DESIGN_MOTIFS: Record<string, string> = {
  apex: "orbit-mark",
  engineered: "lattice-mark",
  nocturne: "constellation-mark",
  "editorial-ink": "prism-mark",
  fable: "moth-illustration",
};
`;
  it("removes pruned keys (bare + quoted), keeps curated keys", () => {
    const out = pruneDesignMotifsSource(MOTIFS_SRC, ["engineered", "nocturne", "editorial-ink"]);
    expect(out).not.toContain("engineered");
    expect(out).not.toContain("nocturne");
    expect(out).not.toContain("editorial-ink");
    expect(out).toContain(`apex: "orbit-mark",`);
    expect(out).toContain(`fable: "moth-illustration",`);
  });
});

describe("light ships the full WebMCP surface", () => {
  // Owner decision 2026-08 (challenge-era surface): every profile keeps the
  // whole in-browser agent surface, dormant behind the default-off `webMcp`
  // flag. A partial prune broke v0.50.0-light typecheck out of the box
  // (published as 2.7.13): the engine ships nine webmcp test files and
  // cross-surface imports (the showcase imports the registrar's bindings).
  it("excludes NOTHING webmcp-shaped", () => {
    for (const rel of LIGHT_EXCLUDED_PATHS) {
      expect(/webmcp/i.test(rel), `${rel} must not be excluded`).toBe(false);
    }
  });
  it("excludes the a2a publish helper alongside its pruned module", () => {
    // scripts/publish-agent-card.ts imports ../lib/a2a — shipping it with the
    // module pruned broke typecheck on every light scaffold (2.7.10–2.7.12).
    expect(LIGHT_EXCLUDED_PATHS).toContain("scripts/publish-agent-card.ts");
  });
});

describe("prunePackageJsonForLight", () => {
  const PKG_SRC = JSON.stringify(
    {
      name: "cartwright",
      scripts: { dev: "next dev", "db:setup": "tsx scripts/db-setup.ts" },
      dependencies: {
        "@ai-sdk/openai": "^3.0.65",
        "@ai-sdk/openai-compatible": "^2.0.48",
        next: "16.2.6",
      },
      devDependencies: {
        "fast-check": "^4.8.0",
        "ts-node": "^10.9.2",
        typescript: "^5.7.0",
      },
    },
    null,
    2,
  ) + "\n";

  it("removes exactly the proven-orphan deps, keeps everything else", () => {
    const { src, missing } = prunePackageJsonForLight(PKG_SRC);
    expect(missing).toEqual([]);
    const pkg = JSON.parse(src);
    expect(pkg.dependencies["@ai-sdk/openai"]).toBeUndefined();
    expect(pkg.devDependencies["fast-check"]).toBeUndefined();
    expect(pkg.devDependencies["ts-node"]).toBeUndefined();
    // near-miss names + the rest of the tree are untouched
    expect(pkg.dependencies["@ai-sdk/openai-compatible"]).toBe("^2.0.48");
    expect(pkg.dependencies.next).toBe("16.2.6");
    expect(pkg.devDependencies.typescript).toBe("^5.7.0");
    expect(pkg.scripts["db:setup"]).toBe("tsx scripts/db-setup.ts");
    // keeps the repo's package.json formatting convention
    expect(src.endsWith("\n")).toBe(true);
  });

  it("reports deps the template no longer has without failing", () => {
    const slim = JSON.stringify({ dependencies: { next: "16.2.6" } });
    const { src, missing } = prunePackageJsonForLight(slim);
    expect(missing).toEqual([
      ...LIGHT_PRUNED_DEPENDENCIES,
      ...LIGHT_PRUNED_DEV_DEPENDENCIES,
    ]);
    expect(JSON.parse(src).dependencies.next).toBe("16.2.6");
  });

  it("leaves invalid JSON untouched (fail-soft)", () => {
    const broken = "{ not json";
    const { src, missing } = prunePackageJsonForLight(broken);
    expect(src).toBe(broken);
    expect(missing.length).toBeGreaterThan(0);
  });
});

describe("pruneLockfileForLight", () => {
  // Mirrors the real pnpm-lock.yaml v9 shapes: quoted scoped key in the root
  // importer, bare keys, a packages section, and a snapshots section whose
  // 6-space dep lines carry the version on the SAME line (must not match).
  const LOCK_SRC = `lockfileVersion: '9.0'

importers:

  .:
    dependencies:
      '@ai-sdk/openai':
        specifier: ^3.0.65
        version: 3.0.65(zod@4.4.3)
      next:
        specifier: 16.2.6
        version: 16.2.6(react-dom@19.2.4(react@19.2.4))(react@19.2.4)
    devDependencies:
      fast-check:
        specifier: ^4.8.0
        version: 4.8.0
      ts-node:
        specifier: ^10.9.2
        version: 10.9.2(@swc/core@1.15.40)(@types/node@20.19.41)(typescript@5.9.3)
      typescript:
        specifier: ^5.7.0
        version: 5.9.3

packages:

  '@ai-sdk/openai@3.0.65':
    resolution: {integrity: sha512-x}
    peerDependencies:
      zod: ^3.25.76 || ^4.1.8

  ts-node@10.9.2:
    resolution: {integrity: sha512-y}

snapshots:

  effect@3.20.0:
    dependencies:
      fast-check: 3.23.2
`;

  it("removes only the root-importer entries, never packages/snapshots", () => {
    const { src, missing } = pruneLockfileForLight(LOCK_SRC);
    expect(missing).toEqual([]);
    // importer entries gone
    expect(src).not.toContain("specifier: ^3.0.65");
    expect(src).not.toContain("specifier: ^4.8.0");
    expect(src).not.toContain("specifier: ^10.9.2");
    // neighbours intact
    expect(src).toContain("specifier: 16.2.6");
    expect(src).toContain("specifier: ^5.7.0");
    // packages + snapshots sections untouched (pnpm tolerates extras)
    expect(src).toContain("'@ai-sdk/openai@3.0.65':");
    expect(src).toContain("ts-node@10.9.2:");
    expect(src).toContain("fast-check: 3.23.2");
  });

  it("reports names missing from the importer section without failing", () => {
    const { src, missing } = pruneLockfileForLight(LOCK_SRC, ["not-a-dep"]);
    expect(missing).toEqual(["not-a-dep"]);
    expect(src).toBe(LOCK_SRC);
  });
});

describe("patchBrandConfigForLightContent", () => {
  it("flips only the newsletter flag", () => {
    const out = patchBrandConfigForLightContent(BRAND_SRC);
    expect(out).toContain("newsletter: false");
    expect(out).toContain("aiStylist: true");
    expect(out).toContain("mcpPublic: true");
  });
});

describe("applyLightProfile (filesystem)", () => {
  it("only edits lockfile entries for dependencies removed from this template", () => {
    const dir = mkdtempSync(join(tmpdir(), "cw-light-current-deps-"));
    try {
      writeFileSync(
        join(dir, "package.json"),
        JSON.stringify({
          dependencies: { next: "16.2.6" },
          devDependencies: { "fast-check": "^4.8.0" },
        }),
      );
      writeFileSync(
        join(dir, "pnpm-lock.yaml"),
        `lockfileVersion: '9.0'\n\nimporters:\n\n  .:\n    dependencies:\n      next:\n        specifier: 16.2.6\n        version: 16.2.6\n    devDependencies:\n      fast-check:\n        specifier: ^4.8.0\n        version: 4.8.0\n\npackages:\n`,
      );

      const report = applyLightProfile(dir);
      expect(report.warnings.filter((warning) => warning.includes("pnpm-lock.yaml"))).toEqual([]);
      expect(readFileSync(join(dir, "pnpm-lock.yaml"), "utf8")).not.toContain("specifier: ^4.8.0");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("removes excluded paths, applies codemods, writes the profile marker", () => {
    const dir = mkdtempSync(join(tmpdir(), "cw-light-"));
    try {
      // Minimal scaffold with one representative of each prune category.
      const files: Record<string, string> = {
        "lib/a2a/jwt.ts": "export {};",
        "lib/ucp/oauth.ts": "export {};",
        "lib/webmcp/paths.ts": "export {};",
        "lib/hoptify/migrate.ts": "export {};",
        "components/WebMcpRegistrar.tsx": "export default function X() { return null; }",
        "designs/saas-dark/index.ts": "export const saasDarkDesign = {};",
        "designs/aurora-site/index.ts": "export const auroraSiteDesign = {};",
        "designs/index.ts": INDEX_SRC,
        "designs/options.ts": OPTIONS_SRC,
        "app/[locale]/layout.tsx": LAYOUT_SRC,
        "brand.config.ts": BRAND_SRC,
        "tests/unit/ucp-oauth.test.ts": "// pruned",
        "package.json": JSON.stringify({
          dependencies: { "@ai-sdk/openai": "^3.0.65", next: "16.2.6" },
          devDependencies: { "fast-check": "^4.8.0", "ts-node": "^10.9.2" },
        }),
      };
      for (const [rel, content] of Object.entries(files)) {
        mkdirSync(join(dir, dirname(rel)), { recursive: true });
        writeFileSync(join(dir, rel), content);
      }

      const report = applyLightProfile(dir);

      // removed
      expect(existsSync(join(dir, "lib/a2a"))).toBe(false);
      expect(existsSync(join(dir, "lib/ucp"))).toBe(false);
      expect(existsSync(join(dir, "lib/webmcp"))).toBe(true); // WebMCP ships
      expect(existsSync(join(dir, "lib/hoptify"))).toBe(false);
      expect(existsSync(join(dir, "components/WebMcpRegistrar.tsx"))).toBe(true); // WebMCP ships
      expect(existsSync(join(dir, "designs/saas-dark"))).toBe(false);
      expect(existsSync(join(dir, "tests/unit/ucp-oauth.test.ts"))).toBe(false);
      // kept
      expect(existsSync(join(dir, "designs/aurora-site/index.ts"))).toBe(true);

      // codemods applied
      const idx = readFileSync(join(dir, "designs/index.ts"), "utf8");
      expect(idx).not.toContain("saasDarkDesign");
      // Layout is BYTE-IDENTICAL on the WebMCP axis: no codemod touches it
      // any more (the registrar mount ships, gated on the default-off flag).
      const layout = readFileSync(join(dir, "app/[locale]/layout.tsx"), "utf8");
      expect(layout).toBe(LAYOUT_SRC);
      const brand = readFileSync(join(dir, "brand.config.ts"), "utf8");
      expect(brand).toContain("newsletter: false");
      const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
      expect(pkg.dependencies["@ai-sdk/openai"]).toBeUndefined();
      expect(pkg.devDependencies["fast-check"]).toBeUndefined();
      expect(pkg.devDependencies["ts-node"]).toBeUndefined();
      expect(pkg.dependencies.next).toBe("16.2.6");

      // marker
      const marker = JSON.parse(readFileSync(join(dir, ".cartwright/profile.json"), "utf8"));
      expect(marker.profile).toBe("light");
      expect(marker.removedPaths ?? marker.excludedPaths).toContain("lib/a2a");
      expect(marker.prunedDependencies).toContain("@ai-sdk/openai");
      expect(report.removedPaths).toContain("lib/a2a");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("is fail-soft on an empty directory (warnings, no throw)", () => {
    const dir = mkdtempSync(join(tmpdir(), "cw-light-empty-"));
    try {
      const report = applyLightProfile(dir);
      expect(report.removedPaths).toEqual([]);
      expect(report.warnings.length).toBeGreaterThan(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("lightProfileNote", () => {
  it("leads with the one-sentence pitch and the recovery paths", () => {
    const note = lightProfileNote();
    expect(note).toContain("a real site: design, database, backend — live in minutes");
    expect(note).toContain("cartwright design install");
    expect(note).toContain("--profile full");
  });
});
