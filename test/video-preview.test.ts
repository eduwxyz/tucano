// A link to a video is still a link: this parser only decides whether a card belongs under
// a finished message. It never edits the words the person wrote and never calls YouTube.
import { describe, expect, it } from 'vitest'
import { youtubeEmbedUrl, youtubeId, youtubeIds, youtubeWatchUrl } from '../src/shared/video-preview'

const ID = 'dQw4w9WgXcQ'
const OTHER = 'aqz-K3L1n7I'

describe('a supported YouTube link in message text', () => {
  it('finds the id in a watch, short, shorts, live and embed URL', () => {
    expect(youtubeId(`https://www.youtube.com/watch?v=${ID}`)).toBe(ID)
    expect(youtubeId(`https://youtube.com/watch?v=${ID}`)).toBe(ID)
    expect(youtubeId(`https://m.youtube.com/watch?v=${ID}`)).toBe(ID)
    expect(youtubeId(`https://youtu.be/${ID}`)).toBe(ID)
    expect(youtubeId(`https://www.youtube.com/shorts/${ID}`)).toBe(ID)
    expect(youtubeId(`https://www.youtube.com/live/${ID}`)).toBe(ID)
    expect(youtubeId(`https://www.youtube.com/embed/${ID}`)).toBe(ID)
  })

  it('accepts an uppercase host and ignores query noise around the id', () => {
    expect(youtubeId(`https://WWW.YOUTUBE.COM/watch?feature=share&v=${ID}&t=30s`)).toBe(ID)
    expect(youtubeId(`https://YOUTU.BE/${ID}?si=abc123`)).toBe(ID)
    expect(youtubeId(`https://www.youtube.com/watch?v=${ID}&list=PL1234`)).toBe(ID)
  })

  it('finds a link beside other words, including after punctuation', () => {
    expect(youtubeId(`olha ${youtubeWatchUrl(ID)} fim`)).toBe(ID)
    expect(youtubeId(`veja (https://youtu.be/${ID}).`)).toBe(ID)
  })

  it('collapses repeated ids and keeps different videos in the order they were written', () => {
    expect(youtubeIds(`olha ${youtubeWatchUrl(ID)} e https://youtu.be/${ID} também`)).toEqual([ID])
    expect(youtubeIds(`${youtubeWatchUrl(ID)} ${youtubeWatchUrl(OTHER)} ${youtubeWatchUrl(ID)}`)).toEqual([ID, OTHER])
    expect(youtubeIds('sem link')).toEqual([])
  })
})

describe('a link that is not a supported video', () => {
  it('leaves malformed ids and ids of the wrong length alone', () => {
    expect(youtubeId('https://www.youtube.com/watch?v=short')).toBeNull()
    expect(youtubeId('https://www.youtube.com/watch?v=tooLongToBeAVideoId1234')).toBeNull()
    expect(youtubeId('https://www.youtube.com/watch?v=has%20space%20here')).toBeNull()
    expect(youtubeId('https://www.youtube.com/watch')).toBeNull()
    expect(youtubeId('https://youtu.be/')).toBeNull()
    expect(youtubeId('https://www.youtube.com/shorts/')).toBeNull()
  })

  it('leaves plain http, other hosts and private addresses alone', () => {
    expect(youtubeId(`http://www.youtube.com/watch?v=${ID}`)).toBeNull()
    expect(youtubeId(`https://youtube.com.evil.test/watch?v=${ID}`)).toBeNull()
    expect(youtubeId(`https://127.0.0.1/watch?v=${ID}`)).toBeNull()
    expect(youtubeId(`https://vimeo.com/${ID}`)).toBeNull()
    expect(youtubeId(`https://www.youtube.com.evil/watch?v=${ID}`)).toBeNull()
  })

  it('returns null for words that are not a link at all', () => {
    expect(youtubeId('')).toBeNull()
    expect(youtubeId('youtube.com/watch?v=' + ID)).toBeNull()
    expect(youtubeId('nonsense')).toBeNull()
  })
})

describe('the links the card uses', () => {
  it('does not add tracking parameters to the external link or the privacy frame', () => {
    expect(youtubeWatchUrl(ID)).toBe(`https://www.youtube.com/watch?v=${ID}`)
    expect(youtubeEmbedUrl(ID)).toBe(`https://www.youtube-nocookie.com/embed/${ID}`)
  })
})
