import { defineConfig } from 'vite';

export default defineConfig({
  root: 'src/web',
  build: { outDir: '../../dist/web', emptyOutDir: true },
  server: {
    host: true,
    // 개발 중 웹 UI(vite)에서 브리지 서버의 WebSocket으로 프록시
    proxy: { '/ws': { target: 'ws://localhost:8787', ws: true } }
  }
});
