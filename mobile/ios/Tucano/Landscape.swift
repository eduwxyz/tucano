import SwiftUI
import TucanoCore

/// The scenic illustration from Tucano v0.9.0 (`src/renderer/src/components/Landscape.tsx`),
/// drawn natively in SwiftUI `Canvas` in the look's day or night palette and melting into `ground`.
struct LandscapeView: View {
    let skin: Skin
    let dark: Bool
    let ground: Color

    private static let viewW: CGFloat = 252
    private static let viewH: CGFloat = 136

    var body: some View {
        if skin != .papel, let art = skin.art(dark: dark) {
            let sky = Color(hex: art.sky)
            let glow = Color(hex: art.glow)
            let sun = Color(hex: art.sun)
            let c1 = Color(hex: art.c1)
            let c2 = Color(hex: art.c2)
            let c3 = Color(hex: art.c3)
            let c4 = Color(hex: art.c4)
            let c5 = Color(hex: art.c5)
            let spark = Color(hex: art.spark)
            let baseGround = ground
            let isDark = dark
            let place = skin

            Canvas { ctx, size in
                let sx = size.width / Self.viewW
                let sy = size.height / Self.viewH
                ctx.scaleBy(x: sx, y: sy)

                // Sky gradient (0 → 0.72 matches desktop SVG stop offset)
                let skyRect = CGRect(x: 0, y: 0, width: Self.viewW, height: Self.viewH)
                ctx.fill(
                    Path(skyRect),
                    with: .linearGradient(
                        Gradient(stops: [
                            .init(color: sky, location: 0.0),
                            .init(color: glow, location: 0.72),
                        ]),
                        startPoint: CGPoint(x: 0, y: 0),
                        endPoint: CGPoint(x: 0, y: Self.viewH)
                    )
                )

                if isDark {
                    Self.drawStars(&ctx, color: spark)
                }

                switch place {
                case .mata:
                    Self.drawSun(&ctx, x: 183, y: 85, r: 26, color: sun)
                    Self.drawLand(&ctx, "M0 86Q23 78 46 87T88 92Q107 89 123 94T157 91Q179 84 206 91L252 70", color: c1)
                    Self.drawLand(&ctx, "M0 84Q36 71 73 90T130 100Q151 93 184 97Q220 98 252 69", color: c2)
                    Self.drawLand(&ctx, "M0 96Q29 83 72 97Q114 113 161 104T252 78", color: c3)
                    Self.drawLand(&ctx, "M0 93C24 93 41 96 69 104C100 114 156 120 194 101Q220 89 252 92", color: c4)
                    if !isDark { Self.drawBirds(&ctx, x: 109, y: 61, color: c5) }
                    Self.drawFronds(&ctx, x: 30, y: 117, deg: 34, scale: 1.28, color: c5)
                    Self.drawFronds(&ctx, x: 212, y: 120, deg: -20, scale: 0.79, color: c5)
                    Self.drawLand(&ctx, "M0 61Q15 68 16 94Q23 79 44 79Q40 88 27 96Q50 89 65 94Q58 100 43 102Q61 103 76 111Q106 119 145 117Q174 116 202 108Q211 88 227 81Q227 94 216 102Q229 96 236 80Q244 66 252 65", color: baseGround)
                    Self.drawFronds(&ctx, x: 254, y: 111, deg: 0, scale: 1.08, color: baseGround)
                    Self.drawFronds(&ctx, x: 68, y: 119, deg: 73, scale: 0.58, color: baseGround)
                    ctx.fill(Self.svgPath("M0 84Q7 87 19 109Q4 102 0 99M0 101Q21 108 34 119Q8 115 0 109M252 88Q249 100 229 113Q238 94 252 88M252 104Q246 115 236 118Q240 109 252 104"), with: .color(c4))

                case .praia:
                    Self.drawSun(&ctx, x: 178, y: 88, r: 24, color: sun)
                    ctx.fill(Self.svgPath("M0 90Q8 72 26 70Q42 70 50 84Q58 80 64 90ZM58 90Q71 57 84 56Q98 57 105 77Q111 80 118 90Z"), with: .color(c1))
                    ctx.fill(Path(CGRect(x: 0, y: 89, width: Self.viewW, height: 47)), with: .color(c2))
                    ctx.stroke(Self.svgPath("M162 92h32M168 96h21M158 100h18M181 101h14"), with: .color(sun.opacity(0.75)), style: StrokeStyle(lineWidth: 1.6, lineCap: .round))
                    var boat = ctx
                    boat.translateBy(x: 131, y: 76)
                    boat.fill(Self.svgPath("M0 14V-6L10 12Z"), with: .color(spark))
                    boat.fill(Self.svgPath("M-2 0V13H-9Z"), with: .color(spark.opacity(0.8)))
                    boat.fill(Self.svgPath("M-10 15H12L8 19H-6Z"), with: .color(c5))
                    Self.drawLand(&ctx, "M0 104Q20 98 40 104T80 104T120 104T160 104T200 104T240 104T280 104", color: c3)
                    let wave = "M-12 112Q10 105 32 112T76 112T120 112T164 112T208 112T252 112"
                    Self.drawLand(&ctx, wave, color: c4)
                    ctx.stroke(Self.svgPath(wave), with: .color(spark.opacity(0.5)), lineWidth: 1.2)
                    Self.drawLand(&ctx, "M0 121Q28 114 58 120T126 121T190 119T252 114", color: baseGround)
                    Self.drawPalm(&ctx, x: 229, y: 84, scale: 0.86, flip: true, color: baseGround)
                    Self.drawPalm(&ctx, x: 13, y: 88, scale: 0.72, flip: false, color: baseGround)
                    if !isDark { Self.drawBirds(&ctx, x: 104, y: 58, color: c5) }

                case .ipe:
                    Self.drawSun(&ctx, x: 150, y: 88, r: 24, color: sun)
                    Self.drawLand(&ctx, "M0 92Q50 74 104 90T200 88T252 82", color: c1)
                    Self.drawLand(&ctx, "M0 100Q44 88 96 100T190 100T252 92", color: c2)
                    Self.drawIpe(&ctx, x: 96, y: 92, scale: 0.42, crown: c3, spark: spark, ground: baseGround)
                    Self.drawLand(&ctx, "M0 110Q60 98 122 110T252 104", color: c4)
                    Self.drawIpe(&ctx, x: 217, y: 94, scale: 0.86, crown: c3, spark: spark, ground: baseGround)
                    Self.drawIpe(&ctx, x: 22, y: 97, scale: 0.72, crown: c3, spark: spark, ground: baseGround)
                    Self.drawLand(&ctx, "M0 120Q40 111 92 119T182 119T252 114", color: baseGround)
                    Self.drawDots(&ctx, at: [
                        (62, 82, 1.7), (74, 98, 1.4), (118, 76, 1.5), (168, 92, 1.7), (176, 70, 1.3),
                        (128, 112, 1.6), (56, 113, 1.8), (152, 116, 1.5), (188, 115, 1.8), (84, 117, 1.3),
                    ], color: spark)

                case .sertao:
                    Self.drawSun(&ctx, x: 172, y: 78, r: 29, color: sun)
                    ctx.fill(Self.svgPath("M0 96V80L10 78 14 71H52L58 82 74 85 82 96ZM196 98 206 84 210 72H252V98Z"), with: .color(c1))
                    Self.drawLand(&ctx, "M0 96Q60 84 122 97T252 92", color: c2)
                    Self.drawLand(&ctx, "M0 105Q70 92 140 106T252 101", color: c3)
                    Self.drawLand(&ctx, "M0 113Q50 104 110 113T252 109", color: c4)
                    Self.drawCactus(&ctx, x: 222, y: 88, scale: 0.95, color: baseGround)
                    Self.drawCactus(&ctx, x: 196, y: 104, scale: 0.5, color: baseGround)
                    Self.drawCactus(&ctx, x: 28, y: 92, scale: 0.8, color: baseGround)
                    Self.drawLand(&ctx, "M0 121Q42 113 98 120T190 119T252 115", color: baseGround)
                    if !isDark { Self.drawBirds(&ctx, x: 102, y: 58, color: c5) }

                case .serra:
                    Self.drawSun(&ctx, x: 160, y: 78, r: 22, color: sun)
                    Self.drawLand(&ctx, "M0 92 24 74 40 84 70 56 92 78 112 68 146 94 176 72 200 86 228 62 252 80", color: c1)
                    Self.drawLand(&ctx, "M0 98 30 86 58 74 88 98 118 86 150 104 190 82 222 98 252 86", color: c2)
                    Self.drawLand(&ctx, "M0 104 36 96 70 106 112 98 158 112 204 98 252 108", color: c3)
                    Self.drawAraucaria(&ctx, x: 92, y: 92, scale: 0.42, color: c4)
                    Self.drawAraucaria(&ctx, x: 110, y: 96, scale: 0.34, color: c4)
                    Self.drawAraucaria(&ctx, x: 176, y: 94, scale: 0.4, color: c4)
                    Self.drawLand(&ctx, "M0 113Q60 102 124 114T252 109", color: c4)
                    Self.drawAraucaria(&ctx, x: 222, y: 84, scale: 1.0, color: baseGround)
                    Self.drawAraucaria(&ctx, x: 196, y: 100, scale: 0.55, color: baseGround)
                    Self.drawAraucaria(&ctx, x: 25, y: 91, scale: 0.82, color: baseGround)
                    Self.drawAraucaria(&ctx, x: 50, y: 104, scale: 0.45, color: baseGround)
                    Self.drawLand(&ctx, "M0 121Q50 113 108 120T252 116", color: baseGround)
                    if !isDark { Self.drawBirds(&ctx, x: 100, y: 60, color: c5) }

                case .cidade:
                    Self.drawSun(&ctx, x: 168, y: 82, r: 24, color: sun)
                    for (x, y, w) in [(0, 82, 14), (18, 74, 12), (46, 84, 16), (74, 78, 11), (100, 88, 15), (128, 80, 10), (196, 84, 14), (226, 76, 13)] {
                        Self.drawTower(&ctx, x: CGFloat(x), y: CGFloat(y), w: CGFloat(w), color: c1, lit: false, spark: spark)
                    }
                    for (x, y, w) in [(8, 90, 13), (34, 82, 11), (60, 93, 16), (86, 86, 11), (112, 95, 15), (184, 92, 12), (212, 84, 11), (240, 90, 13)] {
                        Self.drawTower(&ctx, x: CGFloat(x), y: CGFloat(y), w: CGFloat(w), color: c2, lit: false, spark: spark)
                    }
                    ctx.stroke(Self.svgPath("M143 116 156 66 169 116M148 96H164"), with: .color(c3), lineWidth: 2.6)
                    var cables = ""
                    for i in 0...4 {
                        let d = CGFloat(i)
                        cables += "M\(154 - d * 1.6) \(72 + d * 6) \(112 + d * 7) 112M\(158 + d * 1.6) \(72 + d * 6) \(200 - d * 7) 112"
                    }
                    ctx.stroke(Self.svgPath(cables), with: .color(c3), lineWidth: 0.7)
                    ctx.fill(Path(CGRect(x: 100, y: 111, width: 112, height: 3)), with: .color(c3))
                    for (x, y, w) in [(0, 98, 18), (22, 88, 15), (41, 102, 20), (205, 100, 17), (225, 86, 16)] {
                        Self.drawTower(&ctx, x: CGFloat(x), y: CGFloat(y), w: CGFloat(w), color: c4, lit: true, spark: spark)
                    }
                    Self.drawLand(&ctx, "M0 121Q8 113 18 119Q26 112 38 119Q52 113 64 120Q90 116 124 120T190 119Q198 112 210 118Q222 111 234 118Q244 113 252 118", color: baseGround)

                case .olinda:
                    Self.drawSun(&ctx, x: 176, y: 80, r: 23, color: sun)
                    Self.drawLand(&ctx, "M0 96Q40 78 92 74T190 90T252 84", color: c1)
                    Self.drawLand(&ctx, "M0 104Q60 88 120 92T252 98", color: c2)
                    ctx.fill(Self.svgPath("M86 64H93V80H86ZM105 64H112V80H105ZM92 80V69L99 63L106 69V80Z"), with: .color(spark))
                    ctx.fill(Self.svgPath("M85.5 64 89.5 57 93.5 64ZM104.5 64 108.5 57 112.5 64Z"), with: .color(baseGround.opacity(0.8)))
                    ctx.fill(Self.archPath(cx: 99, y: 73, half: 2, foot: 80), with: .color(baseGround.opacity(0.8)))
                    ctx.fill(Path(ellipseIn: CGRect(x: 97.7, y: 68.7, width: 2.6, height: 2.6)), with: .color(baseGround.opacity(0.8)))
                    Self.drawPalm(&ctx, x: 136, y: 72, scale: 0.44, flip: false, color: baseGround)
                    Self.drawHouse(&ctx, x: -6, w: 30, top: 88, color: c4, two: true, spark: spark, ground: baseGround)
                    Self.drawHouse(&ctx, x: 24, w: 27, top: 97, color: c3, two: false, spark: spark, ground: baseGround)
                    Self.drawHouse(&ctx, x: 51, w: 29, top: 89, color: c5, two: true, spark: spark, ground: baseGround)
                    Self.drawHouse(&ctx, x: 80, w: 27, top: 99, color: c1, two: false, spark: spark, ground: baseGround)
                    Self.drawHouse(&ctx, x: 107, w: 29, top: 95, color: c3, two: false, spark: spark, ground: baseGround)
                    Self.drawHouse(&ctx, x: 136, w: 27, top: 99, color: c4, two: false, spark: spark, ground: baseGround)
                    Self.drawHouse(&ctx, x: 163, w: 29, top: 90, color: c5, two: true, spark: spark, ground: baseGround)
                    Self.drawHouse(&ctx, x: 192, w: 28, top: 98, color: c3, two: false, spark: spark, ground: baseGround)
                    Self.drawHouse(&ctx, x: 220, w: 33, top: 87, color: c4, two: true, spark: spark, ground: baseGround)
                    Self.drawLand(&ctx, "M0 121Q60 114 126 119T252 115", color: baseGround)

                case .papel:
                    break
                }
            }
            .accessibilityHidden(true)
        }
    }

    // MARK: - Scene primitives

    private static func drawSun(_ ctx: inout GraphicsContext, x: CGFloat, y: CGFloat, r: CGFloat, color: Color) {
        let halo = r * 1.4
        ctx.fill(Path(ellipseIn: CGRect(x: x - halo, y: y - halo, width: halo * 2, height: halo * 2)), with: .color(color.opacity(0.16)))
        ctx.fill(Path(ellipseIn: CGRect(x: x - r, y: y - r, width: r * 2, height: r * 2)), with: .color(color))
    }

    private static func drawLand(_ ctx: inout GraphicsContext, _ d: String, color: Color) {
        ctx.fill(svgPath("\(d)V\(viewH)H0Z"), with: .color(color))
    }

    private static func drawBirds(_ ctx: inout GraphicsContext, x: CGFloat, y: CGFloat, color: Color) {
        var c = ctx
        c.translateBy(x: x, y: y)
        c.stroke(svgPath("M0 13q5-1 8 3 2-6 8-7M20 0q3 0 5 3 1-4 5-5"), with: .color(color), style: StrokeStyle(lineWidth: 1.55, lineCap: .round))
    }

    private static func drawStars(_ ctx: inout GraphicsContext, color: Color) {
        let stars: [(CGFloat, CGFloat, CGFloat)] = [
            (171, 38, 1), (146, 52, 0.8), (240, 12, 0.6), (126, 11, 0.8),
            (237, 56, 0.9), (193, 15, 0.7), (22, 70, 0.8), (88, 62, 0.6), (112, 66, 0.8),
        ]
        drawDots(&ctx, at: stars, color: color)
        ctx.fill(svgPath("m155 22 1 3 3 1-3 1-1 3-1-3-3-1 3-1z"), with: .color(color))
    }

    private static func drawDots(_ ctx: inout GraphicsContext, at: [(CGFloat, CGFloat, CGFloat)], color: Color) {
        for (x, y, r) in at {
            ctx.fill(Path(ellipseIn: CGRect(x: x - r, y: y - r, width: r * 2, height: r * 2)), with: .color(color))
        }
    }

    private static func drawFronds(_ ctx: inout GraphicsContext, x: CGFloat, y: CGFloat, deg: CGFloat, scale: CGFloat, color: Color) {
        var c = ctx
        c.translateBy(x: x, y: y)
        c.rotate(by: .degrees(deg))
        c.scaleBy(x: scale, y: scale)
        c.fill(svgPath("M0 0Q2-13 16-21Q14-12 0 0M-2-4Q-7-17 2-34Q6-18-2-4M-7-12Q-19-19-22-36Q-9-31-7-12M-12-18Q-25-18-36-30Q-22-33-12-18M-6-8Q-25-8-31-18Q-17-19-6-8M0 0Q-10 0-20-5Q-11-9 0 0"), with: .color(color))
    }

    private static func drawPalm(_ ctx: inout GraphicsContext, x: CGFloat, y: CGFloat, scale: CGFloat, flip: Bool, color: Color) {
        var c = ctx
        c.translateBy(x: x, y: y)
        c.scaleBy(x: flip ? -scale : scale, y: scale)
        c.fill(svgPath("M-2 62Q4 30-3 0L1-1Q9 30 5 62Z"), with: .color(color))
        let leaf = svgPath("M0 0Q14-9 32-1Q38 3 41 9Q30 4 24 6Q27 3 20 3Q22 6 14 4Q9 4 0 0")
        for angle: CGFloat in [-168, -140, -108, -72, -40, -12, 14] {
            var lc = c
            lc.rotate(by: .degrees(angle))
            lc.fill(leaf, with: .color(color))
        }
    }

    private static func drawCactus(_ ctx: inout GraphicsContext, x: CGFloat, y: CGFloat, scale: CGFloat, color: Color) {
        var c = ctx
        c.translateBy(x: x, y: y)
        c.scaleBy(x: scale, y: scale)
        c.stroke(svgPath("M0 40V-24M0 12H-13V-6M0 2H13V-15"), with: .color(color), style: StrokeStyle(lineWidth: 7, lineCap: .round, lineJoin: .round))
    }

    private static func drawAraucaria(_ ctx: inout GraphicsContext, x: CGFloat, y: CGFloat, scale: CGFloat, color: Color) {
        var c = ctx
        c.translateBy(x: x, y: y)
        c.scaleBy(x: scale, y: scale)
        c.fill(svgPath("M-1.5 46-1-14H1L1.5 46ZM0-16Q-14-14-22-25Q-17-10 0-9Q17-10 22-25Q14-14 0-16M0-6Q-10-5-16-13Q-12-1 0-1Q12-1 16-13Q10-5 0-6"), with: .color(color))
        c.fill(Path(ellipseIn: CGRect(x: -9, y: -24.5, width: 18, height: 9)), with: .color(color))
        drawDots(&c, at: [(-21, -25, 4), (21, -25, 4), (-15, -13, 3.2), (15, -13, 3.2)], color: color)
    }

    private static func drawIpe(_ ctx: inout GraphicsContext, x: CGFloat, y: CGFloat, scale: CGFloat, crown: Color, spark: Color, ground: Color) {
        var c = ctx
        c.translateBy(x: x, y: y)
        c.scaleBy(x: scale, y: scale)
        c.fill(svgPath("M-3 46Q0 22-2 6L-16-8L-13-10L0 1L12-13L15-11L3 8Q2 26 5 46Z"), with: .color(ground))
        drawDots(&c, at: [(-20, -10, 14), (2, -22, 18), (22, -12, 14), (-4, -6, 13), (12, -2, 10)], color: crown)
        drawDots(&c, at: [(-23, -15, 9), (-8, -28, 10), (8, -30, 9), (22, -19, 9), (2, -14, 9), (-14, -4, 6), (16, -6, 6)], color: spark)
    }

    private static func drawTower(_ ctx: inout GraphicsContext, x: CGFloat, y: CGFloat, w: CGFloat, color: Color, lit: Bool, spark: Color) {
        ctx.fill(Path(CGRect(x: x, y: y, width: w, height: viewH - y)), with: .color(color))
        guard lit else { return }
        let rows = Int(ceil((110 - y) / 6))
        let cols = Int(floor((w - 3) / 4.5))
        guard rows > 0, cols > 0 else { return }
        let xi = Int(x)
        for row in 0..<rows {
            for col in 0..<cols where (row * 7 + col * 5 + xi) % 3 != 0 {
                let op: Double = (row + col + xi) % 4 != 0 ? 0.85 : 0.4
                ctx.fill(Path(CGRect(x: x + 2.5 + CGFloat(col) * 4.5, y: y + 4 + CGFloat(row) * 6, width: 2, height: 2.8)), with: .color(spark.opacity(op)))
            }
        }
    }

    private static func archPath(cx: CGFloat, y: CGFloat, half: CGFloat, foot: CGFloat) -> Path {
        var p = Path()
        p.move(to: CGPoint(x: cx - half, y: foot))
        p.addLine(to: CGPoint(x: cx - half, y: y + half))
        p.addArc(center: CGPoint(x: cx, y: y + half), radius: half, startAngle: .degrees(180), endAngle: .degrees(0), clockwise: true)
        p.addLine(to: CGPoint(x: cx + half, y: foot))
        p.closeSubpath()
        return p
    }

    private static func drawHouse(_ ctx: inout GraphicsContext, x: CGFloat, w: CGFloat, top: CGFloat, color: Color, two: Bool, spark: Color, ground: Color) {
        let mid = x + w / 2
        ctx.fill(Path(CGRect(x: x, y: top, width: w + 0.4, height: viewH - top)), with: .color(color))
        ctx.fill(svgPath("M\(x - 1.2) \(top)L\(x + 3.5) \(top - 6)H\(x + w - 3.5)L\(x + w + 1.2) \(top)Z"), with: .color(ground.opacity(0.78)))
        ctx.fill(Path(CGRect(x: x, y: top, width: w + 0.4, height: 1.8)), with: .color(spark.opacity(0.75)))
        if two {
            for dx: CGFloat in [-8.5, 0, 8.5] {
                ctx.fill(archPath(cx: mid + dx, y: top + 4.5, half: 2.1, foot: top + 11.5), with: .color(spark))
            }
        }
        for dx: CGFloat in [-8.5, 8.5] {
            ctx.fill(archPath(cx: mid + dx, y: 106, half: 2.1, foot: 113), with: .color(spark))
        }
        ctx.fill(archPath(cx: mid, y: 105.6, half: 2.9, foot: 122), with: .color(ground))
    }

    // MARK: - Minimal SVG path parser for M/m/L/l/H/h/V/v/Q/q/T/t/C/c/Z/z

    private static func svgPath(_ d: String) -> Path {
        var tokens: [String] = []
        var buf = ""
        let chars = Array(d)
        var i = 0
        func flush() {
            if !buf.isEmpty { tokens.append(buf); buf = "" }
        }
        while i < chars.count {
            let ch = chars[i]
            if ch.isLetter && ch != "e" && ch != "E" {
                flush()
                tokens.append(String(ch))
            } else if ch == "," || ch.isWhitespace {
                flush()
            } else if ch == "-" && !buf.isEmpty && buf.last != "e" && buf.last != "E" {
                flush()
                buf.append(ch)
            } else if ch == "." && buf.contains(".") {
                flush()
                buf.append(ch)
            } else {
                buf.append(ch)
            }
            i += 1
        }
        flush()

        var path = Path()
        var idx = 0
        var cmd: Character = "M"
        var cur = CGPoint.zero
        var start = CGPoint.zero
        var lastCtrl: CGPoint? = nil
        var lastCmd: Character = " "

        func nextNum() -> CGFloat {
            guard idx < tokens.count, let v = Double(tokens[idx]) else { return 0 }
            idx += 1
            return CGFloat(v)
        }
        func hasNum() -> Bool {
            guard idx < tokens.count, let first = tokens[idx].first else { return false }
            return first.isNumber || first == "-" || first == "."
        }

        while idx < tokens.count {
            if tokens[idx].count == 1, let ch = tokens[idx].first, ch.isLetter {
                cmd = ch
                idx += 1
            }
            switch cmd {
            case "M", "m":
                let rel = cmd == "m"
                let x = (rel ? cur.x : 0) + nextNum()
                let y = (rel ? cur.y : 0) + nextNum()
                cur = CGPoint(x: x, y: y)
                start = cur
                path.move(to: cur)
                cmd = rel ? "l" : "L"
                lastCtrl = nil
            case "L", "l":
                while hasNum() {
                    let rel = cmd == "l"
                    cur = CGPoint(x: (rel ? cur.x : 0) + nextNum(), y: (rel ? cur.y : 0) + nextNum())
                    path.addLine(to: cur)
                }
                lastCtrl = nil
            case "H", "h":
                while hasNum() {
                    let rel = cmd == "h"
                    cur.x = (rel ? cur.x : 0) + nextNum()
                    path.addLine(to: cur)
                }
                lastCtrl = nil
            case "V", "v":
                while hasNum() {
                    let rel = cmd == "v"
                    cur.y = (rel ? cur.y : 0) + nextNum()
                    path.addLine(to: cur)
                }
                lastCtrl = nil
            case "Q", "q":
                while hasNum() {
                    let rel = cmd == "q"
                    let cx = (rel ? cur.x : 0) + nextNum()
                    let cy = (rel ? cur.y : 0) + nextNum()
                    let ex = (rel ? cur.x : 0) + nextNum()
                    let ey = (rel ? cur.y : 0) + nextNum()
                    let ctrl = CGPoint(x: cx, y: cy)
                    cur = CGPoint(x: ex, y: ey)
                    path.addQuadCurve(to: cur, control: ctrl)
                    lastCtrl = ctrl
                    lastCmd = "Q"
                }
            case "T", "t":
                while hasNum() {
                    let rel = cmd == "t"
                    let ctrl: CGPoint
                    if let lc = lastCtrl, lastCmd == "Q" || lastCmd == "T" {
                        ctrl = CGPoint(x: 2 * cur.x - lc.x, y: 2 * cur.y - lc.y)
                    } else {
                        ctrl = cur
                    }
                    let ex = (rel ? cur.x : 0) + nextNum()
                    let ey = (rel ? cur.y : 0) + nextNum()
                    cur = CGPoint(x: ex, y: ey)
                    path.addQuadCurve(to: cur, control: ctrl)
                    lastCtrl = ctrl
                    lastCmd = "T"
                }
            case "C", "c":
                while hasNum() {
                    let rel = cmd == "c"
                    let c1 = CGPoint(x: (rel ? cur.x : 0) + nextNum(), y: (rel ? cur.y : 0) + nextNum())
                    let c2 = CGPoint(x: (rel ? cur.x : 0) + nextNum(), y: (rel ? cur.y : 0) + nextNum())
                    cur = CGPoint(x: (rel ? cur.x : 0) + nextNum(), y: (rel ? cur.y : 0) + nextNum())
                    path.addCurve(to: cur, control1: c1, control2: c2)
                    lastCtrl = c2
                    lastCmd = "C"
                }
            case "Z", "z":
                path.closeSubpath()
                cur = start
                lastCtrl = nil
            default:
                idx += 1
            }
            if cmd != "Q" && cmd != "q" && cmd != "T" && cmd != "t" && cmd != "C" && cmd != "c" {
                lastCmd = cmd
            }
        }
        return path
    }
}
