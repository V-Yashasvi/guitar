import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],

  server: {
    // The camera needs a secure context. `localhost` counts; a bare LAN IP does not.
    host: true,
  },

  test: {
    // The domain layer is pure (no DOM), so tests run fast in Node.
    environment: "node",
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
  },
});
