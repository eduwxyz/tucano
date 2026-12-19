// XcodeGen runs this on macOS. UIKit can only select icons packaged at build time.
import AppKit
import Foundation

let catalog = URL(fileURLWithPath: "Tucano/Assets.xcassets", isDirectory: true)
let colors = [0xffe0ea, 0x3c4045, 0xf1ece2, 0xbcf6e6, 0xded2ff, 0xc9e8ff, 0x19142e, 0xffe2c6, 0xfff1a2]
let bounds = NSRect(x: 0, y: 0, width: 1024, height: 1024)
let contents = try Data(contentsOf: catalog.appendingPathComponent("AppIcon.appiconset/Contents.json"))
let manager = FileManager.default

func modified(_ url: URL) -> Date {
    (try? url.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast
}

let generatorDate = modified(URL(fileURLWithPath: #filePath))
func artworkDate(_ name: String) -> Date {
    modified(catalog.appendingPathComponent(name + ".imageset/layer.svg"))
}

func layer(_ name: String) throws -> NSImage {
    let url = catalog.appendingPathComponent(name + ".imageset/layer.svg")
    guard let image = NSImage(contentsOf: url), image.isValid else { fatalError("Cannot decode " + name) }
    image.cacheMode = .never
    return image
}

let bases = try (0..<9).map { try layer("ArtBase\($0)") }
let beaks = try (0..<9).map { try layer("ArtBeak\($0)") }
let extras = try (1..<9).map { try layer("ArtExtra\($0)") }
for style in bases.indices {
    for beak in beaks.indices {
        let changed = max(generatorDate, artworkDate("ArtBase\(style)"), artworkDate("ArtBeak\(beak)"), artworkDate("ArtExtra\(style)"))
        for (background, rgb) in colors.enumerated() {
            try autoreleasepool {
                let name = "Tuca\(style)\(background)\(beak)"
                let dir = catalog.appendingPathComponent(name + ".appiconset")
                let target = dir.appendingPathComponent("icon.png")
                let metadata = dir.appendingPathComponent("Contents.json")
                if modified(target) > changed && (try? Data(contentsOf: metadata)) == contents { return }
                try manager.createDirectory(at: dir, withIntermediateDirectories: true)
                guard let bitmap = CGContext(data: nil, width: 1024, height: 1024, bitsPerComponent: 8,
                    bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                    bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { fatalError("Cannot create bitmap") }
                NSGraphicsContext.saveGraphicsState()
                NSGraphicsContext.current = NSGraphicsContext(cgContext: bitmap, flipped: false)
                NSColor(srgbRed: CGFloat(rgb >> 16) / 255, green: CGFloat(rgb >> 8 & 255) / 255,
                        blue: CGFloat(rgb & 255) / 255, alpha: 1).setFill()
                bounds.fill()
                bases[style].draw(in: bounds)
                beaks[beak].draw(in: bounds)
                if style > 0 { extras[style - 1].draw(in: bounds) }
                NSGraphicsContext.restoreGraphicsState()
                guard let image = bitmap.makeImage(), let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:]) else { fatalError(name) }
                try png.write(to: target, options: .atomic)
                if (try? Data(contentsOf: metadata)) != contents {
                    try contents.write(to: metadata, options: .atomic)
                }
            }
        }
    }
}
