import AVFoundation
import SwiftUI
import UIKit
import VisionKit

/// The camera, full screen, reading the QR code the Tucano shows; under it, where that QR is, and
/// a way to paste a link instead. The first time, it asks for the camera (the scanner isn't
/// available until it's allowed); refused, it points to Settings and to the paste. Where there's
/// no camera (the simulator), it says so.
struct Scanner: View {
    let found: (String) -> Void
    var paste: (() -> Void)? = nil
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var scene
    @State private var torch = false
    @State private var sweep = false
    @State private var access = AVCaptureDevice.authorizationStatus(for: .video)
    @Environment(\.accessibilityReduceMotion) private var still

    private var camera: Bool { access == .authorized && DataScannerViewController.isSupported && DataScannerViewController.isAvailable }
    private var asking: Bool { access == .notDetermined && DataScannerViewController.isSupported }
    private var denied: Bool { access == .denied || access == .restricted }
    private var hasTorch: Bool { camera && AVCaptureDevice.default(for: .video)?.hasTorch == true }

    var body: some View {
        GeometryReader { geo in
            let frame = min(260, geo.size.width - 130)
            ZStack {
                Color.black.ignoresSafeArea()
                if camera {
                    QRReader(found: { text in
                        UINotificationFeedbackGenerator().notificationOccurred(.success)
                        found(text)
                    })
                    .ignoresSafeArea()
                }
                VStack(spacing: 0) {
                    bar
                    Spacer(minLength: 16)
                    corners(frame)
                    Text(camera || asking ? String(localized: "Aponte pro QR que o seu Tucano mostra") : denied ? String(localized: "O Tucano não tem acesso à câmera. Libere nos Ajustes do iPhone, ou cole um link.") : String(localized: "Neste aparelho a câmera não está disponível. Use Colar um link."))
                        .font(.system(size: 15)).foregroundStyle(.white.opacity(0.82))
                        .multilineTextAlignment(.center).padding(.horizontal, 40)
                        .padding(.top, 22)
                    if denied, let settings = URL(string: UIApplication.openSettingsURLString) {
                        Link("Abrir os Ajustes", destination: settings)
                            .font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.onboardingBlob)
                            .frame(minHeight: 44)
                    }
                    Spacer(minLength: 16)
                    card
                }
                .padding(.bottom, 8)
            }
        }
        .statusBarHidden() // white on the camera, in both modes; the card under it follows the phone
        // The system asks once; the answer turns the camera on (or the way to Settings).
        .task {
            guard access == .notDetermined, DataScannerViewController.isSupported else { return }
            let allowed = await AVCaptureDevice.requestAccess(for: .video)
            access = allowed ? .authorized : AVCaptureDevice.authorizationStatus(for: .video)
        }
        // Back from Settings, where the camera may have been allowed.
        .onChange(of: scene) { if scene == .active { access = AVCaptureDevice.authorizationStatus(for: .video) } }
        .onDisappear { if torch { setTorch(false) } }
    }

    private var bar: some View {
        HStack {
            round("xmark", label: String(localized: "Fechar")) { dismiss() }
            Spacer()
            Text("Ler o QR do Tucano").font(.system(size: 16, weight: .bold)).foregroundStyle(.white)
            Spacer()
            if hasTorch {
                round(torch ? "flashlight.on.fill" : "flashlight.off.fill", label: String(localized: "Lanterna")) {
                    torch.toggle()
                    setTorch(torch)
                }
                .accessibilityAddTraits(torch ? .isSelected : [])
            } else {
                Color.clear.frame(width: 44, height: 44)
            }
        }
        .padding(.horizontal, 20).padding(.top, 8)
    }

    private func round(_ icon: String, label: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon).font(.system(size: 17, weight: .bold)).foregroundStyle(.white)
                .frame(width: 44, height: 44).background(.white.opacity(0.14), in: Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }

    /// The orange corners where the code goes, and a line that sweeps gently through them.
    private func corners(_ size: CGFloat) -> some View {
        ZStack(alignment: .top) {
            Corners().stroke(Theme.onboardingBlob, style: StrokeStyle(lineWidth: 5, lineCap: .round))
            Capsule().fill(Theme.onboardingBlob.opacity(0.7)).frame(height: 3).padding(.horizontal, 28)
                .offset(y: still ? size / 2 : (sweep ? size * 0.78 : size * 0.22))
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
        .onAppear {
            guard !still else { return }
            withAnimation(.easeInOut(duration: 1.8).repeatForever(autoreverses: true)) { sweep = true }
        }
    }

    /// "Onde está o QR?": on the paper, as the rest of the app.
    private var card: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text("Onde está o QR?").font(.display(20, .black)).foregroundStyle(Theme.text)
            spot("desktopcomputer", tint: Theme.text2, fill: Theme.sunk,
                  "**No computador:** Configurações › Celular › Seu iPhone › Conectar meu iPhone. Deixe o iPhone no mesmo Wi-Fi.")
                .padding(.top, 14)
            spot("globe", tint: Theme.actionText, fill: Theme.accentSoft,
                  "**Num servidor ou no Tucano Pro:** entre no navegador (no Pro, pelo link do e-mail de boas-vindas) e abra Configurações › Pessoas › Conectar um celular.")
                .padding(.top, 12)
            if let paste {
                Button(action: paste) { Label("Colar um link", systemImage: "link") }
                    .buttonStyle(SoftButtonStyle(color: Theme.sunk))
                    .padding(.top, 16)
            }
        }
        .padding(20)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.bg, in: RoundedRectangle(cornerRadius: 30, style: .continuous))
        .padding(.horizontal, 12)
    }

    private func spot(_ icon: String, tint: Color, fill: Color, _ text: LocalizedStringKey) -> some View {
        HStack(alignment: .top, spacing: 12) {
            IconTile(systemImage: icon, tint: tint, fill: fill, size: 36)
            Text(text).font(.system(size: 14)).lineSpacing(2).foregroundStyle(Theme.text2)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func setTorch(_ on: Bool) {
        guard let device = AVCaptureDevice.default(for: .video), device.hasTorch, (try? device.lockForConfiguration()) != nil else { return }
        device.torchMode = on ? .on : .off
        device.unlockForConfiguration()
    }
}

/// Four rounded corners of a square, the viewfinder's.
private struct Corners: Shape {
    var arm: CGFloat = 52
    var radius: CGFloat = 26

    func path(in r: CGRect) -> Path {
        var p = Path()
        let i: CGFloat = 2.5 // half the line, so it stays inside
        let r = r.insetBy(dx: i, dy: i)
        // top left
        p.move(to: CGPoint(x: r.minX, y: r.minY + arm))
        p.addLine(to: CGPoint(x: r.minX, y: r.minY + radius))
        p.addQuadCurve(to: CGPoint(x: r.minX + radius, y: r.minY), control: CGPoint(x: r.minX, y: r.minY))
        p.addLine(to: CGPoint(x: r.minX + arm, y: r.minY))
        // top right
        p.move(to: CGPoint(x: r.maxX - arm, y: r.minY))
        p.addLine(to: CGPoint(x: r.maxX - radius, y: r.minY))
        p.addQuadCurve(to: CGPoint(x: r.maxX, y: r.minY + radius), control: CGPoint(x: r.maxX, y: r.minY))
        p.addLine(to: CGPoint(x: r.maxX, y: r.minY + arm))
        // bottom right
        p.move(to: CGPoint(x: r.maxX, y: r.maxY - arm))
        p.addLine(to: CGPoint(x: r.maxX, y: r.maxY - radius))
        p.addQuadCurve(to: CGPoint(x: r.maxX - radius, y: r.maxY), control: CGPoint(x: r.maxX, y: r.maxY))
        p.addLine(to: CGPoint(x: r.maxX - arm, y: r.maxY))
        // bottom left
        p.move(to: CGPoint(x: r.minX + arm, y: r.maxY))
        p.addLine(to: CGPoint(x: r.minX + radius, y: r.maxY))
        p.addQuadCurve(to: CGPoint(x: r.minX, y: r.maxY - radius), control: CGPoint(x: r.minX, y: r.maxY))
        p.addLine(to: CGPoint(x: r.minX, y: r.maxY - arm))
        return p
    }
}

private struct QRReader: UIViewControllerRepresentable {
    let found: (String) -> Void

    func makeUIViewController(context: Context) -> DataScannerViewController {
        let scanner = DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.qr])], qualityLevel: .balanced, isHighlightingEnabled: false)
        scanner.delegate = context.coordinator
        try? scanner.startScanning()
        return scanner
    }

    func updateUIViewController(_ controller: DataScannerViewController, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(found: found) }

    @MainActor
    final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        let found: (String) -> Void
        private var done = false
        init(found: @escaping (String) -> Void) { self.found = found }

        func dataScanner(_ scanner: DataScannerViewController, didAdd items: [RecognizedItem], allItems: [RecognizedItem]) {
            for case .barcode(let code) in items {
                guard !done, let text = code.payloadStringValue else { continue }
                done = true
                scanner.stopScanning()
                found(text)
            }
        }
    }
}
