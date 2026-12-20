import SwiftUI
import TucanoCore

// The pieces the first minutes share (Home, Scanner, Join, Onboarding): the orange blob the toucan
// sits on, the bar with Voltar and the step dots, chips that wrap, and what an invite leaves for
// the steps after it (it was an invite; what the person said they do).

extension Theme {
    /// The warm orange the toucan sits on in the first minutes (the blob, the scanner's frame).
    static let onboardingBlob = dynamic(light: 0xF08A3E, dark: 0xD9702A)
}

/// A soft, uneven round shape: each corner its own pair of radii, as a fraction of the size
/// (CSS `border-radius: 42% 58% 55% 45% / 48% 42% 58% 52%`).
struct BlobShape: Shape {
    // horizontal radii: top-left, top-right, bottom-right, bottom-left; then the vertical ones
    var h: (CGFloat, CGFloat, CGFloat, CGFloat) = (0.42, 0.58, 0.55, 0.45)
    var v: (CGFloat, CGFloat, CGFloat, CGFloat) = (0.48, 0.42, 0.58, 0.52)

    func path(in r: CGRect) -> Path {
        let k: CGFloat = 0.5523 // a quarter ellipse, as Bézier
        let w = r.width, hh = r.height
        let tl = CGSize(width: h.0 * w, height: v.0 * hh), tr = CGSize(width: h.1 * w, height: v.1 * hh)
        let br = CGSize(width: h.2 * w, height: v.2 * hh), bl = CGSize(width: h.3 * w, height: v.3 * hh)
        var p = Path()
        p.move(to: CGPoint(x: r.minX + tl.width, y: r.minY))
        p.addLine(to: CGPoint(x: r.maxX - tr.width, y: r.minY))
        p.addCurve(to: CGPoint(x: r.maxX, y: r.minY + tr.height),
                   control1: CGPoint(x: r.maxX - tr.width * (1 - k), y: r.minY),
                   control2: CGPoint(x: r.maxX, y: r.minY + tr.height * (1 - k)))
        p.addLine(to: CGPoint(x: r.maxX, y: r.maxY - br.height))
        p.addCurve(to: CGPoint(x: r.maxX - br.width, y: r.maxY),
                   control1: CGPoint(x: r.maxX, y: r.maxY - br.height * (1 - k)),
                   control2: CGPoint(x: r.maxX - br.width * (1 - k), y: r.maxY))
        p.addLine(to: CGPoint(x: r.minX + bl.width, y: r.maxY))
        p.addCurve(to: CGPoint(x: r.minX, y: r.maxY - bl.height),
                   control1: CGPoint(x: r.minX + bl.width * (1 - k), y: r.maxY),
                   control2: CGPoint(x: r.minX, y: r.maxY - bl.height * (1 - k)))
        p.addLine(to: CGPoint(x: r.minX, y: r.minY + tl.height))
        p.addCurve(to: CGPoint(x: r.minX + tl.width, y: r.minY),
                   control1: CGPoint(x: r.minX, y: r.minY + tl.height * (1 - k)),
                   control2: CGPoint(x: r.minX + tl.width * (1 - k), y: r.minY))
        p.closeSubpath()
        return p
    }
}

/// The toucan on its blob: the welcome's, smaller on "Achamos seu Tucano".
struct ToucanOnBlob: View {
    var blob: CGFloat = 250
    var toucan: CGFloat = 196
    var shape = BlobShape()

    var body: some View {
        ZStack {
            shape.fill(Theme.onboardingBlob).frame(width: blob, height: blob)
            Image("Toucan").resizable().scaledToFill()
                .frame(width: toucan, height: toucan)
                .clipShape(RoundedRectangle(cornerRadius: toucan * 0.265, style: .continuous))
                .shadow(color: Color(red: 120 / 255, green: 48 / 255, blue: 10 / 255).opacity(0.28), radius: toucan * 0.1, y: toucan * 0.08)
        }
        .accessibilityHidden(true)
    }
}

/// The top of a step: Voltar on the left, the dots in the middle, and maybe Pular on the right.
struct OnboardingBar: View {
    var back: (() -> Void)? = nil
    var step: Int? = nil
    var of = 3
    var skip: (() -> Void)? = nil

    var body: some View {
        ZStack {
            HStack {
                if let back {
                    Button("Voltar", action: back)
                        .font(.system(size: 16, weight: .semibold)).foregroundStyle(Theme.text2)
                        .frame(minHeight: 44).contentShape(Rectangle())
                }
                Spacer()
                if let skip {
                    Button("Pular", action: skip)
                        .font(.system(size: 16, weight: .semibold)).foregroundStyle(Theme.text2)
                        .frame(minHeight: 44).contentShape(Rectangle())
                }
            }
            if let step { StepDots(step: step, of: of) }
        }
        .frame(height: 44)
        .buttonStyle(.plain)
    }
}

/// Chips (or anything) in rows that wrap, left to right.
struct OnboardingWrap: Layout {
    var spacing: CGFloat = 8

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let rows = arrange(width: proposal.width ?? .infinity, subviews)
        let height = rows.map(\.height).reduce(0, +) + spacing * CGFloat(max(rows.count - 1, 0))
        let width = rows.map(\.width).max() ?? 0
        return CGSize(width: proposal.width ?? width, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var y = bounds.minY
        for row in arrange(width: bounds.width, subviews) {
            var x = bounds.minX
            for i in row.items {
                let size = subviews[i].sizeThatFits(.unspecified)
                subviews[i].place(at: CGPoint(x: x, y: y + (row.height - size.height) / 2), proposal: ProposedViewSize(size))
                x += size.width + spacing
            }
            y += row.height + spacing
        }
    }

    private struct Row { var items: [Int] = []; var width: CGFloat = 0; var height: CGFloat = 0 }

    private func arrange(width: CGFloat, _ subviews: Subviews) -> [Row] {
        var rows = [Row()]
        for i in subviews.indices {
            let size = subviews[i].sizeThatFits(.unspecified)
            if !rows[rows.count - 1].items.isEmpty, rows[rows.count - 1].width + spacing + size.width > width { rows.append(Row()) }
            var row = rows[rows.count - 1]
            row.width += (row.items.isEmpty ? 0 : spacing) + size.width
            row.height = max(row.height, size.height)
            row.items.append(i)
            rows[rows.count - 1] = row
        }
        return rows
    }
}

/// What joining by an invite leaves for the first minutes on that Tucano, on this phone: that it
/// was an invite (the steps are the invitee's), and what the person said they do (saved as their
/// "about" once the Tucano is open and they agreed).
enum OnboardingMemo {
    private static func key(_ what: String, _ server: Server) -> String { "onboarding-\(what)-\(server.id.uuidString)" }

    static func joined(_ server: Server, about: String) {
        UserDefaults.standard.set(true, forKey: key("invited", server))
        let about = about.trimmingCharacters(in: .whitespacesAndNewlines)
        if about.isEmpty { UserDefaults.standard.removeObject(forKey: key("about", server)) } else { UserDefaults.standard.set(about, forKey: key("about", server)) }
    }

    static func invited(_ server: Server) -> Bool { UserDefaults.standard.bool(forKey: key("invited", server)) }
    static func about(_ server: Server) -> String? { UserDefaults.standard.string(forKey: key("about", server)) }

    static func clear(_ server: Server) {
        UserDefaults.standard.removeObject(forKey: key("invited", server))
        UserDefaults.standard.removeObject(forKey: key("about", server))
    }

    static func clearAbout(_ server: Server) { UserDefaults.standard.removeObject(forKey: key("about", server)) }
}
