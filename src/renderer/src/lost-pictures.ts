// Pictures of a conversation that the network lost, asked for again
// (components/Picture.tsx). The browser asks for each one once. One question at
// a time for all of them: when the server doesn't answer about one, the others
// wait too, so a page full of pictures asks no more than a page with one.

// How long before each new request. After the last one, only the network coming
// back or the person asks.
const WAITS_MS = [1000, 2000, 4000, 8000, 16_000]
// How many of them go by before the page says that the picture didn't come. It
// goes on asking meanwhile.
const PATIENCE = 3
// The ones to be asked about this soon after one that had no answer.
const TOGETHER_MS = 1000
const ANSWER_MS = 5000
// How long a picture that the server has may take before the person can ask for
// it again. It may still come.
const COMES_MS = 10_000
const NEVER = Number.POSITIVE_INFINITY
// A proxy in front of the server that takes no HEAD: asking for the picture
// itself will tell.
const NO_HEAD = new Set([405, 501])
// Refusals that end by themselves, as the server's own mistakes do.
const PASSING = new Set([408, 425, 429])

export interface PictureNews {
  // The server has it: time to ask for it again.
  onHere: () => void
  // It was asked for again and is taking long.
  onLate: () => void
  // It didn't come, and the person should know. Said each time.
  onMissing: () => void
}

export interface WatchedPicture {
  // The person wants it now.
  ask: () => void
  // It came, or it isn't on the page anymore.
  forget: () => void
  // The browser says that it has none.
  lose: () => void
}

interface LostPicture extends PictureNews {
  // The server has it, and the browser is bringing it.
  coming: boolean
  due: number
  tries: number
  url: string
}

// The desktop app reads its pictures from this computer: there is no network to
// lose them, and its page may not ask about them. One that didn't come isn't there.
const onThisComputer = (url: string): boolean => url.startsWith('tucano:')

const lost = new Set<LostPicture>()
let asking = false
let listening = false
let presses = 0
let timer: ReturnType<typeof setTimeout> | undefined
// Ends the open question, once what it would answer doesn't matter anymore.
let cut: (() => void) | undefined

// The browser never says why a picture didn't come: a refusal and a network
// that dropped look the same to the page. The server does.
const answerOn = async (url: string): Promise<'cut' | 'here' | 'none' | 'refused'> => {
  const question = new AbortController()
  let unanswered: 'cut' | 'none' = 'none'
  const late = setTimeout(() => {
    question.abort()
  }, ANSWER_MS)
  cut = () => {
    unanswered = 'cut'
    question.abort()
  }
  try {
    const { ok, status } = await fetch(url, {
      cache: 'no-store',
      method: 'HEAD',
      signal: question.signal
    })
    if (ok || NO_HEAD.has(status)) {
      return 'here'
    }
    return status >= 500 || PASSING.has(status) ? 'none' : 'refused'
  } catch {
    return unanswered
  } finally {
    clearTimeout(late)
    cut = undefined
  }
}

const wait = (picture: LostPicture): void => {
  picture.coming = false
  picture.due = performance.now() + (WAITS_MS[picture.tries] ?? NEVER)
  picture.tries += 1
  if (picture.tries > PATIENCE) {
    picture.onMissing()
  }
}

const waitTogether = (unanswered: LostPicture): void => {
  // Behind the others next time: it may be the only one the server fails on.
  if (lost.delete(unanswered)) {
    lost.add(unanswered)
  }
  // The same network for all: the ones about to be asked about wait too.
  const soon = performance.now() + TOGETHER_MS
  for (const picture of lost) {
    if (!picture.coming && picture.due < soon) {
      wait(picture)
    }
  }
}

const see = async (picture: LostPicture): Promise<void> => {
  if (picture.coming) {
    picture.due = NEVER
    picture.onLate()
    return
  }
  const answer = await answerOn(picture.url)
  if (answer === 'none') {
    waitTogether(picture)
  } else if (answer === 'cut' || !lost.has(picture)) {
    // Asked about again right away, or no longer on the page.
  } else if (answer === 'here') {
    // It stays among the lost until it comes, with the tries it had.
    picture.coming = true
    picture.due = performance.now() + COMES_MS
    picture.onHere()
  } else {
    lost.delete(picture)
    picture.onMissing()
  }
}

// The one that waits for longest, and the first of those that wait the same.
const nextOne = (): LostPicture | undefined => {
  let next: LostPicture | undefined
  for (const picture of lost) {
    if (picture.due < (next?.due ?? NEVER)) {
      next = picture
    }
  }
  return next
}

const isDue = (picture: LostPicture | undefined): picture is LostPicture => picture !== undefined && picture.due <= performance.now()

// The next question, when the first of them is due.
const plan = (askDue: () => Promise<void>): void => {
  clearTimeout(timer)
  const next = nextOne()
  if (asking || next === undefined) {
    return
  }
  timer = setTimeout(
    () => {
      void askDue()
    },
    Math.max(0, next.due - performance.now())
  )
}

const askDue = async (): Promise<void> => {
  asking = true
  for (let next = nextOne(); isDue(next); next = nextOne()) {
    await see(next)
  }
  asking = false
  plan(askDue)
}

// Now, and not after a question that may be lost to the network of before.
const startOver = (): void => {
  cut?.()
  plan(askDue)
}

const listen = (): void => {
  if (listening) {
    return
  }
  listening = true
  window.addEventListener('online', () => {
    // From the first wait again, for the ones the page gave up on too.
    for (const picture of lost) {
      picture.coming = false
      picture.due = 0
      picture.tries = 0
    }
    startOver()
  })
}

export const watchPicture = (url: string, news: PictureNews): WatchedPicture => {
  if (onThisComputer(url)) {
    return {
      ask: news.onHere,
      forget: () => {
        // Nothing asks for it by itself.
      },
      lose: news.onMissing
    }
  }
  const picture: LostPicture = {
    ...news,
    coming: false,
    due: NEVER,
    tries: 0,
    url
  }
  return {
    ask: () => {
      picture.coming = false
      // Before all the others, and the last one pressed before the first.
      presses += 1
      picture.due = -presses
      picture.tries = Math.max(picture.tries, PATIENCE)
      lost.add(picture)
      startOver()
    },
    forget: () => {
      picture.tries = 0
      lost.delete(picture)
    },
    lose: () => {
      listen()
      lost.add(picture)
      wait(picture)
      plan(askDue)
    }
  }
}
