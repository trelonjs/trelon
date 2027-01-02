import type { Metadata } from "next";

export const siteConfig = {
  name: "Trelon",
  url: "https://trelon.dev",
  locale: "en_US",
  twitterSite: "@trelonjs",
  twitterCreator: "@KaziAhmedDev",
} as const;

const OG_IMAGE_WIDTH = 1200;
const OG_IMAGE_HEIGHT = 630;

export const defaultOgImage = {
  url: "/og/pages/home/image.webp",
  alt: "Trelon: Type-Safe File-Based Routing for REST APIs",
  width: OG_IMAGE_WIDTH,
  height: OG_IMAGE_HEIGHT,
  type: "image/webp",
} as const;

export function createPageMetadata(opts: {
  title: string;
  description: string;
  path: string;
  image: string;
  imageAlt: string;
  openGraphTitle?: string;
  openGraphDescription?: string;
}): Metadata {
  const canonical = new URL(opts.path, siteConfig.url).toString();
  const ogTitle = opts.openGraphTitle ?? opts.title;
  const ogDescription = opts.openGraphDescription ?? opts.description;
  const fullImageUrl = opts.image.startsWith("http")
    ? opts.image
    : new URL(opts.image, siteConfig.url).toString();

  const image = {
    url: fullImageUrl,
    width: OG_IMAGE_WIDTH,
    height: OG_IMAGE_HEIGHT,
    alt: opts.imageAlt,
    type: "image/webp",
  };

  return {
    title: opts.title,
    description: opts.description,
    alternates: {
      canonical,
    },
    openGraph: {
      title: ogTitle,
      description: ogDescription,
      url: canonical,
      type: "website",
      siteName: siteConfig.name,
      locale: siteConfig.locale,
      images: [image],
    },
    twitter: {
      card: "summary_large_image",
      site: siteConfig.twitterSite,
      creator: siteConfig.twitterCreator,
      title: ogTitle,
      description: ogDescription,
      images: [image],
    },
  };
}

export const homeMetadata = createPageMetadata({
  title: "Trelon: Type-Safe File-Based REST APIs Compiled to Hono",
  description:
    "Type-safe, file-based REST APIs compiled to standard Hono. Cascading layout state, branch-scoped middleware enforced by tsc, and manifest-inferred client RPC.",
  openGraphDescription:
    "Type-safe, file-based REST APIs compiled to standard Hono. Cascading layout state, branch-scoped middleware enforced by tsc, and manifest-inferred client RPC.",
  path: "/",
  image: "/og/pages/home/image.webp",
  imageAlt: "Trelon: Type-Safe File-Based REST APIs Compiled to Hono",
});

export const docsOpenGraphDescriptions: Record<string, string> = {
  "": "Type-safe, file-based REST APIs compiled to standard Hono. Cascading layout state, branch-scoped middleware enforced by tsc, and manifest-inferred client RPC.",
  "tutorials/quickstart":
    "Scaffold a production-ready typed Trelon API in under two minutes with create-trelon, Vite HMR, and routes.gen.ts.",
  "tutorials/build-a-protected-api":
    "End-to-end tutorial: wire dual-layer createContext(), cascade auth state in folder layouts, guard branches with middleware(), validate with Zod, and call via @trelon/client.",
  "guides/getting-started/application":
    "Configure your Trelon server with defineTrelon() in src/server.ts, mount a basePath, attach context with createContext(), and register runtime plugins.",
  "guides/getting-started/routing":
    "Create endpoints: file naming, verb suffixes, dynamic and optional params, catch-all splats, and multi-method routes with t.any() and t.all().",
  "guides/pipeline/layouts":
    "Wrap a URL subtree with shared middleware using $.ts, admin.ts, pathless _group layouts, and breakout routes.",
  "guides/pipeline/middlewares":
    "Write reusable middleware with middleware(), attach it to a layout or a single route with .use(), and use .requires<>() so tsc rejects mis-mounted guards.",
  "guides/responses/onion-transforms":
    "Intercept, mutate, and wrap downstream Web Responses in onion-style middleware with await next(), and adapt native Hono middleware with t.hono().",
  "guides/data-flow/helper-extraction":
    "Split large route handlers into small, testable functions using inferred RouteContext types from your route builder.",
  "guides/data-flow/cascading-types":
    "Pass typed data from a layout to child routes: next({ ... }) cascades serializable state, next.provide({ ... }) injects services, both fully inferred.",
  "guides/pipeline/validation":
    "Validate path params, query strings, JSON bodies, and multipart file uploads using Zod, Valibot, ArkType, or any Standard Schema v1 library.",
  "guides/responses/error-handling":
    "Customize 422 ValidationError envelopes in middleware try/catch, and handle unhandled crashes and 404s with defineTrelon()'s onError and notFound options.",
  "guides/responses/response":
    "Return data from a handler: reply helpers, streaming, SSE payloads, cookies, and compile-time .returns() contracts.",
  "guides/client/typed-client":
    "Call your Trelon API from any frontend or Node/Edge service using @trelon/client with zero OpenAPI codegen.",
  "guides/client/tanstack-query":
    "Turn a Trelon typed client into TanStack Query keys, queryOptions, and mutationOptions with @trelon/tanstack-query — no hand-written keys, no OpenAPI codegen.",
  "guides/pipeline/built-in-middlewares":
    "Configure first-party Trelon middleware for CORS, JWT/JWKS authentication, security headers, CSRF, body limits, ETags, Server-Timing, and compression.",
  "ecosystem/scaffolding":
    "Every create-trelon flag: framework, template, deployment preset, host pass-through, validator, database, logger, and agent skill.",
  "ecosystem/manual-installation":
    "Add Trelon to an existing project: install the packages, configure Vite and TypeScript, and write your first route.",
  "ecosystem/host-passthrough-migration":
    "Adopt Trelon incrementally without rewriting your existing Express, Fastify, Hono, or Elysia backend using host pass-through.",
  "guides/deployment-and-testing/deployment":
    "Build and deploy Trelon to Node.js, Bun, Deno, Cloudflare Workers, Vercel, AWS Lambda, and Netlify.",
  "guides/deployment-and-testing/testing":
    "Test Trelon routes with Vitest: call the compiled app in-process with app.request(), swap boot services with defineTrelon, and assert on validated input and response contracts.",
  "guides/api-design":
    "Design resourceful REST URLs, keep handlers thin by moving guards into atomic middleware, and know when extraction has gone too far.",
  "ecosystem/frameworks/tanstack-start":
    "Mount a file-based Trelon REST API under /api in TanStack Start, with typed client calls in loaders and TanStack Query.",
  "ecosystem/frameworks/nextjs":
    "Mount a file-based Trelon REST API under /api in Next.js 15+ App Router using @trelon/plugin/next.",
  "ecosystem/frameworks/nuxt":
    "Mount a file-based Trelon REST API under /api in a Nuxt 4 app with a typed client for pages and composables.",
  "ecosystem/frameworks/sveltekit":
    "Mount a file-based Trelon REST API under /api in a SvelteKit app with a typed client for load functions and components.",
  "ecosystem/frameworks/react-router":
    "Mount a file-based Trelon REST API under /api in a React Router framework-mode app with a typed client for loaders.",
  "how-it-works/architecture":
    "How a Trelon application is assembled: the TanStack-inspired mental model and the split between src/server.ts and the generated routes.gen.ts manifest.",
  "how-it-works/request-lifecycle":
    "The compiled onion pipeline every request runs through, and the four handler facets that replace a single flattened context object.",
  "how-it-works/type-safety-model":
    "Why Trelon uses literal path strings, how LayoutHierarchy cascades types down the filesystem, phased builder lockouts, and manifest-inferred RPC types.",
  "reference/file-conventions":
    "Complete lookup reference for Trelon filesystem routing: verb suffixes, flat vs. nested routes, dynamic/optional params, splats, layouts, breakouts, and escapes.",
  "reference/router-api":
    "Complete API reference for @trelon/router: defineTrelon, createContext, fluent RouteBuilder chaining, reply helpers, stream helpers, and core types.",
  "reference/client-api":
    "Complete API reference for @trelon/client: createClient options, fetch interop, formBody utilities, and end-to-end TypeScript types.",
  "reference/plugin":
    "Configure Trelon across Vite, Next.js, Nitro, Webpack, Rspack, Rollup, Rolldown, and Esbuild.",
  "reference/inertia":
    "Render typed React pages from Trelon routes with Inertia.js v3. Share layout props, handle form errors, and enable server rendering with Nitro.",
  "reference/openapi": "OpenAPI 3.1 generation and Scalar API reference for @trelon/openapi.",
  "reference/mcp":
    "Model Context Protocol (MCP) tool exposure and Streamable HTTP plugin for @trelon/mcp.",
  "reference/cli": "Reference for trelon generate, trelon.config.ts, and CI typecheck workflows.",
  "reference/troubleshooting":
    "Map common Trelon compiler errors, runtime failures, and 4xx/5xx responses to their cause and fix.",
};

export const docsImageAlts: Record<string, string> = {
  "": "Trelon Docs: Type-Safe, File-Based REST APIs Compiled to Hono",
  "tutorials/quickstart": "Trelon Docs: Quickstart Tutorial",
  "tutorials/build-a-protected-api": "Trelon Docs: Build a Protected API End-to-End",
  "guides/getting-started/application": "Trelon Docs: Application Definition and Context",
  "guides/getting-started/routing": "Trelon Docs: Creating Routes",
  "guides/pipeline/layouts": "Trelon Docs: Layouts and Directory State",
  "guides/pipeline/middlewares": "Trelon Docs: Reusable Middleware and Preconditions",
  "guides/responses/onion-transforms": "Trelon Docs: Onion Response Transforms and Hono Interop",
  "guides/data-flow/helper-extraction": "Trelon Docs: Extracting Typed Handler Helpers",
  "guides/data-flow/cascading-types": "Trelon Docs: Cascading Typed State and Services",
  "guides/pipeline/validation": "Trelon Docs: Standard Schema Input Validation",
  "guides/responses/error-handling": "Trelon Docs: Validation and Global Error Handling",
  "guides/responses/response": "Trelon Docs: Reply Helpers, Streaming, and Cookies",
  "guides/client/typed-client": "Trelon Docs: Manifest-Inferred Typed Client SDK",
  "guides/client/tanstack-query": "Trelon Docs: TanStack Query Adapter",
  "guides/pipeline/built-in-middlewares":
    "Trelon Docs: Built-in CORS, JWT, JWKS, and Security Middleware",
  "ecosystem/scaffolding": "Trelon Docs: create-trelon Scaffolding Flags",
  "ecosystem/manual-installation": "Trelon Docs: Manual Installation",
  "ecosystem/host-passthrough-migration": "Trelon Docs: Incremental Host Pass-Through Migration",
  "guides/deployment-and-testing/deployment":
    "Trelon Docs: Standalone and Nitro Multi-Cloud Deployment",
  "guides/deployment-and-testing/testing": "Trelon Docs: Testing Routes with Vitest",
  "guides/api-design": "Trelon Docs: REST API Design and Middleware Budget",
  "ecosystem/frameworks/tanstack-start": "Trelon Docs: TanStack Start Fullstack Integration",
  "ecosystem/frameworks/nextjs": "Trelon Docs: Next.js App Router Fullstack Integration",
  "ecosystem/frameworks/nuxt": "Trelon Docs: Nuxt Fullstack Integration",
  "ecosystem/frameworks/sveltekit": "Trelon Docs: SvelteKit Fullstack Integration",
  "ecosystem/frameworks/react-router": "Trelon Docs: React Router Fullstack Integration",
  "how-it-works/architecture": "Trelon Docs: Architecture and Application Assembly",
  "how-it-works/request-lifecycle": "Trelon Docs: Request Lifecycle and Handler Facets",
  "how-it-works/type-safety-model": "Trelon Docs: Compile-Time Type-Safety Model",
  "reference/file-conventions": "Trelon Docs: Filesystem Routing Conventions Reference",
  "reference/router-api": "Trelon Docs: @trelon/router API Reference",
  "reference/client-api": "Trelon Docs: @trelon/client API Reference",
  "reference/plugin": "Trelon Docs: @trelon/plugin and Bundlers Reference",
  "reference/inertia": "Trelon Docs: @trelon/inertia for Inertia.js v3 and React",
  "reference/openapi": "Trelon Docs: @trelon/openapi OpenAPI 3.1 and Scalar Reference",
  "reference/mcp": "Trelon Docs: @trelon/mcp Model Context Protocol Reference",
  "reference/cli": "Trelon Docs: @trelon/cli Reference",
  "reference/troubleshooting": "Trelon Docs: Troubleshooting Errors and Responses",
};

export function createDocsPageMetadata(opts: {
  title: string;
  description: string;
  slugKey: string;
  image: string;
}): Metadata {
  const pageTitle = `${opts.title} | Trelon Docs`;
  const path = opts.slugKey ? `/docs/${opts.slugKey}` : "/docs";
  const ogDesc = docsOpenGraphDescriptions[opts.slugKey] || opts.description;
  const imgAlt = docsImageAlts[opts.slugKey] || `Trelon Docs: ${opts.title}`;

  return createPageMetadata({
    title: pageTitle,
    description: opts.description,
    openGraphTitle: pageTitle,
    openGraphDescription: ogDesc,
    path,
    image: opts.image,
    imageAlt: imgAlt,
  });
}

export const rootMetadata: Metadata = {
  metadataBase: new URL(siteConfig.url),
  applicationName: siteConfig.name,
  icons: {
    icon: [
      {
        url: "/favicon.ico",
        sizes: "32x32",
      },
      {
        url: "/favicon.svg",
        type: "image/svg+xml",
      },
      {
        url: "/favicon-16x16.png",
        sizes: "16x16",
        type: "image/png",
      },
      {
        url: "/favicon-32x32.png",
        sizes: "32x32",
        type: "image/png",
      },
    ],
    apple: [
      {
        url: "/apple-touch-icon.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  },
  manifest: "/site.webmanifest",
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    siteName: siteConfig.name,
    locale: siteConfig.locale,
    type: "website",
    images: [defaultOgImage],
  },
  twitter: {
    card: "summary_large_image",
    site: siteConfig.twitterSite,
    creator: siteConfig.twitterCreator,
    images: [defaultOgImage],
  },
};
