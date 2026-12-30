import CryptoKit
import Foundation
import Security

/// A Tucano on a computer at home (the desktop app's phone link) has a certificate of its own that
/// no authority vouches for: the QR code carries its fingerprint, and the app talks to that
/// certificate and no other, so someone else on the same Wi-Fi can't stand in for the computer.
public enum Pin {
    /// sha256 of the server's certificate (DER), base64url: what the QR code's `fp` holds.
    public static func fingerprint(_ trust: SecTrust) -> String? {
        guard let chain = SecTrustCopyCertificateChain(trust) as? [SecCertificate], let leaf = chain.first else { return nil }
        let der = SecCertificateCopyData(leaf) as Data
        return Data(SHA256.hash(data: der)).base64EncodedString()
            .replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }

    /// The answer to a TLS challenge: this certificate if it's the pinned one; cancel otherwise.
    /// Without a pin, the system decides as usual (a server with a real certificate).
    public static func answer(_ challenge: URLAuthenticationChallenge, pin: String?) -> (URLSession.AuthChallengeDisposition, URLCredential?) {
        guard let pin, challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust, let trust = challenge.protectionSpace.serverTrust else {
            return (.performDefaultHandling, nil)
        }
        return fingerprint(trust) == pin ? (.useCredential, URLCredential(trust: trust)) : (.cancelAuthenticationChallenge, nil)
    }
}

/// A URLSession's delegate that holds to a pin: asked per session and per task (a stream's task
/// asks its own delegate first).
final class Pinned: NSObject, URLSessionTaskDelegate, Sendable {
    let pin: String?
    init(_ pin: String?) { self.pin = pin }

    func urlSession(_ session: URLSession, didReceive challenge: URLAuthenticationChallenge) async -> (URLSession.AuthChallengeDisposition, URLCredential?) {
        Pin.answer(challenge, pin: pin)
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didReceive challenge: URLAuthenticationChallenge) async -> (URLSession.AuthChallengeDisposition, URLCredential?) {
        Pin.answer(challenge, pin: pin)
    }
}
