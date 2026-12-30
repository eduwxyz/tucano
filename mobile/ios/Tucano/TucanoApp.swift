import SwiftUI
import TucanoCore

@main
struct TucanoApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @State private var servers: Servers = {
        let s = Servers()
        #if DEBUG
        // Development only (never in a build for the App Store): pairs from TUCANO_PAIR at launch, so the
        // simulator can be tested without tapping through the confirmation.
        if let link = ProcessInfo.processInfo.environment["TUCANO_PAIR"], let p = Pairing.parse(link) { Task { try? await s.add(p) } }
        #endif
        return s
    }()

    var body: some Scene {
        WindowGroup {
            // Home takes the tucano://connect links too (onOpenURL), where the camera and the
            // invite are, so one that comes while either is up isn't lost under it.
            Home()
                .environment(servers)
        }
    }
}

extension Pairing: @retroactive Identifiable {
    public var id: String { origin.absoluteString }
}
