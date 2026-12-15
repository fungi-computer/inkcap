import { defineConfig, mergeConfig } from "vitest/config";
import shared from "../../vitest.config.mjs";

// Native worker streams preserve diagnostics through Vitest's console-RPC teardown race.
export default mergeConfig(
  shared,
  defineConfig({ test: { disableConsoleIntercept: true } }),
);
