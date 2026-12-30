import Foundation

// Which files go with a message, and which go up to the server's disk instead (the desktop's
// src/shared/attach.ts). With the message is the better way: the file shows as an attachment and
// what it says reaches the agents as text, with a computer or not. One request only holds so much,
// though, and base64 grows a file by a third.
public enum Attach {
    public static let maxPhotos = 4
    /// The most one file may weigh to go with a message, as the server takes it.
    public static let maxFile = 20 * 1024 * 1024
    /// What the files of one message may add up to. The server takes 64 MB per request, base64 grows
    /// everything by a third, and up to four photos ride in the same request: this leaves them room.
    public static let maxTotal = 24_000_000
    /// How many files a message holds.
    public static let maxFiles = 5

    /// For each file's size, in order: true goes with the message; false goes up to ~/Enviados and
    /// the message says where. `held`: the sizes of the files already attached to the message.
    public static func withMessage(_ sizes: [Int], held: [Int] = []) -> [Bool] {
        var total = held.reduce(0, +)
        var count = held.count
        return sizes.map { size in
            guard size > 0, size <= maxFile, total + size <= maxTotal, count < maxFiles else { return false }
            total += size
            count += 1
            return true
        }
    }

    /// Files that don't fit are streamed from disk. Never load a whole large file to decide.
    public static func readForMessage(_ url: URL, held: [Int]) async throws -> Data? {
        let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize
        if let size, withMessage([size], held: held) == [false] { return nil }
        let file = try FileHandle(forReadingFrom: url)
        defer { try? file.close() }
        let limit = min(maxFile, maxTotal - held.reduce(0, +))
        var data = Data()
        while data.count <= limit, let chunk = try file.read(upToCount: min(256 * 1024, limit + 1 - data.count)), !chunk.isEmpty {
            data.append(chunk)
        }
        return withMessage([data.count], held: held) == [true] ? data : nil
    }
}
