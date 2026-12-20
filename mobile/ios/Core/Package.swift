// swift-tools-version: 6.0
// What the app decides without a screen: reading a pairing link, and where a server's page may go.
// Tested on the Mac with `swift test`, no simulator needed.
import PackageDescription

let package = Package(
    name: "TucanoCore",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [.library(name: "TucanoCore", targets: ["TucanoCore"])],
    targets: [
        .target(name: "TucanoCore"),
        .testTarget(name: "TucanoCoreTests", dependencies: ["TucanoCore"]),
    ]
)
