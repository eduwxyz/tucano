import SwiftUI
import UIKit

/// Preview locally. Only an explicit action changes the launcher.
struct IconStudio: View {
    @Environment(\.dismiss) private var dismiss
    @Binding var selected: String?
    @State private var changing = false
    @State private var switchFailed = false
    @State private var style = 0
    @State private var background = 0
    @State private var beak = 0
    @State private var file: URL?
    @State private var failed = false

    private let colors = [0xffe0ea, 0x3c4045, 0xf1ece2, 0xbcf6e6, 0xded2ff, 0xc9e8ff, 0x19142e, 0xffe2c6, 0xfff1a2]
    private let palette: [LocalizedStringKey] = ["Menta", "Lilás", "Céu", "Neon", "Coral", "Mel"]

    private var iconName: String { "Tuca\(style)\(background)\(beak)" }

    private func loadSelection() {
        guard let selected, selected.hasPrefix("Tuca") else { return }
        let digits = selected.dropFirst(4).compactMap { $0.wholeNumberValue }
        guard digits.count == 3, digits.allSatisfy({ (0...8).contains($0) }) else { return }
        style = digits[0]
        background = digits[1]
        beak = digits[2]
    }

    private func apply(_ name: String?) {
        guard !changing, selected != name else { return }
        changing = true
        Task {
            defer { changing = false }
            do {
                try await UIApplication.shared.setAlternateIconName(name)
                selected = UIApplication.shared.alternateIconName
            } catch {
                switchFailed = true
            }
        }
    }

    private var artwork: some View {
        let rgb = colors[background]
        return ZStack {
            Color(red: Double(rgb >> 16) / 255, green: Double(rgb >> 8 & 255) / 255, blue: Double(rgb & 255) / 255)
            Image("ArtBase\(style)").renderingMode(.original).resizable()
            Image("ArtBeak\(beak)").renderingMode(.original).resizable()
            if style != 0 { Image("ArtExtra\(style)").renderingMode(.original).resizable() }
        }
    }

    var body: some View {
        NavigationStack {
            Form {
                HStack {
                    Spacer()
                    artwork.frame(width: 164, height: 164).clipShape(RoundedRectangle(cornerRadius: 40)).accessibilityHidden(true)
                    Spacer()
                }.listRowBackground(Color.clear)
                choices("Estilo", ["Clássico", "Natal", "Pixel", "Fones", "Coração", "Festa", "Ninja", "Coroa", "Bruxo"], $style)
                choices("Fundo", ["Rosa", "Chumbo", "Creme"] + palette, $background)
                choices("Bico", ["Rosa", "Pétala", "Laranja"] + palette, $beak)
                if UIApplication.shared.supportsAlternateIcons {
                    Section {
                        Button("Aplicar ícone") { apply(iconName) }.disabled(selected == iconName)
                        Button("Ícone original") { apply(nil) }.disabled(selected == nil)
                    }
                }
                Section {
                    Button("Compartilhar PNG", systemImage: "square.and.arrow.up", action: share)
                } footer: {
                    Text("Compartilhar o PNG não muda o ícone instalado.")
                }
            }
            .disabled(changing)
            .onAppear { loadSelection() }
            .alert("Não consegui trocar o ícone.", isPresented: $switchFailed) { Button("OK") {} }
            .navigationTitle("Estúdio de ícones")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Fechar") { dismiss() } } }
            .sheet(item: $file) { url in ShareSheet(items: [url]) }
            .alert("Não consegui criar ou compartilhar o PNG.", isPresented: $failed) { Button("OK") {} }
        }
    }

    private func choices(_ title: LocalizedStringKey, _ names: [LocalizedStringKey], _ selection: Binding<Int>) -> some View {
        Picker(selection: selection) {
            ForEach(names.indices, id: \.self) { index in Text(names[index]).tag(index) }
        } label: { Text(title) }
    }

    private func share() {
        let renderer = ImageRenderer(content: artwork.frame(width: 512, height: 512))
        guard let data = renderer.uiImage?.pngData() else { failed = true; return }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("Tuca-\(style)-\(background)-\(beak).png")
        do {
            try data.write(to: url, options: .atomic)
            file = url
        } catch {
            failed = true
        }
    }
}
