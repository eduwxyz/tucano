import SwiftUI
import TucanoCore
import UIKit

/// Tucano's own colors, as the desktop draws them (skins.css): eight looks, light and dark, plus OLED black.
enum Theme {
    // Dark and OLED share a color scheme. Invalidate color readers without resetting navigation.
    @MainActor @Observable final class Appearance {
        var oled = UserDefaults.standard.string(forKey: "appearance") == "oled"
        var skin: Skin = UserDefaults.standard.string(forKey: "skin").flatMap(Skin.init(rawValue:)) ?? .defaultSkin
    }
    @MainActor static let appearance = Appearance()

    private static let lastSkinKey = "skin"
    private static func serverSkinKey(_ serverId: UUID) -> String { "skin-\(serverId.uuidString)" }

    @MainActor static func cachedSkin(for serverId: UUID) -> Skin? {
        UserDefaults.standard.string(forKey: serverSkinKey(serverId)).flatMap(Skin.init(rawValue:))
    }

    @MainActor static func cacheSkin(_ skin: Skin, for serverId: UUID) {
        appearance.skin = skin
        UserDefaults.standard.set(skin.rawValue, forKey: lastSkinKey)
        UserDefaults.standard.set(skin.rawValue, forKey: serverSkinKey(serverId))
    }

    private struct DynamicSkin: Sendable {
        let bg: Color
        let panel: Color
        let raised: Color
        let border: Color
        let text: Color
        let text2: Color
        let text3: Color
        let accent: Color
        let accentSoft: Color
        let good: Color
        let warn: Color
        let danger: Color
        let action: Color
        let onAction: Color
        let actionText: Color
        let ink: Color
        let onInk: Color
        let chip: Color
        let sunk: Color
        let track: Color
        let artLogo: Color
        let artSky: Color
        let hasArt: Bool

        init(_ skin: Skin) {
            let p = skin.palette
            bg = Theme.dynamic(light: p.light.bg, dark: p.dark.bg)
            panel = Theme.dynamic(light: p.light.panel, dark: p.dark.panel)
            raised = Theme.dynamic(light: p.light.raised, dark: p.dark.raised)
            border = Theme.dynamic(light: p.light.border, dark: p.dark.border)
            text = Theme.dynamic(light: p.light.text, dark: p.dark.text)
            text2 = Theme.dynamic(light: p.light.text2, dark: p.dark.text2)
            text3 = Theme.dynamic(light: p.light.text3, dark: p.dark.text3)
            accent = Theme.dynamic(light: p.light.accent, dark: p.dark.accent)
            accentSoft = Theme.dynamic(light: p.light.accentSoft, dark: p.dark.accentSoft)
            good = Theme.dynamic(light: p.light.good, dark: p.dark.good)
            warn = Theme.dynamic(light: p.light.warn, dark: p.dark.warn)
            danger = Theme.dynamic(light: p.light.danger, dark: p.dark.danger)
            action = Theme.dynamic(light: p.light.action, dark: p.dark.action)
            onAction = Theme.dynamic(light: p.light.onAction, dark: p.dark.onAction)
            actionText = Theme.dynamic(light: p.light.actionText, dark: p.dark.actionText)
            ink = Theme.dynamic(light: p.light.ink, dark: p.dark.ink)
            onInk = Theme.dynamic(light: p.light.onInk, dark: p.dark.onInk)
            chip = Theme.dynamic(light: p.light.chip, dark: p.dark.chip)
            sunk = Theme.dynamic(light: p.light.sunk, dark: p.dark.sunk)
            track = Theme.dynamic(light: p.light.track, dark: p.dark.track)
            if let lightArt = p.light.art, let darkArt = p.dark.art {
                artLogo = Theme.dynamic(light: lightArt.logo, dark: darkArt.logo)
                artSky = Theme.dynamic(light: lightArt.sky, dark: darkArt.sky)
                hasArt = true
            } else {
                artLogo = text
                artSky = bg
                hasArt = false
            }
        }
    }

    @MainActor private static let skins: [Skin: DynamicSkin] = Dictionary(uniqueKeysWithValues: Skin.allCases.map { ($0, DynamicSkin($0)) })
    @MainActor private static let fallbackSkin = DynamicSkin(.defaultSkin)
    @MainActor private static var current: DynamicSkin { skins[appearance.skin] ?? fallbackSkin }

    @MainActor static var bg: Color { appearance.oled ? .black : current.bg }
    @MainActor static var panel: Color { current.panel }
    @MainActor static var raised: Color { current.raised }
    @MainActor static var border: Color { current.border }
    @MainActor static var text: Color { current.text }
    @MainActor static var text2: Color { current.text2 }
    @MainActor static var text3: Color { current.text3 }
    @MainActor static var accent: Color { current.accent }
    @MainActor static var accentSoft: Color { current.accentSoft }
    @MainActor static var good: Color { current.good }
    @MainActor static var warn: Color { current.warn }
    @MainActor static var danger: Color { current.danger }

    // The 2026 redesign (the "nova proposta" canvas): fewer boxes, soft fills instead of hairlines.
    /// A primary button's fill.
    @MainActor static var action: Color { current.action }
    /// Text and icons on top of `action` (dark on yellow/orange looks, white on dark fills).
    @MainActor static var onAction: Color { current.onAction }
    /// The accent color for text and links on the page.
    @MainActor static var actionText: Color { current.actionText }
    /// The dark pill: the tab bar, a chosen chip, a strong button. Inverts in dark mode.
    @MainActor static var ink: Color { current.ink }
    @MainActor static var onInk: Color { current.onInk }
    /// A chip or a quiet button's fill, a sunk area.
    @MainActor static var chip: Color { current.chip }
    @MainActor static var sunk: Color { current.sunk }
    /// A dot not reached yet, a track.
    @MainActor static var track: Color { current.track }
    /// Landscape sky and high-contrast greeting ink for scenic skins.
    @MainActor static var hasArt: Bool { current.hasArt }
    @MainActor static var artLogo: Color { current.artLogo }
    @MainActor static var artSky: Color { current.artSky }
    @MainActor static func art(dark: Bool) -> SkinArt? { appearance.skin.art(dark: dark) }

    /// An agent's color as a soft background: its card, its chat's header.
    @MainActor static func agentSoft(_ name: String, custom: String? = nil) -> Color {
        let base = UIColor(agent(name, custom: custom))
        let palette = appearance.skin.palette
        let lightUnder = palette.light.raised
        let darkUnder = palette.dark.panel
        return Color(UIColor { t in
            let under = t.userInterfaceStyle == .dark ? UIColor(hex: darkUnder) : UIColor(hex: lightUnder)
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
