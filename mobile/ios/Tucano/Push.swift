import SwiftUI
import TucanoCore
import UIKit
import UserNotifications

/// Notifications with the app closed. Apple gives this iPhone a token; the push relay at tucano.sh
/// seals it into a handle (only the relay can open it, and only it holds the app's push key); each
/// Tucano this phone opens gets the handle (setPush) and, when it has news for this person, asks the
/// relay to deliver. A tap on a notification, pushed or local, opens its conversation on its Tucano.
@MainActor @Observable final class PushCenter: NSObject, UNUserNotificationCenterDelegate {
    static let shared = PushCenter()
    static let relay = URL(string: "https://tucano.sh/api/push")!

    /// The token Apple gave, in hex; nil until it did (or if notifications are off).
    private(set) var token: String?
    /// A tapped notification: the Tucano it came from (its id here) and the conversation.
    var opening: (server: String, conversation: String?, thread: String?)?

    private(set) var permission: UNAuthorizationStatus?
    var liveServer: String?
    @ObservationIgnored private var retry: Task<Void, Never>?

    static func allowed(_ status: UNAuthorizationStatus) -> Bool {
        status == .authorized || status == .provisional || status == .ephemeral
    }

    func start() {
        Task {
            let status = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
            permission = status
            guard Self.allowed(status) else { token = nil; retry?.cancel(); return }
            UIApplication.shared.registerForRemoteNotifications()
        }
    }

    func askOrOpenSettings() async {
        let center = UNUserNotificationCenter.current()
        if await center.notificationSettings().authorizationStatus == .notDetermined {
            _ = try? await center.requestAuthorization(options: [.alert, .sound, .badge])
            start()
        } else if let url = URL(string: UIApplication.openNotificationSettingsURLString) {
            await UIApplication.shared.open(url)
        }
    }

    func failed() {
        retry?.cancel()
        retry = Task {
            do { try await Task.sleep(for: .seconds(30)) } catch { return }
            if UIApplication.shared.applicationState == .active { start() }
        }
    }

    func gotToken(_ data: Data) {
        retry?.cancel()
        guard permission.map(Self.allowed) == true else { return }
        let value = data.map { String(format: "%02x", $0) }.joined()
        token = value
        UserDefaults.standard.removeObject(forKey: "push-handle-\(value)")
    }

    func handle(for token: String, muted: [String]) async throws -> String {
        var req = URLRequest(url: Self.relay.appendingPathComponent("register"))
        req.httpMethod = "POST"
        req.timeoutInterval = 12
        req.setValue("application/json", forHTTPHeaderField: "content-type")
        #if DEBUG
        let env = "sandbox" // a development build: Apple's test service
        #else
        let env = "production"
        #endif
        req.httpBody = try JSONSerialization.data(withJSONObject: ["token": token, "env": env, "muted": muted] as [String: Any])
        let (data, r) = try await URLSession.shared.data(for: req)
        guard (r as? HTTPURLResponse)?.statusCode == 200,
              let o = try? JSONSerialization.jsonObject(with: data) as? [String: Any], let h = o["handle"] as? String, !h.isEmpty
        else { throw URLError(.badServerResponse) }
        guard muted.isEmpty || o["filtered"] as? Bool == true else { throw URLError(.unsupportedURL) }
        return h
    }

    // While the app is open, its own line already shows the news (Store.notify): a push on top would
    // say it twice. Closed or in the background, iOS shows the push itself.
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        if notification.request.trigger is UNPushNotificationTrigger,
           let tag = notification.request.content.userInfo["tag"] as? String, await liveServer == tag { return [] }
        return [.banner, .list, .sound]
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        let info = response.notification.request.content.userInfo
        // A local one says "server"; a pushed one, the "tag" this phone gave that Tucano.
        guard let server = (info["server"] as? String) ?? (info["tag"] as? String) else { return }
        let conversation = (info["conversation"] as? String) ?? (info["conversationId"] as? String)
        let thread = info["threadId"] as? String
        await MainActor.run { opening = (server, conversation, thread) }
    }
}

final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = PushCenter.shared
        PushCenter.shared.start()
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        MainActor.assumeIsolated { PushCenter.shared.gotToken(deviceToken) }
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        MainActor.assumeIsolated { PushCenter.shared.failed() }
    }
}

struct PushDetails: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var result = ""
    private var allowed: Bool { PushCenter.shared.permission.map(PushCenter.allowed) == true }
    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Button { Task { await PushCenter.shared.askOrOpenSettings() } } label: {
                        LabeledContent("Permissão do aparelho", value: allowed ? String(localized: "Ativada") : String(localized: "Desativada"))
                    }
                    Button {
                        PushCenter.shared.start()
                        store.registerPush(force: true)
                    } label: {
                        LabeledContent("Renovar registro", value: store.pushReady ? String(localized: "Registrado") : String(localized: "Sem registro"))
                    }
                    Button("Enviar teste local") {
                        Task {
                            guard allowed else { result = String(localized: "Ative as notificações primeiro."); return }
                            let content = UNMutableNotificationContent()
                            content.title = "Tucano"
                            content.body = String(localized: "Teste local recebido. Este aviso foi criado no aparelho.")
                            content.sound = .default
                            do {
                                try await UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: "device-test", content: content, trigger: nil))
                                result = String(localized: "Teste solicitado. Confira a central de notificações.")
                            } catch { result = error.localizedDescription }
                        }
                    }
                    if !result.isEmpty { Text(result).font(.footnote) }
                } header: { Text(store.server.name) } footer: {
                    Text("O teste local verifica os avisos do aparelho. A entrega pelo servidor precisa de um teste remoto.")
                }
                if !store.muted.isEmpty {
                    Section {
                        ForEach(store.muted, id: \.self) { id in
                            Button { store.toggleMute(id) } label: {
                                Label(store.conversation(id).map { store.title(of: $0) } ?? id, systemImage: "bell.slash")
                            }
                        }
                    } header: { Text("Ativar avisos da conversa") } footer: { Text("Sem registro, o filtro só funciona com o app aberto.") }
                }
            }
            .navigationTitle("Notificações")
            .toolbar { Button("Fechar") { dismiss() } }
        }
    }
}
