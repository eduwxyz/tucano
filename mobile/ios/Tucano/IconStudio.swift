import SwiftUI
import UIKit

/// Export a local image without modifying the installed app icon.
struct IconStudio: View {
    @Environment(\.dismiss) private var dismiss
    @State private var style = 0
    @State private var background = 0
    @State private var beak = 0
    @State private var file: URL?
    @State private var failed = false

    private let colors = [0xffe0ea, 0x3c4045, 0xf1ece2, 0xbcf6e6, 0xded2ff, 0xc9e8ff, 0x19142e, 0xffe2c6, 0xfff1a2]
    private let palette: [LocalizedStringKey] = ["Menta", "Lilás", "Céu", "Neon", "Coral", "Mel"]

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
                Section {
                    Button("Compartilhar PNG", systemImage: "square.and.arrow.up", action: share)
                } footer: {
                    Text("Crie uma imagem sem mudar o ícone instalado.")
                }
            }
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
