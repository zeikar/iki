import { readFileSync } from "node:fs";
import path from "node:path";
import { configDefaults, defineConfig } from "vitest/config";

// Resolve workspace packages to their source so tests run without a build step,
// mirroring the tsconfig `paths` aliases.
const resolvePackage = (p: string) => path.resolve(__dirname, p);

const mcpVersion = JSON.parse(
  readFileSync(path.resolve(__dirname, "packages/mcp/package.json"), "utf8"),
) as { version: string };

export default defineConfig({
  // Mirrors the tsup `define` so @ikijs/mcp's server version is the real one
  // under test too, instead of throwing on an undeclared global.
  define: { __MCP_VERSION__: JSON.stringify(mcpVersion.version) },
  test: {
    globals: true,
    environment: "node",
    // `iki-char/` is git-ignored scratch; a test left there is not the repo's.
    exclude: [...configDefaults.exclude, "iki-char/**"],
    // An async @ikijs/mcp test that rigs a model or renders one takes up to 60 s
    // under CI coverage, and the same test twice as long on one runner as on
    // another (sync tests are never cut).
    testTimeout: 120_000,
    coverage: {
      // Not v8: its block coverage runs the pixel loops several times slower,
      // the test helpers' too; this instruments `include` alone.
      provider: "istanbul",
      all: true,
      include: ["packages/*/src/**/*.ts"],
      exclude: [
        ...(configDefaults.coverage.exclude ?? []),
        // Re-export barrels and the WebGL player (needs a real GL context).
        "packages/*/src/index.ts",
        "packages/engine/src/player.ts",
        // Runs only in a browser (the page script behind render_poses).
        "packages/mcp/src/render-page.ts",
        // Process entry / stdio transport — can't be unit-tested.
        "packages/mcp/src/cli.ts",
        // The illustration cut's pixel passes: their tests
        // (illustration-cut.*.test.ts) run without coverage (`pnpm test:cut`),
        // since coverage slows those loops and a cut is long without it.
        // `pnpm test` runs them after the rest for the same load: six cuts at
        // once starve the render tests' browser of its 30 s to start.
        "packages/mcp/src/illustration-cut.ts",
        "packages/mcp/src/illustration-features.ts",
      ],
      reporter: ["text", "json-summary", "html"],
      thresholds: {
        statements: 60,
        branches: 75,
        functions: 80,
        lines: 60,
      },
    },
  },
  resolve: {
    alias: [
      {
        find: "@ikijs/format",
        replacement: resolvePackage("packages/format/src/index.ts"),
      },
      {
        find: "@ikijs/engine",
        replacement: resolvePackage("packages/engine/src/index.ts"),
      },
      {
        find: "@ikijs/editor",
        replacement: resolvePackage("packages/editor/src/index.ts"),
      },
    ],
  },
});
