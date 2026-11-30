import { defaultCache } from "@serwist/next/worker";
import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import {
  CacheFirst,
  ExpirationPlugin,
  NetworkFirst,
  Serwist,
  StaleWhileRevalidate,
} from "serwist";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

const precacheList: (PrecacheEntry | string)[] = [
  ...(self.__SW_MANIFEST || []),
  { url: "/offline", revision: "1" },
  { url: "/privacy", revision: "1" },
  { url: "/terms", revision: "1" },
  { url: "/brand/icon-mark.png", revision: "1" },
  { url: "/fonts/PlusJakartaSans-Regular.ttf", revision: "1" },
  { url: "/fonts/PlusJakartaSans-SemiBold.ttf", revision: "1" },
  { url: "/fonts/PlusJakartaSans-Bold.ttf", revision: "1" },
];

const CACHE_VERSION = "v24";
const PAGES_HTML_CACHE = `pages-html-cache-${CACHE_VERSION}`;
const PAGES_RSC_CACHE = `pages-rsc-cache-${CACHE_VERSION}`;

// Plugin to ensure navigation responses are authentic, successful pages, never redirects, /welcome, or /auth/*
const navigationCachePlugin = {
  cacheWillUpdate: async ({
    request,
    response,
  }: {
    request: Request;
    response: Response;
  }) => {
    if (!response || response.status !== 200) return null;
    if (response.redirected) return null;

    try {
      const reqUrl = new URL(request.url);
      const respUrl = new URL(response.url || request.url);

      // Final URL path must strictly equal the requested path (no hidden client/server redirects)
      if (reqUrl.pathname !== respUrl.pathname) return null;

      // Never cache /welcome, /auth/* or redirected sign-in surfaces
      if (
        reqUrl.pathname === "/welcome" ||
        reqUrl.pathname.startsWith("/auth/") ||
        respUrl.pathname === "/welcome" ||
        respUrl.pathname.startsWith("/auth/")
      ) {
        return null;
      }
    } catch {
      return null;
    }

    return response;
  },
};

const serwist = new Serwist({
  precacheEntries: precacheList,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: false,
  runtimeCaching: [
    // 1. Navigation requests (PRD section 8): Network-first with 3s timeout, then cache, fallback to /offline
    {
      matcher: ({ request, url: { pathname } }) =>
        request.mode === "navigate" &&
        pathname !== "/welcome" &&
        !pathname.startsWith("/auth/"),
      handler: new NetworkFirst({
        cacheName: PAGES_HTML_CACHE,
        networkTimeoutSeconds: 3,
        plugins: [navigationCachePlugin],
      }),
    },
    // 2. Next.js App Router RSC payloads
    {
      matcher: ({ request, url: { pathname }, sameOrigin }) =>
        sameOrigin &&
        !pathname.startsWith("/api/") &&
        !pathname.startsWith("/auth/") &&
        pathname !== "/welcome" &&
        request.headers.get("RSC") === "1",
      handler: new NetworkFirst({
        cacheName: PAGES_RSC_CACHE,
        networkTimeoutSeconds: 3,
        plugins: [
          navigationCachePlugin,
          new ExpirationPlugin({
            maxEntries: 64,
            maxAgeSeconds: 86400,
          }),
        ],
      }),
    },
    // 3. Next.js static bundles and scripts
    {
      matcher: ({ url: { pathname } }) => pathname.startsWith("/_next/static/"),
      handler: new CacheFirst({
        cacheName: "next-static-js-assets",
        plugins: [
          new ExpirationPlugin({
            maxEntries: 128,
            maxAgeSeconds: 31536000,
          }),
        ],
      }),
    },
    // 4. Web fonts
    {
      matcher: ({ url: { hostname, pathname } }) =>
        hostname.includes("fonts.gstatic.com") ||
        hostname.includes("fonts.googleapis.com") ||
        /\.(?:eot|otf|ttc|ttf|woff|woff2|font.css)$/i.test(pathname),
      handler: new CacheFirst({
        cacheName: "static-font-assets",
        plugins: [
          new ExpirationPlugin({
            maxEntries: 16,
            maxAgeSeconds: 31536000,
          }),
        ],
      }),
    },
    // 5. Static icons and images
    {
      matcher: ({ url: { pathname } }) =>
        /\.(?:jpg|jpeg|gif|png|svg|ico|webp)$/i.test(pathname),
      handler: new StaleWhileRevalidate({
        cacheName: "static-image-assets",
        plugins: [
          new ExpirationPlugin({
            maxEntries: 64,
            maxAgeSeconds: 2592000,
          }),
        ],
      }),
    },
    ...defaultCache,
  ],
  fallbacks: {
    entries: [
      {
        url: "/offline",
        matcher({ request }) {
          return request.mode === "navigate";
        },
      },
    ],
  },
});

serwist.addEventListeners();

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.map((key) => {
          if (
            (key.startsWith("pages-html-cache") && key !== PAGES_HTML_CACHE) ||
            (key.startsWith("pages-rsc-cache") && key !== PAGES_RSC_CACHE)
          ) {
            return caches.delete(key);
          }
          return undefined;
        }),
      ),
    ),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});
