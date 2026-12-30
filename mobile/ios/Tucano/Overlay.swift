import SwiftUI
import UIKit

/// What didn't go through, said in a banner on a window of its own, above the app's: an alert of
/// the tabs' can't show while a sheet is up, and most of what fails happens in one.
struct ProblemWindow: UIViewRepresentable {
    let store: Store

    func makeUIView(context: Context) -> Anchor { Anchor(store: store) }
    func updateUIView(_ view: Anchor, context: Context) {}

    /// Puts the window up once it's in a scene, and takes it down when it leaves (another server).
    final class Anchor: UIView {
        private let store: Store
        private var overlay: PassThroughWindow?

        init(store: Store) {
            self.store = store
            super.init(frame: .zero)
            isUserInteractionEnabled = false
        }
        required init?(coder: NSCoder) { nil }

        override func didMoveToWindow() {
            super.didMoveToWindow()
            guard let scene = window?.windowScene else {
                overlay?.isHidden = true
                overlay = nil
                return
            }
            guard overlay == nil else { return }
            let w = PassThroughWindow(windowScene: scene)
            w.windowLevel = .normal + 1
            let host = UIHostingController(rootView: ProblemBanner { [weak w] in w?.touchable = $0 }.environment(store))
            host.view.backgroundColor = .clear
            w.rootViewController = host
            w.isHidden = false
            overlay = w
        }
    }
}

/// Lets every touch through but the banner's (its frame, as the banner reports it).
final class PassThroughWindow: UIWindow {
    var touchable: CGRect = .zero
    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        guard touchable.contains(point) else { return nil }
        return super.hitTest(point, with: event)
    }
}

private struct ProblemBanner: View {
    let frame: (CGRect) -> Void
    @Environment(Store.self) private var store
    @AppStorage("appearance") private var appearance = "system"

    var body: some View {
        VStack {
            if let p = store.problem {
                HStack(alignment: .top, spacing: 10) {
                    Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(Theme.danger)
                    Text(p).font(.subheadline).foregroundStyle(Theme.text).fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 0)
                    Button { store.problem = nil } label: {
                        Image(systemName: "xmark").font(.caption.weight(.bold)).foregroundStyle(Theme.text3).frame(width: 28, height: 28)
                    }
                    .accessibilityLabel("Fechar")
                }
                .padding(.leading, 14).padding(.trailing, 6).padding(.vertical, 10)
                .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(Theme.danger.opacity(0.35), lineWidth: 1))
                .shadow(color: .black.opacity(0.12), radius: 12, y: 6)
                .padding(.horizontal, 12).padding(.top, 4)
                .onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: { frame($0) }
                .onDisappear { frame(.zero) }
                .transition(.move(edge: .top).combined(with: .opacity))
                .gesture(DragGesture(minimumDistance: 10).onEnded { if $0.translation.height < 0 { store.problem = nil } })
                .task(id: p) {
                    UINotificationFeedbackGenerator().notificationOccurred(.error)
                    UIAccessibility.post(notification: .announcement, argument: p)
                    try? await Task.sleep(nanoseconds: 7_000_000_000)
                    if store.problem == p { store.problem = nil }
                }
            }
            Spacer()
        }
        .animation(.spring(duration: 0.35), value: store.problem)
        .preferredColorScheme(appearance == "dark" ? .dark : appearance == "light" ? .light : nil)
    }
}
