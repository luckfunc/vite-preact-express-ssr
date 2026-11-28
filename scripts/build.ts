import { build } from 'vite';

// SSR 先生成页面样式依赖，client 再统一打包浏览器资源。
await build({ build: { ssr: true } });
await build();
