import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Compiles the CLI once so CLI tests don't each run ts-node.
    globalSetup: ["./test/global-setup.ts"],
    // Setup hooks create Git repositories and run the CLI; on slow or busy
    // machines (and CI runners) 10 seconds, the default, isn't always enough.
    hookTimeout: 60_000,
  },
});
