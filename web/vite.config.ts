import { defineConfig } from "vite";

export default defineConfig({
  server: {
    // The hotel list lives outside web/, because the Python agent reads it too.
    fs: { allow: [".", "../shared"] },
    proxy: {
      "/token": {
        target: "http://127.0.0.1:8080",
        changeOrigin: true,
      },
    },
  },
});
