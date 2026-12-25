import { defineConfig } from 'drizzle-kit'

/** 表を変えたら bunx drizzle-kit generate で migrations/ に SQL を足す */
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/server/schema.ts',
  out: './migrations',
})
