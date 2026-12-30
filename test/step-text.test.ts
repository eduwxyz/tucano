import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { setLang } from '../src/shared/lang'
import { commandStep, describedAs, execSummary, keyArg, maskSecrets, resultOutput, resultSummary, sqlIn } from '../src/core/step-text'
import { keptAt, longAt } from './helpers/cuts'

beforeAll(() => setLang('en'))
afterAll(() => setLang('pt'))

describe('keyArg: the argument that says what a call did', () => {
  it('picks the SQL, the path or the search over the rest', () => {
    expect(keyArg({ warehouse_id: 'abc', statement: 'select 1' })).toBe('select 1')
    expect(keyArg({ limit: 10, Query: 'tucano' })).toBe('tucano')
    expect(keyArg({ path: '/tmp/a.csv', encoding: 'utf8' })).toBe('/tmp/a.csv')
  })
  it('falls back to the first text argument, never the reason the agent gave', () => {
    expect(keyArg({ _motivo: 'because', catalog: 'main' })).toBe('main')
    expect(keyArg({ flag: true })).toBeUndefined()
  })
  it('keeps a long statement whole up to a cap', () => {
    expect(keyArg({ sql: 'x'.repeat(5000) })!.length).toBe(4001)
  })
})

const ends = (most: number): string[] => keptAt(most).map((kept) => `${kept}…`)

describe('a long text in a step', () => {
  it('is cut with no half of an emoji', () => {
    expect(longAt(4000).map((sql) => keyArg({ sql }))).toStrictEqual(ends(4000))
    expect(longAt(120).map((text) => resultSummary(text))).toStrictEqual(ends(120))
    expect(longAt(16_000).map((text) => resultOutput(text, ''))).toStrictEqual(ends(16_000))
    expect(longAt(80).map((description) => describedAs({ description }))).toStrictEqual(ends(80))
  })
})

describe('resultSummary: a result in a few words', () => {
  it('counts rows of CSV, TSV and Markdown tables', () => {
    expect(resultSummary('region,total\nSul,120\nSudeste,340')).toBe('2 rows')
    expect(resultSummary('a\tb\n1\t2')).toBe('1 row')
    expect(resultSummary('| a | b |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |\n| 5 | 6 |')).toBe('3 rows')
  })
  it('counts rows of SQL answers in JSON, Databricks shapes included', () => {
    expect(resultSummary(JSON.stringify({ manifest: { total_row_count: 1200 }, result: { data_array: [[1]] } }))).toBe('1,200 rows')
    expect(resultSummary(JSON.stringify({ result: { data_array: [[1], [2], [3]] } }))).toBe('3 rows')
    expect(resultSummary(JSON.stringify([{ id: 1 }, { id: 2 }]))).toBe('2 items')
  })
  it('says how long a long text is, and shows a short one', () => {
    expect(resultSummary('a\nb\nc\nd\ne')).toBe('5 lines of text')
    expect(resultSummary('Created issue ENG-12')).toBe('Created issue ENG-12')
    expect(resultSummary('   ')).toBe('No result')
  })
  it('says when the result was cut', () => {
    expect(resultSummary('id,name\n1,a\n2,b\n[… result cut at 40 KB: the rest didn\'t come through.]')).toBe('2 rows (cut)')
  })
})

// Made-up tokens, built so secret scanners don't take them for real ones.
const DAPI = ['dapi', '0123456789abcdef'.repeat(2)].join('')

describe('maskSecrets: a step never shows a secret', () => {
  const masked = (t: string): string => maskSecrets(t)
  it('masks token and password flags, headers and variables', () => {
    expect(masked(`databricks api get /api/2.0/clusters/list --token ${DAPI}`)).toBe('databricks api get /api/2.0/clusters/list --token ••••')
    expect(masked('psql --password="hunter2" -h db')).toBe('psql --password=•••• -h db')
    expect(masked('curl -H "Authorization: Bearer abc.def.ghi" https://x.cloud.databricks.com')).toBe('curl -H "Authorization: Bearer ••••" https://x.cloud.databricks.com')
    expect(masked('DATABRICKS_TOKEN=dapiXYZ databricks fs ls')).toBe('DATABRICKS_TOKEN=•••• databricks fs ls')
    expect(masked('export AWS_SECRET_ACCESS_KEY="abc/def"')).toBe('export AWS_SECRET_ACCESS_KEY=••••')
    expect(masked('mysql -u root -phunter2 -e "select 1"')).toBe('mysql -u root -p•••• -e "select 1"')
    expect(masked('psql postgres://app:s3cret@db:5432/main')).toBe('psql postgres://app:••••@db:5432/main')
  })
  it('masks tokens by their shape and in JSON or YAML output', () => {
    expect(masked(`using ${DAPI}-2 now`)).toBe('using •••• now')
    expect(masked('ghp_' + 'a'.repeat(36))).toBe('••••')
    expect(masked('{"host": "x", "token": "abc123"}')).toBe('{"host": "x", "token": "••••"}')
    expect(masked('password: abc123')).toBe('password: ••••')
  })
  // What a file read or a command prints (an .env, a key, a config), now that the whole output is kept.
  it('masks a name that is the word alone or has more after it, and what an .env holds', () => {
    expect(masked('PASSWORD=hunter2hunter2')).toBe('PASSWORD=••••')
    expect(masked('TOKEN=abcd1234abcd1234')).toBe('TOKEN=••••')
    expect(masked('export API_KEY="abcd1234"')).toBe('export API_KEY=••••')
    expect(masked('STRIPE_SECRET_KEY=whatever123')).toBe('STRIPE_SECRET_KEY=••••')
    expect(masked('DB_PASS=hunter2 SMTP_PASS="x y"')).toBe('DB_PASS=•••• SMTP_PASS=••••')
    expect(masked('credentials=abc123')).toBe('credentials=••••')
    expect(masked('GET /hook?token=abc123&api_key=def456&page=2')).toBe('GET /hook?token=••••&api_key=••••&page=2')
    expect(masked('{"secret_key": "abc123", "name": "x"}')).toBe('{"secret_key": "••••", "name": "x"}')
    expect(masked('AccountKey=abc123==;EndpointSuffix=core.windows.net')).toBe('AccountKey=••••;EndpointSuffix=core.windows.net')
    expect(masked('redis://:hunter2@cache:6379/0')).toBe('redis://:••••@cache:6379/0')
    expect(masked('curl -u ana:hunter2 https://api.example.org')).toBe('curl -u ana:•••• https://api.example.org')
  })
  it('masks more tokens by their shape, and a private key whole', () => {
    for (const secret of ['sk_' + 'live_51ABCdefGHIjklMNOpqrSTUvwx', 'rk_' + 'test_51ABCdefGHIjklMNOpqrSTUvwx', 'whsec_' + 'AbCdEfGhIjKlMnOpQrStUvWxYz012345', 'xapp-' + '1-A0123456789-0123456789', 'npm_' + 'a'.repeat(36), 'hf_' + 'b'.repeat(34), 'SG.' + 'c'.repeat(22) + '.' + 'd'.repeat(43), 're_AbCd1234_' + 'e'.repeat(24), 'sb_secret_' + 'f'.repeat(30), 'ya29.' + 'g'.repeat(40)])
      expect(masked(`key ${secret} here`), secret).toBe('key •••• here')
    const pem = '-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAE\nbm9uZQAAAAAAAAABAAAAMwAAAAtzc2gtZWQy\n-----END OPENSSH PRIVATE KEY-----'
    expect(masked(`before\n${pem}\nafter`)).toBe('before\n••••\nafter')
    expect(masked('-----BEGIN RSA PRIVATE KEY-----\nMIIEow cut short')).toBe('••••')
    expect(masked('-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----')).toContain('MIIB')
  })
  it('leaves ordinary commands alone', () => {
    for (const c of ['mkdir -p /tmp/out', 'databricks -p prod fs ls dbfs:/', 'ssh -p 2222 host', 'echo $max_tokens', 'select author from books', 'tests passed=12 failed=0', 'http://host:8080/a@b', 'curl -L https://example.org/a:b']) expect(masked(c)).toBe(c)
  })

  // The core waits while a step is masked: a long run of word characters (base64, a hash, a minified
  // line) used to take seconds on 40 KB.
  it('masks a long text in a blink, whatever it is made of', () => {
    for (const s of ['a'.repeat(40_000), 'QUJD'.repeat(10_000), 'a.'.repeat(20_000), 'a-'.repeat(20_000), 'mysql '.repeat(7000), 'x://a:'.repeat(7000), 'token'.repeat(8000), 'curl '.repeat(8000), '-----BEGIN PRIVATE KEY-----\n'.repeat(1400), 'pass_'.repeat(8000)]) {
      const t0 = performance.now()
      maskSecrets(s)
      expect(performance.now() - t0).toBeLessThan(250)
    }
  })
})

describe('sqlIn and commandStep: the SQL inside a command', () => {
  it('finds it after --statement, -e, -c, in --json, and in a heredoc', () => {
    expect(sqlIn('databricks sql execute --warehouse-id abc --statement "select * from main.sales.orders limit 10"')).toBe('select * from main.sales.orders limit 10')
    expect(sqlIn(`psql -h db -c 'SELECT count(*) FROM t'`)).toBe('SELECT count(*) FROM t')
    expect(sqlIn(`databricks api post /api/2.0/sql/statements --json '{"warehouse_id": "w1", "statement": "select 1 as \\"x\\""}'`)).toBe('select 1 as "x"')
    expect(sqlIn("databricks-query <<'SQL'\nselect region, sum(total)\nfrom main.sales.daily\ngroup by 1\nSQL")).toBe('select region, sum(total)\nfrom main.sales.daily\ngroup by 1')
    expect(sqlIn('python -c "print(1)"')).toBeUndefined()
    expect(sqlIn('ls -la')).toBeUndefined()
  })
  it('shows the SQL, masked, with the command line as the detail; or the whole command', () => {
    expect(commandStep('DATABRICKS_TOKEN=dapiX databricks sql execute --statement "select 1"')).toEqual({ sql: true, input: 'select 1', detail: 'DATABRICKS_TOKEN=•••• databricks sql execute --statement "…"' })
    expect(commandStep('cat a.csv | wc -l')).toEqual({ sql: false, input: 'cat a.csv | wc -l', detail: '' })
  })
})

describe('resultOutput: masked output kept behind the summary', () => {
  it('keeps long text masked and skips output already shown verbatim', () => {
    const long = 'line 1\nline 2\nline 3\nline 4\ntoken: abc123'
    expect(resultOutput(long, resultSummary(long))).toBe('line 1\nline 2\nline 3\nline 4\ntoken: ••••')
    expect(resultOutput('Created issue ENG-12', resultSummary('Created issue ENG-12'))).toBeUndefined()
    expect(resultOutput('   ', 'No result')).toBeUndefined()
  })
  it('keeps long single-line output when the summary was clipped', () => {
    const line = 'a'.repeat(150)
    expect(resultOutput(line, resultSummary(line))).toBe(line)
  })
  it('clips very large outputs to a bounded preview', () => {
    const huge = 'x'.repeat(20_000)
    const out = resultOutput(huge, resultSummary(huge))!
    expect(out.length).toBe(16_001)
    expect(out.endsWith('…')).toBe(true)
  })
})

describe('execSummary: how a command ended', () => {
  it('counts the rows a CLI printed, keeps the masked stdout, or says it printed nothing', () => {
    const box = '+--------+-------+\n| region | total |\n+--------+-------+\n| Sul    |   120 |\n| Norte  |    80 |\n+--------+-------+'
    expect(execSummary(`exit code 0\n--- stdout ---\n${box}`, false)).toEqual({ output: '2 rows', whole: box })
    expect(execSummary('exit code 0\n--- stdout ---\nid,name\n1,a', false)).toEqual({ output: '1 row', whole: 'id,name\n1,a' })
    expect(execSummary('exit code 0\n--- stdout ---\nline 1\nline 2\nline 3\nline 4', false)).toEqual({
      output: '4 lines of text',
      whole: 'line 1\nline 2\nline 3\nline 4'
    })
    expect(execSummary('exit code 0\n--- stdout ---\nok', false)).toEqual({ output: 'ok' })
    expect(execSummary(`exit code 0\n--- stdout ---\nline 1\nline 2\nline 3\ntoken=${DAPI}`, false)).toEqual({
      output: '4 lines of text',
      whole: 'line 1\nline 2\nline 3\ntoken=••••'
    })
    expect(execSummary('exit code 0\n(no output)', false)).toEqual({ output: 'No output' })
  })
  it('gives the exit code and the end of stderr on failure, masked', () => {
    expect(execSummary(`exit code 1\n--- stderr ---\nretrying...\nError: Invalid access token ${DAPI}`, true)).toEqual({
      error: 'exit code 1: retrying...\nError: Invalid access token ••••'
    })
  })
})
