// The fast half of the app. Runs on the phone many times a second and costs nothing.
// Only numbers in this file, no camera and no screen, so the same tests run on any computer.
import Foundation

struct Box: Equatable {
    var x = 0.0, y = 0.0, w = 0.0, h = 0.0
    var midX: Double { x + w / 2 }
    var midY: Double { y + h / 2 }
    var area: Double { w * h }

    func overlap(_ b: Box) -> Double {
        let iw = min(x + w, b.x + b.w) - max(x, b.x), ih = min(y + h, b.y + b.h) - max(y, b.y)
        guard iw > 0, ih > 0 else { return 0 }
        return iw * ih / (area + b.area - iw * ih)
    }
}

struct TrailPoint { var t: Double, x: Double, y: Double }

final class Track {
    let id: Int
    var box: Box
    var vx = 0.0, vy = 0.0
    var seen: Double
    var hits = 1
    var trail: [TrailPoint]
    var asks = 0, askedArea = 0.0, sure = 0

    init(id: Int, box: Box, t: Double) {
        self.id = id; self.box = box; seen = t
        trail = [TrailPoint(t: t, x: box.midX, y: box.midY)]
    }
}

/// Gives every thing on the screen its own number and keeps it while the thing moves,
/// so a car is scanned once and not on every frame. Time is in seconds.
final class Tracker {
    private(set) var tracks: [Track] = []
    var current: Track?
    private var next = 1
    private let keep: Double

    init(keep: Double = 0.8) { self.keep = keep }

    func update(_ boxes: [Box], t: Double) {
        var pairs: [(score: Double, track: Int, box: Int)] = []
        for (i, k) in tracks.enumerated() {
            let dt = t - k.seen
            let p = Box(x: k.box.x + k.vx * dt, y: k.box.y + k.vy * dt, w: k.box.w, h: k.box.h)
            for (j, b) in boxes.enumerated() {
                let o = p.overlap(b), far = hypot(p.midX - b.midX, p.midY - b.midY) / max(p.w, p.h, b.w, b.h), size = b.area / max(p.area, 1)
                let score = o > 0.1 ? 1 + o : (far < 0.5 && size > 0.4 && size < 2.5 ? 1 - far : 0)
                if score > 0 { pairs.append((score, i, j)) }
            }
        }
        pairs.sort { $0.score > $1.score }
        var usedTracks = Set<Int>(), usedBoxes = Set<Int>()
        for p in pairs where !usedTracks.contains(p.track) && !usedBoxes.contains(p.box) {
            usedTracks.insert(p.track); usedBoxes.insert(p.box)
            let k = tracks[p.track], b = boxes[p.box], dt = max(0.001, t - k.seen), s = 0.6
            k.vx += ((b.midX - k.box.midX) / dt - k.vx) * 0.35
            k.vy += ((b.midY - k.box.midY) / dt - k.vy) * 0.35
            k.box.x += (b.x - k.box.x) * s; k.box.y += (b.y - k.box.y) * s
            k.box.w += (b.w - k.box.w) * s; k.box.h += (b.h - k.box.h) * s
            k.seen = t; k.hits += 1
            k.trail.append(TrailPoint(t: t, x: b.midX, y: b.midY))
            while k.trail.count > 40 || t - k.trail[0].t > 0.9 { k.trail.removeFirst() }
        }
        for (j, b) in boxes.enumerated() where !usedBoxes.contains(j) { tracks.append(Track(id: next, box: b, t: t)); next += 1 }
        tracks.removeAll { t - $0.seen >= keep }
    }

    /// The thing you most likely mean: big and close to the middle. Sticks to the last choice.
    func pick(width: Double, height: Double) -> Track? {
        func rate(_ k: Track) -> Double {
            let off = hypot(k.box.midX / width - 0.5, k.box.midY / height - 0.5)
            return (k.box.area / (width * height)).squareRoot() * max(0, 1 - 1.4 * off) * (k === current ? 1.35 : 1)
        }
        let best = tracks.filter { $0.hits >= 3 }.max { rate($0) < rate($1) }
        current = best.flatMap { rate($0) > 0.06 ? $0 : nil }
        return current
    }

    func at(x: Double, y: Double) -> Track? {
        tracks.filter { x >= $0.box.x && x <= $0.box.x + $0.box.w && y >= $0.box.y && y <= $0.box.y + $0.box.h }.min { $0.box.area < $1.box.area }
    }
}

/// A tiny grey copy of the frame
struct Grey {
    let w: Int, h: Int
    let px: [Float]

    /// How crisp the picture is. A blurred frame gives a low number.
    var sharpness: Double {
        var s = 0.0, q = 0.0, n = 0.0
        for y in 1..<(h - 1) { for x in 1..<(w - 1) {
            let i = y * w + x, v = Double(4 * px[i] - px[i - 1] - px[i + 1] - px[i - w] - px[i + w])
            s += v; q += v * v; n += 1
        } }
        return q / n - (s / n) * (s / n)
    }

    /// 64 bits that say what the view looks like. Similar views have similar bits.
    var hash: UInt64 {
        func cell(_ cx: Int, _ cy: Int) -> Float {
            var s: Float = 0, n: Float = 0
            for y in (cy * h / 8)..<((cy + 1) * h / 8) { for x in (cx * w / 9)..<((cx + 1) * w / 9) { s += px[y * w + x]; n += 1 } }
            return s / max(n, 1)
        }
        var out: UInt64 = 0
        for y in 0..<8 { for x in 0..<8 where cell(x, y) > cell(x + 1, y) + 1 { out |= 1 << UInt64(y * 8 + x) } }
        return out
    }

    func moved(from old: Grey?) -> Double {
        guard let old, old.px.count == px.count else { return 99 }
        var s: Float = 0
        for i in px.indices { s += abs(px[i] - old.px[i]) }
        return Double(s) / Double(px.count)
    }
}

func differ(_ a: UInt64, _ b: UInt64?) -> Int { b.map { (a ^ $0).nonzeroBitCount } ?? 64 }

/// Finds how far the picture has moved since the scan, so the labels stay on the menu and not on the glass.
final class Glue {
    private var ref: Grey?
    private var dx = 0.0, dy = 0.0, bad = 0

    func set(_ g: Grey) { ref = g; dx = 0; dy = 0; bad = 0 }

    /// The shift as a part of the frame size, or nil when the old view is gone
    func update(_ g: Grey) -> (dx: Double, dy: Double)? {
        guard let ref, ref.px.count == g.px.count else { return nil }
        let w = g.w, h = g.h, reach = 5, cx = Int(dx.rounded()), cy = Int(dy.rounded())
        let light = (g.px.reduce(0, +) - ref.px.reduce(0, +)) / Float(g.px.count) // new exposure is not movement
        var known: [Int: Float] = [:]
        func cost(_ mx: Int, _ my: Int) -> Float {
            let key = (my + 1000) * 10_000 + mx + 1000
            if let v = known[key] { return v }
            var s: Float = 0, n = 0
            let x0 = max(0, mx), x1 = min(w, w + mx), y0 = max(0, my), y1 = min(h, h + my)
            if x1 > x0 && y1 > y0 {
                g.px.withUnsafeBufferPointer { a in ref.px.withUnsafeBufferPointer { b in
                    for y in stride(from: y0, to: y1, by: 2) { for x in stride(from: x0, to: x1, by: 2) {
                        s += abs(a[y * w + x] - b[(y - my) * w + x - mx] - light); n += 1
                    } }
                } }
            }
            let v = n > w * h / 16 ? s / Float(n) : 1e9
            known[key] = v
            return v
        }
        var best = Float(1e9), bx = cx, by = cy
        for y in (cy - reach)...(cy + reach) { for x in (cx - reach)...(cx + reach) {
            let c = cost(x, y) + 0.02 * Float(hypot(Double(x - cx), Double(y - cy)))
            if c < best { best = c; bx = x; by = y }
        } }
        func fine(_ a: Float, _ b: Float, _ c: Float) -> Double {
            let d = a - 2 * b + c
            return d > 1e-6 && a < 1e8 && c < 1e8 ? Double(max(-0.5, min(0.5, 0.5 * (a - c) / d))) : 0
        }
        let c0 = cost(bx, by)
        dx = Double(bx) + fine(cost(bx - 1, by), c0, cost(bx + 1, by))
        dy = Double(by) + fine(cost(bx, by - 1), c0, cost(bx, by + 1))
        bad = c0 > 26 ? bad + 1 : 0
        if bad > 4 || abs(dx) > Double(w) * 0.6 || abs(dy) > Double(h) * 0.6 { self.ref = nil; return nil }
        return (dx / Double(w), dy / Double(h))
    }
}

/// Decides when a picture is worth sending. A good gate feels fast and keeps the bill small.
struct Gate {
    struct View {
        var t: Double, sharp: Double, moved: Double, hash: UInt64
        var track: Track?
        var width: Double, height: Double
        var object: Bool, busy: Bool
    }
    private var peak = 0.0, still: Double?, last = -1e9, asked: UInt64?

    mutating func shouldAsk(_ v: View) -> Bool {
        peak = max(v.sharp, peak * 0.985)
        if v.moved < 7 { still = still ?? v.t } else { still = nil }
        if v.busy || v.t - last < 0.9 || v.sharp < max(12, peak * 0.5) { return false }
        if v.object, let k = v.track {
            let b = k.box, area = b.area / (v.width * v.height), speed = hypot(k.vx, k.vy) / max(b.w, b.h, 1)
            let cut = [b.x < 2, b.y < 2, b.x + b.w > v.width - 2, b.y + b.h > v.height - 2].filter { $0 }.count
            if area < 0.03 || speed > 1.1 || (cut > 1 && area < 0.5) { return false }
            if k.asks == 0 { return true }
            return k.sure < 75 && area > k.askedArea * 1.8 && k.asks < 3
        }
        guard let still, v.t - still >= 0.45 else { return false }
        return differ(v.hash, asked) > 14
    }

    mutating func sent(_ v: View) {
        last = v.t; asked = v.hash
        if let k = v.track { k.asks += 1; k.askedArea = k.box.area / (v.width * v.height) }
    }
}

/// Where will it be? Fits a line or a curve through the last 0.9 seconds and follows it into the future.
struct Forecast {
    var path: [(x: Double, y: Double)]
    var speed: Double
    var sure: Int

    init?(_ trail: [TrailPoint], ahead: Double = 1) {
        guard trail.count >= 5, let end = trail.last, end.t - trail[0].t >= 0.2 else { return nil }
        let ts = trail.map { $0.t - end.t }, xs = trail.map(\.x), ys = trail.map(\.y)

        func fit(_ v: [Double], _ n: Int) -> (at: (Double) -> Double, err: Double)? {
            var a = Array(repeating: Array(repeating: 0.0, count: n + 1), count: n)
            for (t, y) in zip(ts, v) { for i in 0..<n { for j in 0..<n { a[i][j] += pow(t, Double(i + j)) }; a[i][n] += y * pow(t, Double(i)) } }
            for c in 0..<n {
                let b = (c..<n).max { abs(a[$0][c]) < abs(a[$1][c]) } ?? c
                a.swapAt(b, c)
                if abs(a[c][c]) < 1e-12 { return nil }
                for r in 0..<n where r != c { let f = a[r][c] / a[c][c]; for k in c...n { a[r][k] -= f * a[c][k] } }
            }
            let k = (0..<n).map { a[$0][n] / a[$0][$0] }
            let at: (Double) -> Double = { t in k.enumerated().reduce(0) { $0 + $1.element * pow(t, Double($1.offset)) } }
            let e = zip(ts, v).reduce(0.0) { $0 + pow($1.1 - at($1.0), 2) }
            return (at, (e / Double(max(1, v.count - n))).squareRoot())
        }
        func choose(_ v: [Double]) -> (at: (Double) -> Double, err: Double)? {
            guard let line = fit(v, 2) else { return nil }
            if v.count >= 8, line.err > 2, let curve = fit(v, 3), curve.err < line.err * 0.5 { return curve }
            return line
        }
        guard let fx = choose(xs), let fy = choose(ys) else { return nil }
        path = (0...12).map { let t = ahead * Double($0) / 12; return (fx.at(t), fy.at(t)) }
        speed = hypot(fx.at(0.05) - fx.at(0), fy.at(0.05) - fy.at(0)) / 0.05
        sure = Int((100 * max(0, min(1, 1 - 3 * hypot(fx.err, fy.err) / (speed * 0.4 + 1)))).rounded())
    }
}
