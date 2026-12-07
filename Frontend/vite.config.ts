import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    port: 5173,
    // Bind IPv4 + IPv6 so http://127.0.0.1:5173 and http://localhost:5173 both work on Windows.
    host: true,
    proxy: {
      "/api": {
        // Use 127.0.0.1 (not localhost) — avoids Windows IPv6 proxy ECONNREFUSED to the backend.
        target: "http://127.0.0.1:4000",
        changeOrigin: true,
      },
      "/socket.io": {
        target: "http://127.0.0.1:4000",
        changeOrigin: true,
        ws: true,
      },
    },
  },
});
