import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

describe('frontend Docker ignore rules', () => {
  const entries = readFileSync(path.resolve(__dirname, '../.dockerignore'), 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))

  it.each(['node_modules/', 'dist/', '.env', '.env.*'])('excludes %s', (entry) => {
    expect(entries).toContain(entry)
  })

  it('keeps the files npm ci needs', () => {
    for (const needed of ['package.json', 'package-lock.json', '.npmrc']) {
      expect(entries).not.toContain(needed)
    }
  })
})
