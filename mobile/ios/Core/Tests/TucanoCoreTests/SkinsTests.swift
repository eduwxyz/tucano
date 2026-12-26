import Foundation
import Testing
@testable import TucanoCore

@Suite("Skins")
struct SkinsTests {
    private func luminance(_ hex: UInt32) -> Double {
        let r = Double((hex >> 16) & 0xFF) / 255.0
        let g = Double((hex >> 8) & 0xFF) / 255.0
        let b = Double(hex & 0xFF) / 255.0
        func linear(_ v: Double) -> Double {
            v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4)
        }
        return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
    }

    private func contrast(_ a: UInt32, _ b: UInt32) -> Double {
        let la = luminance(a)
        let lb = luminance(b)
        return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)
    }

    private func blend(_ fg: UInt32, over bg: UInt32, alpha: Double) -> UInt32 {
        func mix(_ shift: Int) -> UInt32 {
            let f = Double((fg >> shift) & 0xFF)
            let b = Double((bg >> shift) & 0xFF)
            return UInt32((f * alpha + b * (1.0 - alpha)).rounded()) & 0xFF
        }
        return (mix(16) << 16) | (mix(8) << 8) | mix(0)
    }

    @Test("includes all eight desktop looks with paper as default")
    func casesAndDefault() {
        #expect(Skin.allCases.map(\.rawValue) == ["mata", "praia", "ipe", "sertao", "serra", "cidade", "olinda", "papel"])
        #expect(Skin.defaultSkin == .papel)
    }

    @Test("decodes Settings.skin leniently while preserving raw JSON")
    func settingsDecode() throws {
        let withSkin = try JSONDecoder().decode(Settings.self, from: Data(#"{"workspaceName":"DM","theme":"dark","skin":"mata","extra":1}"#.utf8))
        #expect(withSkin.skin == .mata)
        #expect(withSkin.raw["extra"] == .number(1))

        let missing = try JSONDecoder().decode(Settings.self, from: Data(#"{"workspaceName":"DM"}"#.utf8))
        #expect(missing.skin == nil)

        let unknown = try JSONDecoder().decode(Settings.self, from: Data(#"{"workspaceName":"DM","skin":"arara"}"#.utf8))
        #expect(unknown.skin == nil)
        #expect(unknown.raw["skin"] == .string("arara"))
    }

    @Test("OLED keeps a true black canvas over the dark palette")
    func oledCanvas() {
        for skin in Skin.allCases {
            let dark = skin.colors(dark: true, oled: false)
            let oled = skin.colors(dark: true, oled: true)
            #expect(oled.bg == 0x000000)
            #expect(oled.panel == dark.panel)
            #expect(oled.action == dark.action)
            #expect(oled.onAction == dark.onAction)
            #expect(oled.ink == dark.ink)
            #expect(oled.onInk == dark.onInk)
        }
    }

    @Test("keeps every text and control pair WCAG AA readable in light, dark, and OLED")
    func contrastChecks() {
        var weak: [String] = []
        let modes: [(String, Bool, Bool)] = [
            ("light", false, false),
            ("dark", true, false),
            ("oled", true, true),
        ]
        for skin in Skin.allCases {
            for (name, dark, oled) in modes {
                let c = skin.colors(dark: dark, oled: oled)
                var pairs: [(String, UInt32, UInt32)] = [
                    ("text/bg", c.text, c.bg),
                    ("text/panel", c.text, c.panel),
                    ("text/raised", c.text, c.raised),
                    ("text/chip", c.text, c.chip),
                    ("text/sunk", c.text, c.sunk),
                    ("text2/bg", c.text2, c.bg),
                    ("text2/panel", c.text2, c.panel),
                    ("text2/raised", c.text2, c.raised),
                    ("text2/chip", c.text2, c.chip),
                    ("text2/sunk", c.text2, c.sunk),
                    ("text3/bg", c.text3, c.bg),
                    ("text3/panel", c.text3, c.panel),
                    ("text3/raised", c.text3, c.raised),
                    ("text3/chip", c.text3, c.chip),
                    ("text3/sunk", c.text3, c.sunk),
                    ("text/accentSoft", c.text, c.accentSoft),
                    ("text2/accentSoft", c.text2, c.accentSoft),
                    ("actionText/accentSoft", c.actionText, c.accentSoft),
                    ("actionText/bg", c.actionText, c.bg),
                    ("actionText/panel", c.actionText, c.panel),
                    ("actionText/raised", c.actionText, c.raised),
                    ("onAction/action", c.onAction, c.action),
                    ("onInk/ink", c.onInk, c.ink),
                    ("ink/bg", c.ink, c.bg),
                ]
                if skin != .papel {
                    pairs.append(("accent/bg", c.accent, c.bg))
                    pairs.append(("accent/panel", c.accent, c.panel))
                }
                for (label, fg, bg) in pairs {
                    let ratio = contrast(fg, bg)
                    if ratio < 4.5 {
                        weak.append("\(skin.rawValue) \(name): \(label) = \(String(format: "%.2f", ratio))")
                    }
                }
                let inactive = blend(c.onInk, over: c.ink, alpha: 0.74)
                let tabRatio = contrast(inactive, c.ink)
                if tabRatio < 4.5 {
                    weak.append("\(skin.rawValue) \(name): onInk@74%/ink = \(String(format: "%.2f", tabRatio))")
                }
            }
        }
        #expect(weak.isEmpty)
    }

    @Test("provides landscape art tokens for seven scenic looks and keeps art.logo WCAG AA readable")
    func artTokensAndContrast() {
        var weak: [String] = []
        for skin in Skin.allCases {
            for dark in [false, true] {
                let mode = dark ? "dark" : "light"
                let art = skin.art(dark: dark)
                if skin == .papel {
                    #expect(art == nil)
                    continue
                }
                guard let art else {
                    weak.append("\(skin.rawValue) \(mode): missing art")
                    continue
                }
                let onSky = contrast(art.logo, art.sky)
                let onGlow = contrast(art.logo, art.glow)
                let dateOnSky = contrast(blend(art.logo, over: art.sky, alpha: 0.78), art.sky)
                if onSky < 4.5 { weak.append("\(skin.rawValue) \(mode): logo/sky = \(String(format: "%.2f", onSky))") }
                if onGlow < 4.5 { weak.append("\(skin.rawValue) \(mode): logo/glow = \(String(format: "%.2f", onGlow))") }
                if dateOnSky < 4.5 { weak.append("\(skin.rawValue) \(mode): logo@78%/sky = \(String(format: "%.2f", dateOnSky))") }
            }
        }
        #expect(weak.isEmpty)
    }
}
