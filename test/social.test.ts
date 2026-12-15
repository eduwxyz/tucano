import { describe, expect, it } from 'vitest'
import { cleanLinks, handleOf, linkOf } from '../src/shared/social'

describe('an author’s networks', () => {
  it('takes the handle with or without @, or the profile’s address, and nothing else', () => {
    expect(handleOf('x', '@analima')).toBe('analima')
    expect(handleOf('x', 'https://twitter.com/analima?s=20')).toBe('analima')
    expect(handleOf('instagram', 'instagram.com/ana.lima/')).toBe('ana.lima')
    expect(handleOf('linkedin', 'https://www.linkedin.com/in/ana-lima-123')).toBe('ana-lima-123')
    expect(handleOf('youtube', 'youtube.com/@AnaLima')).toBe('AnaLima')
    expect(handleOf('github', 'eduwxyz')).toBe('eduwxyz')
    expect(handleOf('x', 'https://evil.example/analima')).toBeUndefined()
    expect(handleOf('x', 'javascript:alert(1)')).toBeUndefined()
    expect(handleOf('github', '-bad-')).toBeUndefined()
  })

  it('makes the address itself, and keeps only known networks with good handles', () => {
    expect(linkOf('youtube', 'AnaLima')).toBe('https://www.youtube.com/@AnaLima')
    expect(linkOf('linkedin', 'ana-lima')).toBe('https://www.linkedin.com/in/ana-lima')
    expect(cleanLinks({ x: 'analima', site: 'https://evil.example', github: 'a b', tiktok: 'ana.lima' })).toEqual({ x: 'analima', tiktok: 'ana.lima' })
    expect(cleanLinks('nope')).toEqual({})
  })
})
