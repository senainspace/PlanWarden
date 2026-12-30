import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: {
    // During development the page comes from Vite and the API from the Go server.
    proxy: { "/api": "http://localhost:8080", "/samples": "http://localhost:8080" },
  },
});
