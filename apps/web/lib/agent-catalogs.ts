import { SITE_URL } from './agent-resources';

/**
 * The two machine-readable catalogues that describe this origin to an agent.
 *
 * Both are indexes, not new capability. Everything they point at already
 * shipped — `/openapi.json`, `/llms.txt`, `/llms-full.txt`, the docs — and an
 * agent simply had no standard place to look for it. That constraint is what
 * keeps these honest, and it is the rule for editing them: **an entry may only
 * name a resource this origin actually serves.** A catalogue that advertises an
 * endpoint which 404s is worse than no catalogue, because a caller wastes a
 * request AND stops trusting the rest of the file.
 *
 * This origin now DOES host an MCP server, so the ARD catalogue names it. It
 * did not until the server shipped, and the test that used to assert the
 * catalogues stayed silent about `/api/mcp` was right for exactly as long as
 * that was true — advertising an endpoint before it answers is the failure this
 * file exists to prevent. The rule is unchanged; the fact underneath it moved.
 *
 * Note the scale difference the entry states outright: this server is four
 * read-only tools. Every scaffolded *shop* serves the full tool registry at
 * `/api/mcp` on its own domain.
 */

/**
 * The trust manifest attached to every ARD entry.
 *
 * ARD §5.1 makes exactly one field required: `identity`, a cryptographic
 * workload identifier — "a SPIFFE ID, DID, **or HTTPS FQDN URI**" — whose trust
 * domain must align with the domain in the entry's `urn:air:` namespace. An
 * HTTPS URI on the same domain is the honest form for a site that has TLS and
 * no workload-identity infrastructure: the binding is real, and it is exactly as
 * strong as it claims to be.
 *
 * `attestations` and `signature` are OPTIONAL and deliberately absent. We hold
 * no SOC2 or HIPAA audit and publish no detached JWS, and a manifest asserting
 * either would be a forgery with a schema around it — worse than no manifest,
 * because the whole point of the object is that a client can rely on it.
 *
 * `provenance` states the one lineage fact that is verifiable by anyone: this
 * site is published from a public repository they can go and read.
 */
const TRUST_MANIFEST = {
  identity: 'https://cartwright.app',
  identityType: 'https',
  provenance: [
    {
      relation: 'publishedFrom',
      sourceId: 'https://github.com/Teloz1870/cartwright-app',
    },
  ],
} as const;

/**
 * Where ARD v0.91 §5.1 publishes the catalogue, and the v0.9 path it replaced.
 *
 * A v0.91 consumer MUST fetch `ard.json` (and MUST follow a `rel="ard"` link);
 * `ai-catalog.json` is the predecessor a consumer MAY still read. Both serve the
 * one object below through `aiCatalogResponse()`, so they cannot drift apart.
 */
export const ARD_CATALOG_PATH = '/.well-known/ard.json';
export const ARD_PREDECESSOR_PATH = '/.well-known/ai-catalog.json';

/**
 * Agentic Resource Discovery catalogue — agenticresourcediscovery.org, ARD v0.91.
 *
 * `specVersion` is the version of this manifest's own format, written the way
 * the spec's examples write it. It is NOT the ARD spec version (that is v0.91).
 *
 * `representativeQueries` (ARD §4.2, SHOULD, 2–5 per entry) are questions a
 * user might ask that the entry can answer. Each one must be answerable by THAT
 * resource as it ships today — a sample query that promises a capability the
 * resource lacks is the same lie as a URL that 404s.
 */
export const AI_CATALOG = {
  specVersion: '1.0',
  host: {
    displayName: 'Cartwright',
    identifier: 'cartwright.app',
    trustManifest: TRUST_MANIFEST,
  },
  entries: [
    {
      identifier: 'urn:air:cartwright.app:doc:llms-index',
      displayName: 'Cartwright agent index',
      type: 'text/plain',
      url: `${SITE_URL}/llms.txt`,
      description:
        'Start here: what Cartwright is, an explicit "when to use this" section naming the jobs it fits and the jobs it does not, and an index of every documentation page.',
      representativeQueries: [
        'What is Cartwright and when should I use it?',
        'Which jobs is Cartwright the wrong tool for?',
        'How do I scaffold a plain website with no database using Cartwright?',
      ],
      trustManifest: TRUST_MANIFEST,
    },
    {
      identifier: 'urn:air:cartwright.app:api:public',
      displayName: 'Cartwright public HTTP API',
      type: 'application/vnd.oai.openapi+json',
      url: `${SITE_URL}/openapi.json`,
      description:
        'OpenAPI 3.1 description of the public endpoints served by cartwright.app: published CLI version, Plus access-key verification, design-gallery counts and the contact surfaces. No authentication required.',
      representativeQueries: [
        'Which create-cartwright version is published on npm right now?',
        'How do I verify a Cartwright Plus access key over HTTP?',
        'How many likes has each design in the Cartwright gallery received?',
        'How can I send a message to the Cartwright maintainers through an API?',
      ],
      trustManifest: TRUST_MANIFEST,
    },
    {
      identifier: 'urn:air:cartwright.app:server:mcp',
      displayName: 'Cartwright documentation MCP server',
      type: 'application/mcp-server+json',
      url: `${SITE_URL}/api/mcp`,
      description:
        'Streamable HTTP MCP server, unauthenticated and read-only: documentation search, the design-pack catalogue, the published CLI version, and a fit/no-fit summary of the engine.',
      // One per tool: search_docs, list_designs, describe_engine, get_cli_version.
      representativeQueries: [
        'Search the Cartwright documentation for how API keys and scopes work.',
        'Which Cartwright design packs are built for a webshop, and which are Pro-tier?',
        'Is Cartwright a good fit for a site that sells by quote instead of a cart?',
        'What is the latest published version of create-cartwright?',
      ],
      trustManifest: TRUST_MANIFEST,
    },
    {
      identifier: 'urn:air:cartwright.app:doc:corpus',
      displayName: 'Cartwright documentation corpus',
      type: 'text/plain',
      url: `${SITE_URL}/llms-full.txt`,
      description:
        'Every documentation page concatenated as one plain-text document, for ingestion in a single fetch instead of a crawl.',
      representativeQueries: [
        'Give me the complete Cartwright documentation as one text file.',
        'How does a Cartwright shop charge a customer in their own currency?',
        'How do I create an API key so an AI agent can call a Cartwright shop\'s tools?',
      ],
      trustManifest: TRUST_MANIFEST,
    },
  ],
} as const;

/**
 * The one response both catalogue paths serve — same body, same headers. It is
 * an index of resources this origin already serves; it adds no capability.
 */
export function aiCatalogResponse(): Response {
  return Response.json(AI_CATALOG, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400',
    },
  });
}

/**
 * RFC 9727 API catalog, expressed as an RFC 9264 linkset.
 *
 * `anchor` is the API's identifier rather than a fetchable page — RFC 9727
 * anchors the API itself, and the link relations hang off it. `service-desc` is
 * the machine description (our OpenAPI document); `service-doc` is the
 * human-readable documentation.
 */
export const API_CATALOG = {
  linkset: [
    {
      anchor: `${SITE_URL}/api`,
      'service-desc': [
        {
          href: `${SITE_URL}/openapi.json`,
          type: 'application/json',
          title: 'OpenAPI 3.1 description',
        },
      ],
      'service-doc': [
        {
          href: `${SITE_URL}/docs/api/api-keys`,
          type: 'text/html',
          title: 'API keys and the tool surface',
        },
      ],
    },
  ],
} as const;

/**
 * The media type RFC 9727 specifies for the catalog. Stated in full, profile
 * included — a bare `application/linkset+json` is a different, weaker claim.
 */
export const API_CATALOG_CONTENT_TYPE =
  'application/linkset+json;profile="https://www.rfc-editor.org/info/rfc9727"';
