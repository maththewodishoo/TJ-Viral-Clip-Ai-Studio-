import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    host: "0.0.0.0",
    hmr: false,
    // Only the local hosts plus any explicitly supplied preview hostname are
    // accepted; never a blanket allowlist.
    allowedHosts: [
      "localhost",
      "127.0.0.1",
      ...(process.env.VITE_ALLOWED_HOSTS?.split(",")
        .map((host) => host.trim())
        .filter(Boolean) ?? []),
    ],
  },
  build: {
    outDir: "dist",
    sourcemap: false,
    rollupOptions: {
      output: {
        // Keep the React runtime and icon set in their own long-lived chunks so
        // studio pages cache well on repeat mobile visits.
        manualChunks: {
          react: ["react", "react-dom", "react-router-dom"],
          icons: ["lucide-react"],
        },
      },
    },
  },
});
