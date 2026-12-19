import UIKit
import UniformTypeIdentifiers

final class ShareViewController: UIViewController {
    private let label = UILabel()
    private let save = UIButton(type: .system)
    private var payload: Data?
    private let pt = Locale.current.language.languageCode?.identifier == "pt"

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        label.numberOfLines = 5
        label.text = pt ? "Texto, link ou um PDF de até 2 MB" : "Text, link or one PDF up to 2 MB"
        save.isEnabled = false
        save.setTitle(pt ? "Guardar e escolher conversa no Tucano" : "Save and choose a chat in Tucano", for: .normal)
        save.addTarget(self, action: #selector(keep), for: .touchUpInside)
        let cancel = UIButton(type: .system)
        cancel.setTitle(pt ? "Cancelar" : "Cancel", for: .normal)
        cancel.addTarget(self, action: #selector(finish), for: .touchUpInside)
        let stack = UIStackView(arrangedSubviews: [label, save, cancel])
        stack.axis = .vertical
        stack.spacing = 20
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerYAnchor.constraint(equalTo: view.safeAreaLayoutGuide.centerYAnchor),
            stack.leadingAnchor.constraint(equalTo: view.layoutMarginsGuide.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: view.layoutMarginsGuide.trailingAnchor)
        ])
        guard let items = extensionContext?.inputItems as? [NSExtensionItem],
              let provider = items.flatMap({ $0.attachments ?? [] }).first,
              let type = [UTType.pdf, .url, .plainText].first(where: { provider.hasItemConformingToTypeIdentifier($0.identifier) })
        else { return }
        provider.loadDataRepresentation(forTypeIdentifier: type.identifier) { [weak self] data, _ in
            guard let data, data.count <= 2_000_000 else { return }
            Task { @MainActor in
                guard let self else { return }
                let text: String
                if type == .pdf {
                    guard data.starts(with: Data("%PDF-".utf8)) else { return }
                    text = ""
                } else if type == .url {
                    guard let url = URL(dataRepresentation: data, relativeTo: nil),
                          ["https", "http"].contains(url.scheme ?? "") else { return }
                    text = url.absoluteString
                } else {
                    guard let value = String(data: data, encoding: .utf8), !value.isEmpty else { return }
                    text = value
                }
                guard text.utf16.count <= 32000 else { return }
                self.label.text = text.isEmpty ? "Tucano.pdf" : text
                self.payload = try? JSONEncoder().encode(Item(date: Date(), text: text, pdf: text.isEmpty ? data : nil))
                self.save.isEnabled = self.payload != nil
            }
        }
    }

    private struct Item: Encodable { let date: Date, text: String, pdf: Data? }

    @objc private func keep() {
        guard let payload, let dir = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: "group.sh.tucano.ios.share") else { return }
        do {
            try FileManager.default.createDirectory(at: dir.appendingPathComponent("Library/Caches"), withIntermediateDirectories: true)
            try payload.write(to: dir.appendingPathComponent("Library/Caches/incoming.json"), options: [.atomic, .completeFileProtection])
            finish()
        } catch {
            label.text = pt ? "Não foi possível guardar." : "Could not save."
        }
    }

    @objc private func finish() { extensionContext?.completeRequest(returningItems: nil) }
}
