import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/**
 * Serves the api/ functions during `npm run dev`, so local development works
 * the same as on Vercel. Keys are read from .env on the server side only.
 */
function devApi(env: Record<string, string>): Plugin {
  return {
    name: 'speak-faster-dev-api',
    configureServer(server) {
      server.middlewares.use('/api/suggest', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405
          res.end()
          return
        }
        let body = ''
        req.on('data', (chunk: Buffer) => {
          body += chunk.toString()
        })
        req.on('end', () => {
          void (async () => {
            const mod = (await server.ssrLoadModule('/api/suggest.ts')) as typeof import('./api/suggest.ts')
            let raw: unknown = null
            try {
              raw = JSON.parse(body)
            } catch {
              raw = null
            }
            const result = await mod.handleSuggest(raw, {
              GROQ_API_KEY: env.GROQ_API_KEY,
              GROQ_MODEL: env.GROQ_MODEL,
              GEMINI_API_KEY: env.GEMINI_API_KEY,
              GEMINI_API_KEYS: env.GEMINI_API_KEYS,
              GEMINI_MODEL: env.GEMINI_MODEL,
            })
            res.statusCode = result.status
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify(result.body))
          })()
        })
      })

      server.middlewares.use('/api/results', (_req, res) => {
        void (async () => {
          const mod = (await server.ssrLoadModule('/api/results.ts')) as typeof import('./api/results.ts')
          const result = await mod.handleResults({
            FLAGSMITH_API_URL: env.FLAGSMITH_API_URL,
            FLAGSMITH_ENVIRONMENT_KEY: env.FLAGSMITH_ENVIRONMENT_KEY || env.VITE_FLAGSMITH_ENVIRONMENT_KEY,
            FLAGSMITH_EXPERIMENT_ID: env.FLAGSMITH_EXPERIMENT_ID,
            FLAGSMITH_ADMIN_API_KEY: env.FLAGSMITH_ADMIN_API_KEY,
            FLAGSMITH_ADMIN_TOKEN: env.FLAGSMITH_ADMIN_TOKEN,
          })
          res.statusCode = result.status
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify(result.body))
        })()
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  // Empty prefix: loads server secrets too, but only into this server process, never the bundle.
  const env = loadEnv(mode, process.cwd(), '')
  return {
    plugins: [react(), tailwindcss(), devApi(env)],
    resolve: {
      alias: {
        '@': `${import.meta.dirname}/src`,
      },
    },
    build: { chunkSizeWarningLimit: 1200 },
    server: {
      // Self-hosted Flagsmith behind the app's own address: one public link carries both.
      proxy: {
        '/flagsmith': {
          target: env.FLAGSMITH_PROXY_TARGET || 'http://127.0.0.1:8000',
          changeOrigin: true,
          rewrite: (path: string) => path.replace(/^\/flagsmith/, ''),
        },
      },
      // Accept requests that arrive through a Cloudflare tunnel address.
      allowedHosts: ['.trycloudflare.com', 'localhost', '127.0.0.1'],
    },
  }
})
