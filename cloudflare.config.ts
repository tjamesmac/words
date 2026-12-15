import type { CloudflareConfig } from "cf/config";

export default {
  worker: {
    name: "words",
    compatibilityDate: "2026-12-08",
    observability: {
      enabled: true,
    },
    assets: {
      notFoundHandling: "single-page-application",
    },
  },
} satisfies CloudflareConfig;
