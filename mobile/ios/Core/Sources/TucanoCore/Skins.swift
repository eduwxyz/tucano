import Foundation

/// The eight looks Tucano offers on desktop (`src/renderer/src/skins.css`) and mobile.
/// Keep in sync with `mobile/android/src/core/Skins.ts` (verified by `Skins.test.ts`).
public enum Skin: String, CaseIterable, Codable, Hashable, Sendable {
    case mata
    case praia
    case ipe
    case sertao
    case serra
    case cidade
    case olinda
    case papel

    /// What an install uses when no look has been picked yet (matches today's mobile colors).
    public static let defaultSkin: Skin = .papel
}

/// Illustration colors for the seven landscape scenes (`papel` has none).
public struct SkinArt: Hashable, Sendable {
    public let logo: UInt32
    public let sky: UInt32
    public let glow: UInt32
    public let sun: UInt32
    public let c1: UInt32
    public let c2: UInt32
    public let c3: UInt32
    public let c4: UInt32
    public let c5: UInt32
    public let spark: UInt32
    public let bar: UInt32
}

/// Hex values matching `Theme` slots so SwiftUI and Core tests share one source of truth.
public struct SkinColors: Hashable, Sendable {
    public let bg: UInt32
    public let panel: UInt32
    public let raised: UInt32
    public let border: UInt32
    public let text: UInt32
    public let text2: UInt32
    public let text3: UInt32
    public let accent: UInt32
    public let accentSoft: UInt32
    public let good: UInt32
    public let warn: UInt32
    public let danger: UInt32
    public let action: UInt32
    public let onAction: UInt32
    public let actionText: UInt32
    public let ink: UInt32
    public let onInk: UInt32
    public let chip: UInt32
    public let sunk: UInt32
    public let track: UInt32
    public let art: SkinArt?

    public func withOledCanvas() -> SkinColors {
        SkinColors(
            bg: 0x000000, panel: panel, raised: raised, border: border,
            text: text, text2: text2, text3: text3,
            accent: accent, accentSoft: accentSoft,
            good: good, warn: warn, danger: danger,
            action: action, onAction: onAction, actionText: actionText,
            ink: ink, onInk: onInk, chip: chip, sunk: sunk, track: track,
            art: art
        )
    }
}

public struct SkinPalette: Hashable, Sendable {
    public let light: SkinColors
    public let dark: SkinColors
}

public extension Skin {
    var palette: SkinPalette {
        switch self {
        case .mata: SkinPalette(
            light: SkinColors(
            bg: 0xF8F5EC, panel: 0xFFFDF8, raised: 0xFFFEFA, border: 0xE7E3D9,
            text: 0x23241E, text2: 0x615F55, text3: 0x716E64,
            accent: 0x944106, accentSoft: 0xFFF2DA, good: 0x1F9D55, warn: 0xC27803, danger: 0xD23B3B,
            action: 0xFF962E, onAction: 0x2F1D0A, actionText: 0x944106,
            ink: 0x123E34, onInk: 0xFFFDF6, chip: 0xF4F1E9, sunk: 0xF4F1E9, track: 0xD8D5C9,
            art: SkinArt(
                logo: 0x15221E, sky: 0xFFF5D6, glow: 0xFFCE88, sun: 0xFF922E,
                c1: 0xD99A55, c2: 0x87965A, c3: 0x487456, c4: 0x265C46, c5: 0x1A4939,
                spark: 0xFFFFFF, bar: 0x123E34
            )
        ),
            dark: SkinColors(
            bg: 0x141513, panel: 0x191A18, raised: 0x222421, border: 0x32342F,
            text: 0xF5F2E9, text2: 0xC8C6BA, text3: 0xAFA99D,
            accent: 0xFFB460, accentSoft: 0x352A1D, good: 0x3CCB7F, warn: 0xF2B84B, danger: 0xFF6B6B,
            action: 0xFFA342, onAction: 0x2F1D0A, actionText: 0xFFB460,
            ink: 0xE1EAE2, onInk: 0x0B2A25, chip: 0x2C2E2A, sunk: 0x222421, track: 0x45463F,
            art: SkinArt(
                logo: 0xFFF8E6, sky: 0x102B34, glow: 0x436468, sun: 0xFFCF83,
                c1: 0x3F6666, c2: 0x2A5356, c3: 0x1A4844, c4: 0x133A32, c5: 0x10332C,
                spark: 0xFFEDC6, bar: 0x0B2A25
            )
        )
        )
        case .praia: SkinPalette(
            light: SkinColors(
            bg: 0xF3F8F9, panel: 0xFDFEFE, raised: 0xFFFFFF, border: 0xE0E8EA,
            text: 0x1C2528, text2: 0x55646A, text3: 0x607076,
            accent: 0xA33C14, accentSoft: 0xFFECE3, good: 0x1F9D55, warn: 0xC27803, danger: 0xD23B3B,
            action: 0xFF8A66, onAction: 0x34140A, actionText: 0xA33C14,
            ink: 0x0B4A6B, onInk: 0xFFFDF6, chip: 0xEEF4F5, sunk: 0xEEF4F5, track: 0xCFDBDE,
            art: SkinArt(
                logo: 0x0D2C3B, sky: 0xD9F2F6, glow: 0xFFDCAB, sun: 0xFF9254,
                c1: 0x5B9FA9, c2: 0x58AEBB, c3: 0x2F8BA5, c4: 0x176B8F, c5: 0x083A56,
                spark: 0xFFFFFF, bar: 0x0B4A6B
            )
        ),
            dark: SkinColors(
            bg: 0x101518, panel: 0x14191C, raised: 0x1B2328, border: 0x29333A,
            text: 0xEEF4F5, text2: 0xBFCBCF, text3: 0x9AABB0,
            accent: 0xFFB092, accentSoft: 0x35231D, good: 0x3CCB7F, warn: 0xF2B84B, danger: 0xFF6B6B,
            action: 0xFF9B78, onAction: 0x34140A, actionText: 0xFFB092,
            ink: 0xDCEBF2, onInk: 0x08314A, chip: 0x222B30, sunk: 0x1B2328, track: 0x3A474E,
            art: SkinArt(
                logo: 0xF3FBFF, sky: 0x071C31, glow: 0x2F6786, sun: 0xF8E9C3,
                c1: 0x1D4F66, c2: 0x1F5A75, c3: 0x174C67, c4: 0x0F3F59, c5: 0x05263B,
                spark: 0xDFF1FF, bar: 0x08314A
            )
        )
        )
        case .ipe: SkinPalette(
            light: SkinColors(
            bg: 0xFBF4F7, panel: 0xFFFCFD, raised: 0xFFFFFF, border: 0xEFE3E9,
            text: 0x2A1F27, text2: 0x65545F, text3: 0x796772,
            accent: 0x8A5A00, accentSoft: 0xFFF3D2, good: 0x1F9D55, warn: 0xC27803, danger: 0xD23B3B,
            action: 0xFFC23D, onAction: 0x33240A, actionText: 0x8A5A00,
            ink: 0x5A2347, onInk: 0xFFFDF6, chip: 0xF8EFF3, sunk: 0xF8EFF3, track: 0xE2D0D9,
            art: SkinArt(
                logo: 0x3B1530, sky: 0xFFF0F3, glow: 0xFFCDB8, sun: 0xFF9A76,
                c1: 0xEAB0B6, c2: 0xD28BA4, c3: 0xA85E84, c4: 0x7C3A62, c5: 0x6A2C54,
                spark: 0xFF8FBD, bar: 0x5A2347
            )
        ),
            dark: SkinColors(
            bg: 0x151013, panel: 0x1A1518, raised: 0x231C20, border: 0x352B31,
            text: 0xF7EFF3, text2: 0xD2C2CB, text3: 0xAD9AA5,
            accent: 0xFFD06B, accentSoft: 0x342A17, good: 0x3CCB7F, warn: 0xF2B84B, danger: 0xFF6B6B,
            action: 0xFFCB52, onAction: 0x33240A, actionText: 0xFFD06B,
            ink: 0xF5E3EC, onInk: 0x3D1731, chip: 0x2C2328, sunk: 0x231C20, track: 0x4A3C44,
            art: SkinArt(
                logo: 0xFFF2F8, sky: 0x26122E, glow: 0x7A3A66, sun: 0xFFE0C2,
                c1: 0x6B335C, c2: 0x5C2A50, c3: 0x50244A, c4: 0x47203F, c5: 0x36132B,
                spark: 0xE070A4, bar: 0x3D1731
            )
        )
        )
        case .sertao: SkinPalette(
            light: SkinColors(
            bg: 0xFBF4E9, panel: 0xFFFCF7, raised: 0xFFFEFB, border: 0xEEE2D4,
            text: 0x2B211A, text2: 0x6B5A4C, text3: 0x7A685A,
            accent: 0x8F3D10, accentSoft: 0xFFF0D3, good: 0x1F9D55, warn: 0xC27803, danger: 0xD23B3B,
            action: 0xFFB63D, onAction: 0x35200A, actionText: 0x8F3D10,
            ink: 0x7C3418, onInk: 0xFFFDF6, chip: 0xF7EEE2, sunk: 0xF7EEE2, track: 0xDFCFBD,
            art: SkinArt(
                logo: 0x4A1D0C, sky: 0xFFEDC0, glow: 0xFFA765, sun: 0xF4552D,
                c1: 0xE08A55, c2: 0xCF6B3B, c3: 0xB25029, c4: 0x96421F, c5: 0x5F2610,
                spark: 0xFFFFFF, bar: 0x7C3418
            )
        ),
            dark: SkinColors(
            bg: 0x161210, panel: 0x1B1714, raised: 0x241E1A, border: 0x372E27,
            text: 0xF8EFE6, text2: 0xD5C5B7, text3: 0xB19F90,
            accent: 0xFFC266, accentSoft: 0x35291A, good: 0x3CCB7F, warn: 0xF2B84B, danger: 0xFF6B6B,
            action: 0xFFBE52, onAction: 0x35200A, actionText: 0xFFC266,
            ink: 0xF8E4D6, onInk: 0x4E1F0F, chip: 0x2D2520, sunk: 0x241E1A, track: 0x4D4037,
            art: SkinArt(
                logo: 0xFFF1E0, sky: 0x2A1230, glow: 0xA34A2E, sun: 0xFFCF8A,
                c1: 0x7C351F, c2: 0x6F2E1A, c3: 0x632816, c4: 0x582413, c5: 0x3A1509,
                spark: 0xFFE3C0, bar: 0x4E1F0F
            )
        )
        )
        case .serra: SkinPalette(
            light: SkinColors(
            bg: 0xF5F7FC, panel: 0xFCFDFF, raised: 0xFFFFFF, border: 0xE2E6F0,
            text: 0x1D2130, text2: 0x565C72, text3: 0x666D84,
            accent: 0x3B4CC4, accentSoft: 0xEAEDFF, good: 0x1F9D55, warn: 0xC27803, danger: 0xD23B3B,
            action: 0x4C61E6, onAction: 0xFFFFFF, actionText: 0x3B4CC4,
            ink: 0x2A3566, onInk: 0xFFFDF6, chip: 0xEFF2F9, sunk: 0xEFF2F9, track: 0xD0D6E5,
            art: SkinArt(
                logo: 0x1B2347, sky: 0xEAF0FF, glow: 0xFFD9CF, sun: 0xFF9F8F,
                c1: 0xB5BFE4, c2: 0x8F9BD0, c3: 0x6574B8, c4: 0x465394, c5: 0x1F2850,
                spark: 0xFFFFFF, bar: 0x2A3566
            )
        ),
            dark: SkinColors(
            bg: 0x10121A, panel: 0x15171F, raised: 0x1B1E29, border: 0x2A2E3D,
            text: 0xEEF0F8, text2: 0xC1C6D8, text3: 0x99A0B8,
            accent: 0xA9B6FF, accentSoft: 0x20253F, good: 0x3CCB7F, warn: 0xF2B84B, danger: 0xFF6B6B,
            action: 0x8497FF, onAction: 0x0E1436, actionText: 0xA9B6FF,
            ink: 0xDFE4F7, onInk: 0x1A2147, chip: 0x232735, sunk: 0x1B1E29, track: 0x3C4256,
            art: SkinArt(
                logo: 0xF4F6FF, sky: 0x0B1030, glow: 0x4A4F8F, sun: 0xF3ECCF,
                c1: 0x424C8C, c2: 0x353F79, c3: 0x2A3367, c4: 0x212A57, c5: 0x111737,
                spark: 0xE6EBFF, bar: 0x1A2147
            )
        )
        )
        case .cidade: SkinPalette(
            light: SkinColors(
            bg: 0xF7F6F9, panel: 0xFDFDFD, raised: 0xFFFFFF, border: 0xE6E5EA,
            text: 0x1F1F23, text2: 0x5C5B64, text3: 0x6F6D78,
            accent: 0xB81F54, accentSoft: 0xFFE9F0, good: 0x1F9D55, warn: 0xC27803, danger: 0xD23B3B,
            action: 0xD93369, onAction: 0xFFFFFF, actionText: 0xB81F54,
            ink: 0x2B2833, onInk: 0xFFFDF6, chip: 0xF2F1F5, sunk: 0xF2F1F5, track: 0xD6D4DC,
            art: SkinArt(
                logo: 0x241F30, sky: 0xFFE6D6, glow: 0xF7A3B4, sun: 0xFFD27A,
                c1: 0xD59AB5, c2: 0x97739F, c3: 0x655480, c4: 0x443C58, c5: 0x1F1C26,
                spark: 0xFFE08A, bar: 0x2B2833
            )
        ),
            dark: SkinColors(
            bg: 0x111013, panel: 0x161518, raised: 0x1E1D22, border: 0x2E2C33,
            text: 0xF1F0F4, text2: 0xC8C5CF, text3: 0xA09CAA,
            accent: 0xFF9DBB, accentSoft: 0x35202A, good: 0x3CCB7F, warn: 0xF2B84B, danger: 0xFF6B6B,
            action: 0xFF6F9C, onAction: 0x35091A, actionText: 0xFF9DBB,
            ink: 0xE6E3EC, onInk: 0x1C1A22, chip: 0x27252C, sunk: 0x1E1D22, track: 0x434049,
            art: SkinArt(
                logo: 0xFBF8FF, sky: 0x120F24, glow: 0x5B3A6E, sun: 0xFBE7B5,
                c1: 0x4A3564, c2: 0x3A2D52, c3: 0x2D2541, c4: 0x242032, c5: 0x131118,
                spark: 0xFFD977, bar: 0x1C1A22
            )
        )
        )
        case .olinda: SkinPalette(
            light: SkinColors(
            bg: 0xFBF5F4, panel: 0xFFFDFC, raised: 0xFFFFFF, border: 0xEEE2E2,
            text: 0x2A1D1F, text2: 0x66555A, text3: 0x77656A,
            accent: 0x7D5500, accentSoft: 0xFFF5D3, good: 0x1F9D55, warn: 0xC27803, danger: 0xD23B3B,
            action: 0xFFCF3A, onAction: 0x33240A, actionText: 0x7D5500,
            ink: 0x9B2335, onInk: 0xFFFDF6, chip: 0xF8EEEE, sunk: 0xF8EEEE, track: 0xE1D0D1,
            art: SkinArt(
                logo: 0x4A0F1A, sky: 0xD8F0FA, glow: 0xFFE2B5, sun: 0xFFB03B,
                c1: 0x86C5A0, c2: 0x5AA886, c3: 0xFFCB45, c4: 0x3AA3C9, c5: 0xF27C92,
                spark: 0xFFFFFF, bar: 0x9B2335
            )
        ),
            dark: SkinColors(
            bg: 0x151011, panel: 0x1A1516, raised: 0x231C1D, border: 0x362B2D,
            text: 0xF8EFEF, text2: 0xD3C2C4, text3: 0xAE9B9E,
            accent: 0xFFD663, accentSoft: 0x342B18, good: 0x3CCB7F, warn: 0xF2B84B, danger: 0xFF6B6B,
            action: 0xFFD34F, onAction: 0x33240A, actionText: 0xFFD663,
            ink: 0xF8E1E3, onInk: 0x5E1421, chip: 0x2D2325, sunk: 0x231C1D, track: 0x4B3D3F,
            art: SkinArt(
                logo: 0xFFF3EA, sky: 0x0F1838, glow: 0x6A3A68, sun: 0xFFE6B0,
                c1: 0x35705F, c2: 0x24544C, c3: 0xC28A2C, c4: 0x2A6C93, c5: 0xA9465F,
                spark: 0xFFE3A0, bar: 0x5E1421
            )
        )
        )
        case .papel: SkinPalette(
            light: SkinColors(
            bg: 0xF4EFE6, panel: 0xFFFDF9, raised: 0xFFFFFF, border: 0xE8E3DA,
            text: 0x1D1A16, text2: 0x5F584E, text3: 0x69635A,
            accent: 0xD9581A, accentSoft: 0xFBE9DE, good: 0x1F9D55, warn: 0xC27803, danger: 0xD23B3B,
            action: 0xC84E12, onAction: 0xFFFFFF, actionText: 0xB8460F,
            ink: 0x1D1A16, onInk: 0xF4EFE6, chip: 0xEAE3D7, sunk: 0xE9E1D4, track: 0xD9D2C6,
            art: nil
        ),
            dark: SkinColors(
            bg: 0x121110, panel: 0x1C1A18, raised: 0x22201D, border: 0x2A2825,
            text: 0xEFEAE2, text2: 0xAAA39A, text3: 0x99938A,
            accent: 0xFF8A3D, accentSoft: 0x3A2316, good: 0x3CCB7F, warn: 0xF2B84B, danger: 0xFF6B6B,
            action: 0xE8692A, onAction: 0x1D1A16, actionText: 0xFF9A55,
            ink: 0xEFEAE2, onInk: 0x1D1A16, chip: 0x2A2724, sunk: 0x22201D, track: 0x3A3632,
            art: nil
        )
        )
        }
    }

    /// Colors for a skin and mode; OLED keeps a true black canvas over the dark palette.
    func colors(dark: Bool, oled: Bool = false) -> SkinColors {
        let base = dark || oled ? palette.dark : palette.light
        return oled ? base.withOledCanvas() : base
    }

    /// Landscape illustration colors for a skin and mode, or nil for `.papel`.
    func art(dark: Bool) -> SkinArt? {
        (dark ? palette.dark : palette.light).art
    }
}
