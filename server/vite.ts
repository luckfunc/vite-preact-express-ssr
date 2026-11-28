import { createServer } from 'vite';
import { root } from './env.js';

// 只由开发流程加载；导出的实例一定已初始化成功。
export const vite = await createServer({
  root,
  appType: 'custom',
  server: {
    middlewareMode: true,
    ws: { port: Number(process.env.HMR_PORT ?? 24678) },
  },
});
