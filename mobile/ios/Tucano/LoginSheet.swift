import SwiftUI
import TucanoCore
import UIKit

/// A harness's sign-in on a Tucano server (Claude Code, Codex, Gemini…): the server runs the CLI's own
/// login in a terminal of its own, and this shows its screen, the page to open and the code to type
/// there, and sends back what the person types. The login itself happens on the provider's page.
struct LoginSheet: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State var screen: LoginScreen
    let name: String
    @State private var text = ""
    @State private var page: URL?
    @State private var copied = false

    private var running: Bool { screen.state == "running" }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if screen.state == "done" {
                        Label("Pronto: o \(name) está conectado.", systemImage: "checkmark.circle.fill")
                            .font(.headline).foregroundStyle(Theme.good)
                    } else if running {
                        Text(screen.hint ?? (screen.code != nil ? String(localized: "Abra a página, entre na sua conta e digite o código abaixo.") : String(localized: "Abra a página e entre na sua conta. Se ela mostrar um código no fim, copie e cole aqui embaixo.")))
                            .font(.subheadline).foregroundStyle(Theme.text2)
                        if let url = screen.url.flatMap(URL.init(string:)) {
                            Button { page = url } label: {
                                Label("Abrir a página de login", systemImage: "safari").frame(maxWidth: .infinity)
                            }
                            .buttonStyle(.borderedProminent).controlSize(.large)
                        }
                        if let code = screen.code {
                            Button {
                                UIPasteboard.general.string = code
                                copied = true
                            } label: {
                                HStack {
                                    Text(code).font(.title2.monospaced().weight(.semibold))
                                    Spacer()
                                    Label(copied ? "Copiado" : "Copiar", systemImage: copied ? "checkmark" : "doc.on.doc").font(.subheadline)
                                }
                                .padding(12)
                                .background(Theme.panel, in: RoundedRectangle(cornerRadius: 12))
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel(Text("Código \(code). Toque para copiar."))
                        }
                    }

                    Text(screen.lines.isEmpty ? String(localized: "Abrindo…") : screen.lines.joined(separator: "\n"))
                        .font(.system(size: 11, design: .monospaced))
                        .foregroundStyle(Color(white: 0.9))
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(10)
                        .background(Color(white: 0.09), in: RoundedRectangle(cornerRadius: 10))
                        .textSelection(.enabled)
                        .accessibilityLabel(Text("A tela do login"))

                    if running {
                        HStack {
                            TextField("Cole o código ou digite aqui", text: $text)
                                .textFieldStyle(.roundedBorder)
                                .font(.body.monospaced())
                                .textInputAutocapitalization(.never)
                                .autocorrectionDisabled()
                                .submitLabel(.send)
                                .onSubmit { send(text: text) }
                            Button("Enviar") { send(text: text) }.buttonStyle(.bordered)
                        }
                        HStack {
                            key("up", "arrow.up", String(localized: "Para cima"))
                            key("down", "arrow.down", String(localized: "Para baixo"))
                            key("enter", "return", "Enter")
                            key("esc", "escape", "Esc")
                        }
                        .buttonStyle(.bordered).controlSize(.small)
                    }

                    if screen.state == "failed" || screen.state == "cancelled" {
                        Text(screen.error ?? String(localized: "O login foi interrompido.")).font(.subheadline).foregroundStyle(Theme.warn)
                        Button("Tentar de novo") { Task { await again() } }.buttonStyle(.borderedProminent)
                    }
                }
                .padding()
            }
            .background(Theme.bg)
            .navigationTitle("Entrar no \(name)")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button(running ? String(localized: "Cancelar") : String(localized: "Fechar")) {
                        if running { Task { try? await store.request("stopLogin", ["id": .string(screen.id)]) } }
                        dismiss()
                    }
                }
            }
            .sheet(item: $page) { SafariView(url: $0).ignoresSafeArea() }
        }
        .task(id: screen.id) { await follow() }
    }

    private func key(_ k: String, _ icon: String, _ label: String) -> some View {
        Button { Task { await input(["key": .string(k)]) } } label: { Image(systemName: icon).frame(maxWidth: .infinity) }
            .accessibilityLabel(Text(label))
    }

    private func send(text value: String) {
        let t = value.trimmingCharacters(in: .whitespacesAndNewlines)
        text = ""
        Task { await input(t.isEmpty ? ["enter": .bool(true)] : ["text": .string(t), "enter": .bool(true)]) }
    }

    private func input(_ p: [String: JSON]) async {
        var params = p
        params["id"] = .string(screen.id)
        do {
            if let now = try await store.request("loginInput", params), let s = try? now.decode(LoginScreen.self) { screen = s }
        } catch { store.problem = error.localizedDescription }
    }

    // How it goes, every second while it runs; once in, the harnesses are checked again.
    private func follow() async {
        while !Task.isCancelled, screen.state == "running" {
            try? await Task.sleep(for: .seconds(1))
            guard let now = try? await store.request("loginScreen"), let s = try? now.decode(LoginScreen.self) else { continue }
            // Another sign-in started (one at a time): this one is over.
            if s.id != screen.id { screen.state = "cancelled"; screen.error = String(localized: "Outro login começou no lugar deste."); break }
            screen = s
        }
        if screen.state == "done" { await store.perform("refreshEngines", failed: String(localized: "Não consegui verificar.")) }
    }

    private func again() async {
        let method = screen.account == nil ? "loginEngine" : "loginAccount"
        let params: [String: JSON] = screen.account.map { ["id": .string($0), "screen": .bool(true)] } ?? ["engine": .string(screen.engine), "screen": .bool(true)]
        do {
            guard case .object(let o)? = try await store.request(method, params), let s = try? o["screen"]?.decode(LoginScreen.self) else { return }
            copied = false
            screen = s
        } catch { store.problem = error.localizedDescription }
    }
}
