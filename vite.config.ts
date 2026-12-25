import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  base: '/roofline-lab/',
  plugins: [react()],
  test: { include: ['tests/{golden,unit}/**/*.test.ts'] },
})
