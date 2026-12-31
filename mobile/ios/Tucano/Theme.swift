import SwiftUI
import UIKit

/// Tucano's own colors, as the desktop draws them (styles.css): a warm paper and ink, the toucan's orange.
enum Theme {
    // Dark and OLED share a color scheme. Invalidate background readers without resetting navigation.
    @MainActor @Observable final class Appearance {
        var oled = UserDefaults.standard.string(forKey: "appearance") == "oled"
    }
    @MainActor static let appearance = Appearance()
    private static let paper = dynamic(light: 0xF4EFE6, dark: 0x121110)
    @MainActor static var bg: Color { appearance.oled ? .black : paper }
    static let panel = dynamic(light: 0xFFFDF9, dark: 0x1C1A18)
    static let raised = dynamic(light: 0xFFFFFF, dark: 0x22201D)
    static let border = dynamic(light: 0xE8E3DA, dark: 0x2A2825)
    static let text = dynamic(light: 0x1D1A16, dark: 0xEFEAE2)
    static let text2 = dynamic(light: 0x5F584E, dark: 0xAAA39A)
    static let text3 = dynamic(light: 0x69635A, dark: 0x99938A)
    static let accent = dynamic(light: 0xD9581A, dark: 0xFF8A3D)
    static let accentSoft = dynamic(light: 0xFBE9DE, dark: 0x3A2316)
    static let good = dynamic(light: 0x1F9D55, dark: 0x3CCB7F)
    static let warn = dynamic(light: 0xC27803, dark: 0xF2B84B)
    static let danger = dynamic(light: 0xD23B3B, dark: 0xFF6B6B)

    // The 2026 redesign (the "nova proposta" canvas): fewer boxes, soft fills instead of hairlines.
    /// A primary button's fill: a deeper orange, so white text on it reads (4.5:1).
    static let action = dynamic(light: 0xC84E12, dark: 0xE8692A)
    /// The orange for text and links on the paper.
    static let actionText = dynamic(light: 0xB8460F, dark: 0xFF9A55)
    /// The dark pill: the tab bar, a chosen chip, a strong button. Inverts in dark mode.
    static let ink = dynamic(light: 0x1D1A16, dark: 0xEFEAE2)
    static let onInk = dynamic(light: 0xF4EFE6, dark: 0x1D1A16)
    /// A chip or a quiet button's fill, a sunk area.
    static let chip = dynamic(light: 0xEAE3D7, dark: 0x2A2724)
    static let sunk = dynamic(light: 0xE9E1D4, dark: 0x22201D)
    /// A dot not reached yet, a track.
    static let track = dynamic(light: 0xD9D2C6, dark: 0x3A3632)

    /// An agent's color as a soft background: its card, its chat's header.
    static func agentSoft(_ name: String, custom: String? = nil) -> Color {
        let base = UIColor(agent(name, custom: custom))
        return Color(UIColor { t in
            let under = t.userInterfaceStyle == .dark ? UIColor(hex: 0x1C1A18) : UIColor(hex: 0xFFFFFF)
            return blend(base, over: under, t.userInterfaceStyle == .dark ? 0.24 : 0.17)
        })
    }

    private static func blend(_ top: UIColor, over bottom: UIColor, _ amount: CGFloat) -> UIColor {
        var r1: CGFloat = 0, g1: CGFloat = 0, b1: CGFloat = 0, a1: CGFloat = 0, r2: CGFloat = 0, g2: CGFloat = 0, b2: CGFloat = 0, a2: CGFloat = 0
        top.getRed(&r1, green: &g1, blue: &b1, alpha: &a1)
        bottom.getRed(&r2, green: &g2, blue: &b2, alpha: &a2)
        return UIColor(red: r2 + (r1 - r2) * amount, green: g2 + (g1 - g2) * amount, blue: b2 + (b1 - b2) * amount, alpha: 1)
    }

    /// The eight colors an agent can have (ui.tsx HEX).
    static func agent(_ name: String, custom: String? = nil) -> Color {
        if let custom, let hex = UInt32(custom.dropFirst(), radix: 16), custom.hasPrefix("#") { return Color(hex: hex) }
        let hex: [String: UInt32] = ["sky": 0x3B9EEA, "indigo": 0x5B6CF0, "violet": 0x8B5CF6, "rose": 0xE5557A, "amber": 0xE3A008, "green": 0x22A35A, "teal": 0x14A3A3, "graphite": 0x5D6470]
        return Color(hex: hex[name] ?? 0x5D6470)
    }

    /// One of the eight colors as #rrggbb, the way a drawn character takes it.
    static func hex(_ name: String) -> String {
        ["sky": "#3b9eea", "indigo": "#5b6cf0", "violet": "#8b5cf6", "rose": "#e5557a", "amber": "#e3a008", "green": "#22a35a", "teal": "#14a3a3", "graphite": "#5d6470"][name] ?? "#5d6470"
    }

    /// An agent's color for text: on the light paper, a deeper shade of it, so a pale pink still reads.
    static func agentText(_ name: String, custom: String? = nil) -> Color {
        let base = UIColor(agent(name, custom: custom))
        return Color(UIColor { t in
            guard t.userInterfaceStyle != .dark else { return base }
            var h: CGFloat = 0, s: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
            base.getHue(&h, saturation: &s, brightness: &b, alpha: &a)
            return UIColor(hue: h, saturation: min(1, s * 1.15), brightness: min(b, 0.62), alpha: a)
        })
    }

    /// White on a strong color, a dark ink on a light one.
    static func ink(on hex: String) -> Color {
        guard let v = UInt32(hex.dropFirst(), radix: 16), hex.count == 7 else { return .white }
        let r = Double((v >> 16) & 0xFF) / 255, g = Double((v >> 8) & 0xFF) / 255, b = Double(v & 0xFF) / 255
        return 0.299 * r + 0.587 * g + 0.114 * b > 0.62 ? Color(hex: 0x1D1A16) : .white
    }

    static func dynamic(light: UInt32, dark: UInt32) -> Color {
        Color(UIColor { $0.userInterfaceStyle == .dark ? UIColor(hex: dark) : UIColor(hex: light) })
    }
}

extension Color {
    init(hex: UInt32) { self.init(UIColor(hex: hex)) }
}

extension UIColor {
    convenience init(hex: UInt32) {
        self.init(red: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255, blue: CGFloat(hex & 0xFF) / 255, alpha: 1)
    }
}

extension View {
    /// A card: the panel color on the paper, big soft corners, no hairline.
    func card(padding: CGFloat = 16) -> some View {
        self.padding(padding)
            .background(Theme.panel, in: RoundedRectangle(cornerRadius: 26, style: .continuous))
    }
}

extension Font {
    /// The rounded, heavy titles of the redesign (SF Pro Rounded).
    static func display(_ size: CGFloat, _ weight: Font.Weight = .heavy) -> Font { .system(size: size, weight: weight, design: .rounded) }
}

/// Time, the way a person says it: "agora", "há 5 min", "ontem", "12 de out".
enum When {
    static func ago(_ ms: Double) -> String {
        let d = Date(timeIntervalSince1970: ms / 1000)
        let s = -d.timeIntervalSinceNow
        if s < 60 { return String(localized: "agora") }
        if s < 3600 { return String(localized: "há \(Int(s / 60)) min") }
        if Calendar.current.isDateInToday(d) { return d.formatted(date: .omitted, time: .shortened) }
        if Calendar.current.isDateInYesterday(d) { return String(localized: "ontem") }
        return d.formatted(.dateTime.day().month(.abbreviated))
    }

    /// A day's name: "Hoje", "Ontem", "17 de dezembro" (with its year only when it isn't this one).
    static func day(_ day: Date, now: Date = .now) -> String {
        let calendar = Calendar.current
        let today = calendar.startOfDay(for: now)
        if day >= today { return String(localized: "Hoje") } // (a server's clock a little ahead is still today)
        if day == calendar.date(byAdding: .day, value: -1, to: today) { return String(localized: "Ontem") }
        let date = Date.FormatStyle.dateTime.day().month(.wide)
        return day.formatted(calendar.isDate(day, equalTo: now, toGranularity: .year) ? date : date.year())
    }

    static func ahead(_ ms: Double) -> String {
        let d = Date(timeIntervalSince1970: ms / 1000)
        let time = d.formatted(date: .omitted, time: .shortened)
        if Calendar.current.isDateInToday(d) { return String(localized: "hoje, \(time)") }
        if Calendar.current.isDateInTomorrow(d) { return String(localized: "amanhã, \(time)") }
        return d.formatted(.dateTime.weekday(.wide).hour().minute())
    }

    static func duration(_ ms: Double) -> String {
        let s = Int(ms / 1000)
        return s < 60 ? "\(max(s, 1)) s" : "\(s / 60) min \(s % 60) s"
    }
}
