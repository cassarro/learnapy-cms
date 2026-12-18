import { defaultClientConditions, defaultServerConditions, type UserConfig } from "vite";

/** Resolve workspace packages from TypeScript source in tests (see docs/ARCHITECTURE.md §2). */
export const sourceConditions: UserConfig = {
  resolve: { conditions: ["@learnapy/source", ...defaultClientConditions] },
  ssr: { resolve: { conditions: ["@learnapy/source", ...defaultServerConditions] } },
};
