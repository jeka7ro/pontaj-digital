import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

function getBuildMeta() {
    let gitSha = ''
    try {
        gitSha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
            .toString()
            .trim()
    } catch {
        const envSha = process.env.RENDER_GIT_COMMIT || process.env.COMMIT_REF || ''
        gitSha = envSha ? envSha.slice(0, 7) : ''
    }
    const buildDate = new Date().toLocaleString('ro-RO', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    })
    return {
        version: gitSha ? `v${pkg.version} (${gitSha})` : `v${pkg.version}`,
        shortVersion: `v${pkg.version}`,
        date: buildDate,
    }
}

const buildMeta = getBuildMeta()

export default defineConfig({
    plugins: [
        react(),
    ],
    define: {
        __APP_VERSION__: JSON.stringify(buildMeta.version),
        __APP_SHORT_VERSION__: JSON.stringify(buildMeta.shortVersion),
        __BUILD_DATE__: JSON.stringify(buildMeta.date),
    },
    server: {
        port: 5173,
        proxy: {
            '/api': {
                target: 'http://127.0.0.1:6001',
                changeOrigin: true
            }
        }
    }
})
