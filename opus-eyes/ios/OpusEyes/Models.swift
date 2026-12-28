// The same answer shape as on the server. Every field has a default, because the answer arrives in pieces.
import Foundation

struct Fact: Codable, Equatable { var k: String; var v: String }

enum Tone: String, Codable { case good, ok, bad, info }

struct Item: Codable, Equatable {
    var label: String
    var note: String
    var tone: Tone
    var x1: Double, y1: Double, x2: Double, y2: Double
}

struct Stroke: Codable, Equatable { var x1: Double, y1: Double, x2: Double, y2: Double; var tone: Tone }
struct Ring: Codable, Equatable { var x: Double, y: Double, r: Double; var tone: Tone }

struct Sight: Codable, Equatable {
    var title = "", sure = 0, line = ""
    var facts: [Fact] = [], items: [Item] = []
    var next = "", alert = ""
    var lines: [Stroke] = [], rings: [Ring] = []

    init(title: String = "", line: String = "") { self.title = title; self.line = line }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        title = try c.decodeIfPresent(String.self, forKey: .title) ?? ""
        sure = try c.decodeIfPresent(Int.self, forKey: .sure) ?? 0
        line = try c.decodeIfPresent(String.self, forKey: .line) ?? ""
        facts = try c.decodeIfPresent([Fact].self, forKey: .facts) ?? []
        items = try c.decodeIfPresent([Item].self, forKey: .items) ?? []
        next = try c.decodeIfPresent(String.self, forKey: .next) ?? ""
        alert = try c.decodeIfPresent(String.self, forKey: .alert) ?? ""
        lines = try c.decodeIfPresent([Stroke].self, forKey: .lines) ?? []
        rings = try c.decodeIfPresent([Ring].self, forKey: .rings) ?? []
    }
}

struct PictureSize: Codable, Equatable { var w: Double, h: Double }

struct Mode: Codable, Identifiable, Equatable {
    var id: String, group: String, name: String, about: String, shot: String
    var engine: String?
    var big: Bool?, deep: Bool?, live: Bool?

    static let auto = Mode(id: "auto", group: "Everyday", name: "Auto", about: "Point at anything", shot: "object")
}
