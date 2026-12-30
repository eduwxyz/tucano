import Testing
@testable import TucanoCore

@Suite("A file attached to a message")
struct AttachTests {
    private let mb = 1024 * 1024

    @Test("goes with the message, so it shows as an attachment and the agents read it")
    func small() {
        #expect(Attach.withMessage([300_000, 12, 4 * mb]) == [true, true, true])
    }

    @Test("goes up to the server only when it is too big, empty, or one too many")
    func big() {
        #expect(Attach.withMessage([Attach.maxFile, Attach.maxFile + 1, 0]) == [true, false, false])
        #expect(Attach.withMessage([10, 10], held: [1, 1, 1, 1]) == [true, false]) // five a message
    }

    @Test("stops attaching when one request would no longer hold them, counting what is already attached")
    func total() {
        #expect(Attach.withMessage([19 * mb, 19 * mb, 3 * mb, 3 * mb]) == [true, false, true, false])
        #expect(Attach.withMessage([5 * mb], held: [Attach.maxTotal - 4 * mb]) == [false])
    }
}
