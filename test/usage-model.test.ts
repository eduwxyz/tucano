// What the usage data may say of a model someone typed and of the computer: the public part of a name, and no more.
import { describe, expect, it } from 'vitest'
import { cardForUsage, chipForUsage, memoryForUsage, systemForUsage } from '../src/shared/usage-hardware'
import { modelNameForUsage } from '../src/shared/usage-model'

describe('a model’s name', () => {
  it('of a published one goes whole', () => {
    for (const name of ['sonnet', 'gpt-5.6-luna', 'anthropic/claude-sonnet-4.5', 'openrouter/deepseek/deepseek-v3.1', 'qwen3-coder:30b', 'gemini-3-pro', 'llama3.1:8b', 'gpt-4o-mini', 'claude-sonnet-4-5-20250929', 'us.anthropic.claude-opus-4', 'mixtral-8x7b-instruct', 'o3-mini', 'z-ai/glm-4.6'])
      expect(modelNameForUsage(name)).toBe(name)
    expect(modelNameForUsage('unsloth/Qwen3-30B-A3B-GGUF:Q4_K_M')).toBe('unsloth/qwen3-30b-a3b-gguf:q4_k_m')
  })

  const hidden: [string, string][] = [
    ['acme/llama-3-juridico', 'llama-3-*'],
    ['ft:gpt-4o:acme:contratos:8xYz', 'gpt-4o-*'],
    ['/Users/ana/modelos/qwen3-coder-30b.gguf', 'qwen3-coder-30b-*'],
    ['C:\\Users\\ana\\gemma-3', 'gemma-3-*'],
    ['https://ia.acme.com.br/v1/gpt-4o', 'gpt-4o-*'],
    ['192.168.0.10:8000/llama3', 'llama3-*'],
    ['ana@acme.com/gemma', 'gemma-*'],
    ['gpt-11987654321', 'gpt-*'],
    ['claude-ana-souza', 'claude-*'],
    ['modelo-da-empresa', 'other'],
    ['sk-proj-abc123', 'other'],
    ['', 'other']
  ]
  for (const [name, said] of hidden)
    it(`leaves out what is someone's: ${name || '(empty)'}`, () => {
      expect(modelNameForUsage(name)).toBe(said)
      expect(modelNameForUsage(said)).toBe(said) // checked again as it leaves
    })
})

describe('the computer', () => {
  it('is what it is sold as', () => {
    const chips: [string, string][] = [
      ['Apple M2 Pro', 'Apple M2 Pro'],
      ['Apple M4', 'Apple M4'],
      ['12th Gen Intel(R) Core(TM) i7-1260P', 'Intel Core i7-1260P'],
      ['Intel(R) Core(TM) Ultra 7 155H', 'Intel Core Ultra 7 155H'],
      ['AMD Ryzen 7 5800X 8-Core Processor', 'AMD Ryzen 7 5800X'],
      ['Intel(R) Xeon(R) CPU E5-2680 v4 @ 2.40GHz', 'Intel Xeon'],
      ['QEMU Virtual CPU of ana-souza', 'other'],
      ['', 'other']
    ]
    for (const [raw, said] of chips) expect([chipForUsage(raw), chipForUsage(said)]).toEqual([said, said])
    const cards: [string, string][] = [
      ['ANGLE (NVIDIA, NVIDIA GeForce RTX 5060 Direct3D11 vs_5_0 ps_5_0, D3D11)', 'NVIDIA RTX 5060'],
      ['ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Pro, Unspecified Version)', 'Apple M2 Pro'],
      ['ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x000046A6) Direct3D11)', 'Intel Iris'],
      ['ANGLE (AMD, AMD Radeon RX 6700 XT Direct3D11)', 'AMD Radeon RX 6700'],
      ['Google SwiftShader', 'software'],
      ['placa da Ana', 'other']
    ]
    for (const [raw, said] of cards) expect([cardForUsage(raw), cardForUsage(said)]).toEqual([said, said])
  })

  it('has the memory it was sold with, and the system people know', () => {
    expect([15.6, 16, 7.7, 31.9, 900].map((gb) => memoryForUsage(gb * 1024 ** 3))).toEqual([16, 16, 8, 32, 1024])
    expect([systemForUsage('mac', '25.3.0'), systemForUsage('mac', '24.6.0'), systemForUsage('windows', '10.0.26100'), systemForUsage('windows', '10.0.19045'), systemForUsage('linux', '6.8.0-49-generic')]).toEqual(['26.3', '15.6', '11', '10', '6.8'])
  })
})
