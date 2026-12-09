/* global process */
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// 开发代理：worktree 以 VITE_API_BASE=/api 启动时，浏览器只访问 Vite 一个端口，
// /api 由 Vite 转发到 DEV_API_TARGET（默认共享开发后端 3002），Mac 隧道无需为每个后端单独转发。
// master 默认仍直连 .env.development 的 http://127.0.0.1:3002，不经过此代理。
const devApiTarget = process.env.DEV_API_TARGET || 'http://127.0.0.1:3002'
// worktree 使用独立后端时把 session cookie 限定在 /api 路径，避免与 master（同为 127.0.0.1）的登录互相覆盖。
const isolateCookie = process.env.DEV_ISOLATE_COOKIE === '1'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: devApiTarget,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
        ...(isolateCookie ? { cookiePathRewrite: { '/': '/api' } } : {}),
      },
    },
  },
})
