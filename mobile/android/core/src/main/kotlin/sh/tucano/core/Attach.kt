package sh.tucano.core

/**
 * Which files go with a message, and which go up to the server's disk instead (the desktop's
 * src/shared/attach.ts). With the message is the better way: the file shows as an attachment and
 * what it says reaches the agents as text, with a computer or not. One request only holds so much,
 * though, and base64 grows a file by a third.
 */
object Attach {
    const val maxPhotos = 4

    /** Read at most the remaining budget plus one byte. An empty result goes by streaming upload. */
    fun readForMessage(input: java.io.InputStream, held: List<Int>): ByteArray {
        if (held.size >= maxFiles) return byteArrayOf()
        val limit = minOf(maxFile, maxTotal - held.sum())
        if (limit <= 0) return byteArrayOf()
        val out = java.io.ByteArrayOutputStream()
        val buffer = ByteArray(64 * 1024)
        while (out.size() <= limit) {
            val count = input.read(buffer, 0, minOf(buffer.size, limit + 1 - out.size()))
            if (count < 0) break
            out.write(buffer, 0, count)
        }
        return if (out.size() <= limit) out.toByteArray() else byteArrayOf()
    }

    /** The most one file may weigh to go with a message, as the server takes it. */
    const val maxFile = 20 * 1024 * 1024
    /**
     * What the files of one message may add up to. The server takes 64 MB per request, base64 grows
     * everything by a third, and up to four photos ride in the same request: this leaves them room.
     */
    const val maxTotal = 24_000_000
    /** How many files a message holds. */
    const val maxFiles = 5

    /**
     * For each file's size, in order: true goes with the message; false goes up to ~/Enviados and
     * the message says where. `held`: the sizes of the files already attached to the message.
     */
    fun withMessage(sizes: List<Int>, held: List<Int> = emptyList()): List<Boolean> {
        var total = held.sum()
        var count = held.size
        return sizes.map { size ->
            if (size <= 0 || size > maxFile || total + size > maxTotal || count >= maxFiles) return@map false
            total += size
            count += 1
            true
        }
    }
}
