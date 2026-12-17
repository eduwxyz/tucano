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
            DeviceGate { Home().environment(servers) }
        }
    }
}

extension Pairing: @retroactive Identifiable {
    public var id: String { origin.absoluteString }
}

import LocalAuthentication

@MainActor @Observable final class DeviceLock {
    private static let key = "device-lock"
    private(set) var enabled = UserDefaults.standard.bool(forKey: DeviceLock.key)
    private(set) var locked = true
    private(set) var busy = false
    var failed = false
    private var request: LAContext?

    func background() {
        request?.invalidate()
        request = nil
        locked = true
    }
    func change() { authenticate(toggle: true) }
    func authenticate(toggle: Bool = false) {
        guard !busy else { return }
        let context = LAContext()
        request = context
        busy = true
        Task {
            defer { busy = false }
            do {
                let success = try await context.evaluatePolicy(.deviceOwnerAuthentication,
                    localizedReason: String(localized: "Desbloquear Tucano"))
                guard success, request === context else { return }
                if toggle {
                    enabled.toggle()
                    UserDefaults.standard.set(enabled, forKey: Self.key)
                }
                locked = false
            } catch {
                if request === context { failed = true }
            }
        }
    }
}

private struct DeviceGate<Content: View>: View {
    @ViewBuilder let content: () -> Content
    @Environment(\.scenePhase) private var phase
    @State private var lock = DeviceLock()
    var body: some View {
        Group {
            if lock.enabled && lock.locked {
                Button("Desbloquear Tucano") { lock.authenticate() }.disabled(lock.busy)
            } else {
                content().environment(lock)
            }
        }
        .onChange(of: phase) { _, value in
            if value == .background { lock.background() }
        }
        .alert("Não foi possível autenticar.", isPresented: $lock.failed) { Button("OK") {} }
    }
}
