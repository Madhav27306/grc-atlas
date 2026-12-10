import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { grcApiPlugin } from './server/grcApi.ts'

export default defineConfig({
  plugins: [react(), grcApiPlugin()],
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    fileParallelism: false,
  },
})
