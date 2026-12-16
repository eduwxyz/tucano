/**
 * Which files go with a message, and which go up to the server's disk instead (the desktop's
 * src/shared/attach.ts). With the message is the better way: the file shows as an attachment and
 * what it says reaches the agents as text, with a computer or not. One request only holds so much,
 * though, and base64 grows a file by a third.
 */
export const Attach = {
  /** The most one file may weigh to go with a message, as the server takes it. */
  maxFile: 20 * 1024 * 1024,
  /**
   * What the files of one message may add up to. The server takes 64 MB per request, base64 grows
   * everything by a third, and up to four photos ride in the same request: this leaves them room.
   */
  maxTotal: 24_000_000,
  /** How many files a message holds. */
  maxFiles: 5,

  /**
   * For each file's size, in order: true goes with the message; false goes up to ~/Enviados and
   * the message says where. `held`: the sizes of the files already attached to the message.
   */
  withMessage(sizes: number[], held: number[] = []): boolean[] {
    let total = held.reduce((a, b) => a + b, 0)
    let count = held.length
    return sizes.map((size) => {
      if (size <= 0 || size > Attach.maxFile || total + size > Attach.maxTotal || count >= Attach.maxFiles) return false
      total += size
      count += 1
      return true
    })
  },
}
