import SwiftUI
import TucanoCore

/// The app's four places, as the redesign draws them: a dark pill floating over the paper, the
/// place you're in a light capsule inside it. Hoje counts what waits on you; Conversas has a dot
/// when something's unread; Você is your own initial.
struct TabBar: View {
    @Binding var tab: Int
    var reselect: (Int) -> Void = { _ in }
    @Environment(Store.self) private var store

    static let height: CGFloat = 66

    var body: some View {
        HStack(spacing: 0) {
            item(0, String(localized: "Hoje")) { selected in
                Image(systemName: selected ? "sun.max.fill" : "sun.max").font(.system(size: 20, weight: .semibold))
            }
            .overlay(alignment: .top) {
                if store.waitingCount > 0 {
                    Text(verbatim: "\(store.waitingCount)").font(.system(size: 11, weight: .bold)).foregroundStyle(Theme.onAction).monospacedDigit()
                        .padding(.horizontal, 5).frame(minWidth: 18, minHeight: 18)
                        .background(Theme.action, in: Capsule())
                        .overlay(Capsule().strokeBorder(Theme.ink, lineWidth: 2).padding(-2))
                        .offset(x: 14, y: 2)
                        .allowsHitTesting(false)
                }
            }
            item(1, String(localized: "Conversas")) { selected in
                Image(systemName: selected ? "message.fill" : "message").font(.system(size: 20, weight: .semibold))
            }
            .overlay(alignment: .top) {
                if unread > 0 {
                    Circle().fill(Theme.accent).frame(width: 9, height: 9).offset(x: 14, y: 6).allowsHitTesting(false)
                }
            }
            item(2, String(localized: "Time")) { _ in
                TeamGlyph().stroke(style: StrokeStyle(lineWidth: 1.9, lineCap: .round, lineJoin: .round)).frame(width: 22, height: 22)
            }
            item(3, String(localized: "Você")) { _ in YouGlyph(person: store.me) }
        }
        .padding(.horizontal, 6)
        .frame(height: Self.height)
        .background(Theme.ink, in: Capsule())
        .shadow(color: .black.opacity(0.14), radius: 18, y: 8)
        .padding(.horizontal, 16)
    }

    private var unread: Int { store.conversations.reduce(0) { $0 + $1.unread } }

    private func item<Icon: View>(_ i: Int, _ title: String, @ViewBuilder icon: (Bool) -> Icon) -> some View {
        let selected = tab == i
        return Button {
            if tab == i { reselect(i) } else { tab = i }
        } label: {
            VStack(spacing: 3) {
                icon(selected).frame(height: 24)
                Text(title).font(.system(size: 11, weight: selected ? .bold : .semibold)).lineLimit(1).minimumScaleFactor(0.8)
            }
            .foregroundStyle(selected ? Theme.ink : Theme.onInk.opacity(0.74))
            .frame(maxWidth: .infinity).frame(height: 54)
            .background { if selected { Capsule().fill(Theme.bg) } }
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label(i, title))
        .accessibilityIdentifier(title)
        .accessibilityAddTraits(selected ? [.isSelected, .isButton] : .isButton)
    }

    private func label(_ i: Int, _ title: String) -> String {
        if i == 0, store.waitingCount > 0 { return String(localized: "\(title), \(store.waitingCount) esperando") }
        if i == 1, unread > 0 { return String(localized: "\(title), mensagens novas") }
        return title
    }
}

/// The team: two rounded faces side by side over a line (the mockup's glyph).
struct TeamGlyph: Shape {
    func path(in rect: CGRect) -> Path {
        let s = min(rect.width, rect.height) / 24
        var p = Path()
        p.addRoundedRect(in: CGRect(x: 3 * s, y: 7 * s, width: 8 * s, height: 8 * s), cornerSize: CGSize(width: 2.5 * s, height: 2.5 * s), style: .continuous)
        p.addRoundedRect(in: CGRect(x: 13 * s, y: 7 * s, width: 8 * s, height: 8 * s), cornerSize: CGSize(width: 2.5 * s, height: 2.5 * s), style: .continuous)
        p.move(to: CGPoint(x: 5 * s, y: 19 * s))
        p.addLine(to: CGPoint(x: 19 * s, y: 19 * s))
        return p.offsetBy(dx: rect.minX, dy: rect.minY)
    }
}

/// You, on the tab bar: your initial on your color (the same one PersonFace gives you).
struct YouGlyph: View {
    let person: Person?
    var size: CGFloat = 22
    var body: some View {
        if let person, let initial = person.name.first {
            Text(String(initial).uppercased()).font(.system(size: size * 0.46, weight: .heavy, design: .rounded)).foregroundStyle(.white)
                .frame(width: size, height: size)
                .background(Self.tint(person), in: Circle())
        } else {
            Image(systemName: "person.crop.circle.fill").font(.system(size: size))
        }
    }

    /// A person's color, the same on every phone (as PersonFace picks it).
    static func tint(_ person: Person?) -> Color {
        let palette: [UInt32] = [0x3B9EEA, 0x5B6CF0, 0x8B5CF6, 0xE5557A, 0xD08A08, 0x22A35A, 0x14A3A3, 0x5D6470]
        let n = (person?.id ?? "").unicodeScalars.reduce(UInt32(7)) { ($0 &* 31) &+ $1.value }
        return Color(hex: palette[Int(n % UInt32(palette.count))])
    }
}

/// A sentence with names in bold, the way the redesign writes "**Lia** está trabalhando": the
/// bold parts in the text's own color, the rest quieter.
struct Emphasized: View {
    let text: String
    var color: Color? = nil
    var strong: Color? = nil
    var body: some View { Text(Self.attributed(text, strong: strong ?? Theme.text)).foregroundStyle(color ?? Theme.text2) }

    static func attributed(_ s: String, strong: Color) -> AttributedString {
        guard var a = try? AttributedString(markdown: s, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace)) else { return AttributedString(s) }
        for run in a.runs where run.inlinePresentationIntent?.contains(.stronglyEmphasized) == true {
            a[run.range].foregroundColor = strong
        }
        return a
    }
}

extension String {
    /// A name to put between ** in a sentence, without its own markdown getting in the way.
    var markdownSafe: String { replacingOccurrences(of: #"[*_`\[\]]"#, with: "", options: .regularExpression) }
}
