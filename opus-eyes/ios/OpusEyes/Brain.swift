// The conductor: camera -> fast eyes on the phone -> one good picture to the server -> the answer on the screen.
import AVFoundation
import SwiftUI

@MainActor
final class Brain: ObservableObject {
    struct Shown {
        var sight: Sight
        var size: PictureSize?
        var area: Box
        var track: Int?          // the number of the thing this answer belongs to, nil = the whole view
        var shift = Shift()      // how far the view has moved since the scan, in frame pixels
        var quick = true
    }
    struct Shift { var x = 0.0, y = 0.0 }
    struct Live { var box: Box; var id: Int; var vx: Double, vy: Double; var seen: Date; var forecast: Forecast? }

    @Published var modes: [Mode] = [.auto]
    @Published private(set) var mode = Mode.auto
    @Published var shown: Shown?
    @Published var live: Live?
    @Published var frame = CGSize(width: 1080, height: 1920)
    @Published var busy = false
    @Published var frozen = false
    @Published var status = ""
    @Published var needsSettings = false
    @Published var blocked = false

    @AppStorage("server") var server = ""
    @AppStorage("language") var language = "English"
    @AppStorage("auto") var auto = true
    @AppStorage("voice") var voice = false
    @AppStorage("agreed") var agreed = false
    @AppStorage("mode") private var savedMode = "auto"

    let camera = Camera()
    var screen = CGSize(width: 390, height: 844)
    private let worker = Worker()
    private let speaker = AVSpeechSynthesizer()
    private var scan: Task<Void, Never>?
    private var scanID = 0

    private var api: API { API(server: server, token: Secret.token) }

    func begin() async {
        guard await Camera.allowed() else { blocked = true; return }
        // Frames stay on the camera queue. Only small results come over to the screen.
        camera.onFrame = { [weak self, worker] px, t in
            guard let look = worker.look(px, t) else { return }
            Task { @MainActor [weak self] in self?.saw(look) }
        }
        camera.start()
        await reload()
    }

    func reload() async {
        guard !server.isEmpty else { needsSettings = true; return }
        do {
            modes = try await api.modes()
            if let m = modes.first(where: { $0.id == savedMode }), m != mode { choose(m) }
            say("")
        } catch { say(error.localizedDescription); if (error as? ScanError)?.code == "token" { needsSettings = true } }
    }

    func choose(_ m: Mode) {
        scan?.cancel(); busy = false; shown = nil; live = nil
        mode = m; savedMode = m.id
        worker.reset(object: m.shot == "object")
    }

    private func saw(_ v: Worker.Look) {
        guard !frozen else { return }
        frame = CGSize(width: v.width, height: v.height)
        live = v.box.map { Live(box: $0, id: v.track ?? 0, vx: v.vx, vy: v.vy, seen: Date(), forecast: mode.live == true ? v.forecast : nil) }
        if var s = shown {
            if let k = s.track { if !v.alive.contains(k) && !busy { shown = nil } }
            else if let g = v.shift { s.shift = Shift(x: g.dx * v.width, y: g.dy * v.height); shown = s }
            else if !busy { shown = nil }
        }
        if v.worthAsking && auto && !busy && mode.live != true && mode.id != "ask" && !needsSettings { ask() }
    }

    /// at: a tap in frame pixels. question: what the person typed.
    func ask(at point: CGPoint? = nil, question: String = "") {
        guard mode.live != true else { return }
        guard !server.isEmpty else { needsSettings = true; return }
        scan?.cancel(); scanID += 1
        let id = scanID, m = mode, big = m.big == true, visible = visibleArea()
        guard let shot = worker.shoot(at: point, whole: m.shot == "full" || !question.isEmpty, visible: visible, longest: big ? 1568 : m.shot == "full" ? 1036 : 784, quality: big ? 0.8 : 0.72) else { return }
        busy = true
        var query = ["mode": question.isEmpty ? m.id : "ask", "lang": language.isEmpty ? "English" : language, "now": Date.now.formatted(date: .complete, time: .shortened)]
        if !question.isEmpty { query["q"] = question }
        let started = Date(), stream = api.scan(jpeg: shot.jpeg, query: query)
        scan = Task { [weak self] in
            do {
                for try await e in stream {
                    guard let self, self.scanID == id else { return }
                    switch e {
                    case .quick(let name): self.place(Sight(title: name, line: "Looking closer"), shot)
                    case .part(var s): if !s.title.isEmpty { s.items = []; self.place(s, shot) }
                    case .done(let s, let size, let usd):
                        self.place(s, shot, size: size)
                        self.worker.learned(shot.track, sure: s.sure)
                        self.say(String(format: "%.1f s", Date().timeIntervalSince(started)) + (usd > 0 ? String(format: "  %.1f¢", usd * 100) : ""))
                        if self.voice { self.speak(s) }
                    }
                }
            } catch {
                guard let self, self.scanID == id, !Task.isCancelled, (error as? URLError)?.code != .cancelled else { return }
                self.worker.forget(shot.track)
                self.say(error.localizedDescription)
                if (error as? ScanError)?.code == "token" { self.needsSettings = true }
            }
            if let self, self.scanID == id { self.busy = false }
        }
    }

    private func place(_ s: Sight, _ shot: Worker.Shot, size: PictureSize? = nil) {
        let shift = shown?.track == nil ? shown?.shift ?? Shift() : Shift()
        shown = Shown(sight: s, size: size, area: shot.area, track: shot.track, shift: shot.track == nil ? shift : Shift(), quick: size == nil)
    }

    func freeze() { frozen.toggle(); if frozen { camera.stop() } else { camera.start() } }
    private func say(_ s: String) { status = s }
    private func speak(_ s: Sight) {
        speaker.stopSpeaking(at: .immediate)
        speaker.speak(AVSpeechUtterance(string: [s.title, s.line].filter { !$0.isEmpty }.joined(separator: ". ")))
    }

    /// The part of the camera frame that is really on the screen
    private func visibleArea() -> Box {
        let W = Double(frame.width), H = Double(frame.height), sw = Double(screen.width), sh = Double(screen.height)
        let k = max(sw / W, sh / H), w = min(W, sw / k), h = min(H, sh / k)
        return Box(x: (W - w) / 2, y: (H - h) / 2, w: w, h: h)
    }
}

/// Lives on the camera queue. A lock protects the few values the screen asks for.
final class Worker: @unchecked Sendable {
    struct Look {
        var width: Double, height: Double
        var box: Box?, track: Int?, vx: Double, vy: Double, forecast: Forecast?
        var alive: Set<Int>, shift: (dx: Double, dy: Double)?, worthAsking: Bool
    }
    struct Shot { var jpeg: Data, area: Box, track: Int? }

    private let lock = NSLock(), finder = Finder()
    private var tracker = Tracker(), gate = Gate(), glue = Glue()
    private var object = true, last = 0.0, grey: Grey?, frame: CVPixelBuffer?, view: Gate.View?

    func reset(object: Bool) { lock.withLock { self.object = object; tracker = Tracker(); gate = Gate(); glue = Glue() } }
    func learned(_ id: Int?, sure: Int) { lock.withLock { if let k = tracker.tracks.first(where: { $0.id == id }) { k.sure = sure } } }
    func forget(_ id: Int?) { lock.withLock { if let k = tracker.tracks.first(where: { $0.id == id }) { k.asks = 0 } } }

    /// About 12 looks a second are enough, the rest of the frames are skipped
    func look(_ px: CVPixelBuffer, _ t: Double) -> Look? {
        guard t - last > 0.08, let g = Picture.grey(px) else { return nil }
        last = t
        let W = Double(CVPixelBufferGetWidth(px)), H = Double(CVPixelBufferGetHeight(px)), wantObject = lock.withLock { object }
        let boxes = wantObject ? finder.boxes(in: px) : []
        return lock.withLock {
            if object { tracker.update(boxes, t: t) }
            let k = object ? tracker.pick(width: W, height: H) : nil
            let v = Gate.View(t: t, sharp: g.sharpness, moved: g.moved(from: grey), hash: g.hash, track: k, width: W, height: H, object: object, busy: false)
            grey = g; frame = px; view = v
            return Look(width: W, height: H, box: k?.box, track: k?.id, vx: k?.vx ?? 0, vy: k?.vy ?? 0, forecast: k.flatMap { Forecast($0.trail) }, alive: Set(tracker.tracks.map(\.id)), shift: glue.update(g), worthAsking: gate.shouldAsk(v))
        }
    }

    func shoot(at point: CGPoint?, whole: Bool, visible: Box, longest: Double, quality: Double) -> Shot? {
        let plan: (CVPixelBuffer, Box, Int?)? = lock.withLock {
            guard let frame, var v = view else { return nil }
            var k = whole ? nil : v.track
            if let point, !whole { k = tracker.at(x: Double(point.x), y: Double(point.y)) ?? k; tracker.current = k }
            v.track = k; gate.sent(v)
            guard let k else {
                if let grey { glue.set(grey) }
                if whole { return (frame, visible, nil) }
                let s = min(visible.w, visible.h) * 0.92
                return (frame, Box(x: (v.width - s) / 2, y: (v.height - s) / 2, w: s, h: s), nil)
            }
            let m = 0.14, x = max(0, k.box.x - k.box.w * m), y = max(0, k.box.y - k.box.h * m)
            return (frame, Box(x: x, y: y, w: min(v.width - x, k.box.w * (1 + 2 * m)), h: min(v.height - y, k.box.h * (1 + 2 * m))), k.id)
        }
        guard let (px, area, id) = plan, let jpeg = Picture.jpeg(px, area: area, longest: longest, quality: quality) else { return nil }
        return Shot(jpeg: jpeg, area: area, track: id)
    }
}
