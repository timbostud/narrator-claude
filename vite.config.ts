import { defineConfig } from "vite";

// Cross-origin isolation enables multi-threaded WASM inference (much faster TTS).
const isolation = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "credentialless",
};

export default defineConfig({
  base: "./",
  server: { headers: isolation, host: true },
  preview: { headers: isolation },
  worker: { format: "es" },
  optimizeDeps: { exclude: ["onnxruntime-web", "phonemizer", "kokoro-js"] },
  build: { target: "es2022", chunkSizeWarningLimit: 4000 },
});
