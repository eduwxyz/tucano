import Foundation
import Testing
@testable import TucanoCore

@MainActor struct PushRegistrationTests {
    @Test func retryBothLegsAndExpire() async {
        let registration = PushRegistration()
        var registrations = 0, sends = 0
        let ok = await registration.register("device", delays: [0, 0, 0], handle: {
            registrations += 1
            if registrations == 1 { throw URLError(.timedOut) }
            return "sealed"
        }, give: { value in
            #expect(value == "sealed")
            sends += 1
            if sends == 1 { throw Link.Failure.offline }
            return true
        })
        #expect(ok && registrations == 2 && sends == 2)
        #expect(registration.isCurrent("device"))
        #expect(!registration.isCurrent("new"))
        #expect(!registration.isCurrent("device", now: Date().addingTimeInterval(22_000)))
        registration.reset()
        #expect(!registration.isCurrent("device"))
    }

    @Test func disabledOrUnsupported() async {
        let registration = PushRegistration()
        var calls = 0
        for refused in [true, false] {
            let ok = await registration.register("device", delays: [0, 0], handle: { "sealed" }, give: { _ in
                calls += 1
                if refused { throw Link.Failure.refused("unsupported") }
                return false
            })
            #expect(!ok && !registration.isCurrent("device"))
        }
        #expect(calls == 2)
    }
}
