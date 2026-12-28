// Talks to your own server. The answer arrives in pieces, every piece is shown right away.
import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

enum ScanEvent {
    case quick(String)
    case part(Sight)
    case done(Sight, PictureSize, usd: Double)
}

struct ScanError: LocalizedError {
    var code: String, message: String
    var errorDescription: String? { message }
}

/// Cuts the server stream into events. Lines come in one by one.
struct EventParser {
    private var name = ""
    private struct Quick: Decodable { var title: String }
    private struct Done: Decodable { var sight: Sight; var size: PictureSize; var usd: Double? }
    struct Fail: Decodable { var code: String?; var error: String?; var message: String? }

    mutating func line(_ s: String) throws -> ScanEvent? {
        if s.hasPrefix("event: ") { name = String(s.dropFirst(7)); return nil }
        guard s.hasPrefix("data: ") else { return nil }
        let data = Data(s.dropFirst(6).utf8), json = JSONDecoder()
        switch name {
        case "quick": return .quick(try json.decode(Quick.self, from: data).title)
        case "part": return .part(try json.decode(Sight.self, from: data))
        case "done": let d = try json.decode(Done.self, from: data); return .done(d.sight, d.size, usd: d.usd ?? 0)
        case "fail": let f = try json.decode(Fail.self, from: data); throw ScanError(code: f.code ?? "error", message: f.message ?? "Something broke")
        default: return nil
        }
    }
}

struct API {
    var server: String
    var token: String

    func url(_ path: String, _ query: [String: String] = [:]) throws -> URL {
        var s = server.trimmingCharacters(in: .whitespacesAndNewlines)
        while s.hasSuffix("/") { s.removeLast() }
        if !s.contains("://") { s = "http://" + s }
        guard var c = URLComponents(string: s + path), c.host?.isEmpty == false else { throw ScanError(code: "server", message: "Type the server address in the settings") }
        if !query.isEmpty { c.queryItems = query.sorted { $0.key < $1.key }.map { URLQueryItem(name: $0.key, value: $0.value) } }
        guard let u = c.url else { throw ScanError(code: "server", message: "The server address looks wrong") }
        return u
    }

    func request(_ url: URL, jpeg: Data? = nil) -> URLRequest {
        var r = URLRequest(url: url, timeoutInterval: 30)
        if let jpeg { r.httpMethod = "POST"; r.httpBody = jpeg; r.setValue("image/jpeg", forHTTPHeaderField: "content-type") }
        if !token.isEmpty { r.setValue(token, forHTTPHeaderField: "x-eyes-token") }
        return r
    }

    func check(_ response: URLResponse, _ body: Data) throws {
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard code != 200 else { return }
        let f = try? JSONDecoder().decode(EventParser.Fail.self, from: body)
        throw ScanError(code: f?.error ?? "\(code)", message: f?.message ?? "The server said \(code)")
    }

    func modes() async throws -> [Mode] {
        struct Reply: Decodable { var modes: [Mode] }
        let (data, response) = try await URLSession.shared.data(for: request(url("/api/modes")))
        try check(response, data)
        return try JSONDecoder().decode(Reply.self, from: data).modes
    }

    #if !os(Linux)
    /// One picture out, many small events back
    func scan(jpeg: Data, query: [String: String]) -> AsyncThrowingStream<ScanEvent, Error> {
        AsyncThrowingStream { out in
            let job = Task {
                do {
                    let (bytes, response) = try await URLSession.shared.bytes(for: request(url("/api/scan", query), jpeg: jpeg))
                    if (response as? HTTPURLResponse)?.statusCode != 200 {
                        var body = Data()
                        for try await b in bytes { body.append(b) }
                        try check(response, body)
                    }
                    var parser = EventParser(), finished = false
                    for try await l in bytes.lines {
                        guard let e = try parser.line(l) else { continue }
                        if case .done = e { finished = true }
                        out.yield(e)
                    }
                    if !finished { throw ScanError(code: "cut", message: "The connection was cut. Scan again") }
                    out.finish()
                } catch { out.finish(throwing: error) }
            }
            out.onTermination = { _ in job.cancel() }
        }
    }
    #endif
}
