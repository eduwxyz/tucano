// A model's name as the usage data may carry it (docs/telemetry.md). The app's own go by their id; any other is
// typed by a person or named by their gateway, so it may hold a company, a client, an address or a folder. Only
// words known from published models get through, one by one: the makers, the families, the sizes. From the first
// word that isn't one, the rest is a star: "acme/llama-3-juridico" leaves as "llama-3-*", and a name with
// nothing known in it as "other". A family missing here shows up as "other" until it's added.

// What says which model it is. With a number stuck to it (qwen3, gpt4o), it's the same family.
const FAMILIES = words(`
  aion apertus arcee astra aya baichuan bamba bitnet bloom chatglm chatgpt claude codestral codegemma codellama codegeex
  command commander composer cogito cydonia dbrx deepcoder deephermes deepseek devstral dolphin doubao ernie exaone fable
  falcon fugu gemini gemma glm goliath gpt granite grok haiku hermes hunyuan hy inkling intellect internlm jamba kimi
  laguna lfm ling llama llava longcat luna lyria magistral mai mercury mimo minimax ministral mistral mixtral molmo morph
  muse mythomax nemo nemotron nova olmo opus orca palmyra phi pixtral qianfan qvq qwen qwq reka ring rnj sabia seed
  pickle smollm solar sol sonar sonnet starcoder step terra tinyllama trinity tulu vicuna voxtral wizardlm yi zephyr
  ember glimmer wonder voyage whisper flux relace arrow savant recraft wan bge gliner sakana macaron morph
`)
// OpenAI's o1, o3 and o4: a family that is a letter and a number.
const O_SERIES = /^o[1-9]$/
// Who publishes or serves models to anyone.
const MAKERS = words(`
  ai21 aihubmix alibaba amazon anthropic antigravity azure baidu baseten bedrock bytedance cerebras chutes cline cloudflare
  cohere copilot cortecs cursor dashscope databricks deepinfra fireworks friendli github google groq huggingface hf
  hyperbolic ibm inception inference jan kilo litellm llamacpp lmstudio meta microsoft minimaxai mistralai modelscope
  moonshot moonshotai nebius novita nousresearch nvidia ollama openai opencode opencodego openrouter parasail perplexity
  poe requesty sambanova scaleway siliconflow stepfun synthetic tencent thudm together togetherai unsloth upstage venice
  vercel vertex vllm volcengine xai xiaomi zai zhipu zhipuai bartowski mlx community org
  z ai x aws accounts models inclusionai thinkingmachines spacexai bfl labs us eu au jp global apac
`)
// How big, how fast, what for, and how it was packed.
const KINDS = words(`
  abliterated a air alpha audio auto awq base beta bf16 bnb chat code coder codex coding compact customtools default dev distill duo dwq e2b e4b
  economy edge embed embedding exl2 exp experimental fast flash flashx fp16 fp4 fp8 free full gguf gptq high highspeed image instant instruct int4
  int8 it k large latest lite live lightning long low m math max medium micro mini mlx model multimodal nano next non omni open oss plus preview
  prime pro prover qat reasoner reasoning research rerank router s scout maverick small spark speciale super safeguard tee text thinking think
  tiny tts turbo ultra ultrafast uncensored v versatile vision vl web xhigh xl
`)
// A version, a size or a date: 4, 4.5, v3.1, 70b, 30b, a3b, 8x7b, 128k, m2.5, r1, q4, 20251101. Never four numbers and
// dots (an address), nor a long run of digits.
const NUMBER = /^(?:[vrkmaq]?\d{1,4}(?:\.\d{1,2})?(?:[bkmteov]|x\d{1,3}b)?|20[23]\d(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]))$/
// A cloud's way of naming one: us.anthropic.claude. Letters only, so an address with its port or a version isn't one.
const DOTTED = /^[a-z]+(?:\.[a-z]+)+$/
const PIECES = /([-_/\\:@ ]+)/

function words(list: string): ReadonlySet<string> {
  return new Set(list.split(/\s+/).filter(Boolean))
}

const isFamily = (w: string): boolean => {
  if (DOTTED.test(w)) return w.split('.').some(isFamily)
  if (FAMILIES.has(w) || O_SERIES.test(w)) return true
  const stuck = /^([a-z]+)(\d.*)$/.exec(w)
  return !!stuck && FAMILIES.has(stuck[1]!) && NUMBER.test(stuck[2]!)
}
const isKnown = (w: string): boolean => (DOTTED.test(w) ? w.split('.').every(isKnown) : isFamily(w)) || MAKERS.has(w) || KINDS.has(w) || NUMBER.test(w)

export function modelNameForUsage(name: string | undefined): string {
  const raw = (name ?? '').trim().toLowerCase()
  if (!raw || raw.length > 200) return 'other'
  // Words and what is between them, in turns: a word at each even place.
  const parts = raw.replace(/\.gguf$/, '').split(PIECES)
  const from = parts.findIndex((w, i) => i % 2 === 0 && isFamily(w))
  if (from < 0) return 'other'
  let unknown = parts.findIndex((w, i) => i % 2 === 0 && w !== '' && !isKnown(w))
  if (unknown < 0 && !raw.startsWith('/')) return tidy(parts.join(''))
  // From the family on, up to the first word that says something else.
  const rest = parts.slice(from)
  unknown = rest.findIndex((w, i) => i % 2 === 0 && !isKnown(w))
  const kept = unknown < 0 ? rest : rest.slice(0, unknown - 1)
  return `${tidy(kept.join(''))}-*`
}
const tidy = (s: string): string => s.replace(/\s+/g, '-').replace(/^[-_/\\:@]+|[-_/\\:@]+$/g, '').slice(0, 80)
