// Everything you see: the camera, the signs on top of it, the card and the buttons.
import AVFoundation
import SwiftUI

extension Tone {
    var color: Color {
        switch self {
        case .good: return Color(red: 0.31, green: 0.88, blue: 0.55)
        case .ok: return Color(red: 1, green: 0.81, blue: 0.35)
        case .bad: return Color(red: 1, green: 0.48, blue: 0.44)
        case .info: return .white
        }
    }
}
let accent = Color(red: 1, green: 0.61, blue: 0.33)

struct CameraView: UIViewRepresentable {
    let session: AVCaptureSession
    final class Preview: UIView {
        override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
        var layerView: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }
    }
    func makeUIView(context: Context) -> Preview {
        let v = Preview(); v.backgroundColor = .black
        v.layerView.session = session; v.layerView.videoGravity = .resizeAspectFill
        return v
    }
    func updateUIView(_ view: Preview, context: Context) {}
}

/// Turns frame pixels into screen points. The camera fills the screen and is cut at the sides.
struct Fit {
    var k: Double, ox: Double, oy: Double
    init(frame: CGSize, screen: CGSize) {
        let w = Double(screen.width), h = Double(screen.height), W = Double(frame.width), H = Double(frame.height)
        k = max(w / W, h / H)
        ox = (w - W * k) / 2; oy = (h - H * k) / 2
    }
    func rect(_ b: Box) -> CGRect { CGRect(x: b.x * k + ox, y: b.y * k + oy, width: b.w * k, height: b.h * k) }
    func point(_ x: Double, _ y: Double) -> CGPoint { CGPoint(x: x * k + ox, y: y * k + oy) }
    func back(_ p: CGPoint) -> CGPoint { CGPoint(x: (Double(p.x) - ox) / k, y: (Double(p.y) - oy) / k) }
}

struct Overlay: View {
    @ObservedObject var brain: Brain

    // The phone looks 12 times a second, the screen draws 60 times: between two looks the box follows its speed
    var body: some View { TimelineView(.animation) { clock in canvas(clock.date) } }

    private func canvas(_ now: Date) -> some View {
        Canvas { g, size in
            let fit = Fit(frame: brain.frame, screen: size)
            var taken: [CGRect] = []
            if let l = brain.live, !brain.frozen {
                let dt = max(0, min(0.15, now.timeIntervalSince(l.seen)))
                let r = fit.rect(Box(x: l.box.x + l.vx * dt, y: l.box.y + l.vy * dt, w: l.box.w, h: l.box.h))
                corners(&g, r, brain.busy ? accent : .white)
                if brain.mode.live == true {
                    if let f = l.forecast, f.speed > Double(brain.frame.width) * 0.04, let end = f.path.last {
                        for i in 1..<f.path.count {
                            var p = Path(); p.move(to: fit.point(f.path[i - 1].x, f.path[i - 1].y)); p.addLine(to: fit.point(f.path[i].x, f.path[i].y))
                            g.stroke(p, with: .color(Tone.good.color.opacity(1 - Double(i) / 17)), style: StrokeStyle(lineWidth: 4, lineCap: .round))
                        }
                        sign(&g, "In 1 second, \(f.sure)% steady", at: fit.point(end.x, end.y), .good, size, &taken)
                    } else { sign(&g, "Standing still", at: CGPoint(x: r.minX, y: r.minY - 38), .info, size, &taken) }
                } else if let s = brain.shown, s.track == l.id, !s.sight.title.isEmpty { sign(&g, s.sight.title, at: CGPoint(x: r.minX, y: r.minY - 38), .info, size, &taken) }
            }
            guard let s = brain.shown, let pic = s.size, pic.w > 0 else { return }
            let k = s.area.w / pic.w
            func at(_ x: Double, _ y: Double) -> CGPoint { fit.point(s.area.x + x * k + s.shift.x, s.area.y + y * k + s.shift.y) }
            for i in s.sight.items {
                let a = at(i.x1, i.y1), b = at(i.x2, i.y2), r = CGRect(x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y)
                guard r.intersects(CGRect(origin: .zero, size: size)) else { continue }
                g.stroke(Path(roundedRect: r, cornerRadius: 6), with: .color(i.tone.color.opacity(0.9)), lineWidth: 1.5)
                // printed lines (menus, signs) get the sign on top of the text, things get it above
                sign(&g, i.label, at: CGPoint(x: r.minX, y: r.width > r.height * 3 ? r.midY - 14 : r.minY - 34), i.tone, size, &taken)
            }
            for l in s.sight.lines {
                var p = Path(); p.move(to: at(l.x1, l.y1)); p.addLine(to: at(l.x2, l.y2))
                g.stroke(p, with: .color(l.tone.color), style: StrokeStyle(lineWidth: 3, lineCap: .round))
            }
            for r in s.sight.rings {
                let c = at(r.x, r.y), q = CGFloat(r.r * k * fit.k)
                g.stroke(Path(ellipseIn: CGRect(x: c.x - q, y: c.y - q, width: 2 * q, height: 2 * q)), with: .color(r.tone.color), lineWidth: 2)
            }
        }
    }

    private func corners(_ g: inout GraphicsContext, _ r: CGRect, _ color: Color) {
        let l: CGFloat = min(26, r.width / 3, r.height / 3)
        var p = Path()
        let spots: [(CGFloat, CGFloat, CGFloat, CGFloat)] = [(r.minX, r.minY, 1, 1), (r.maxX, r.minY, -1, 1), (r.maxX, r.maxY, -1, -1), (r.minX, r.maxY, 1, -1)]
        for (x, y, sx, sy) in spots {
            p.move(to: CGPoint(x: x, y: y + sy * l)); p.addLine(to: CGPoint(x: x, y: y)); p.addLine(to: CGPoint(x: x + sx * l, y: y))
        }
        g.stroke(p, with: .color(.black.opacity(0.35)), style: StrokeStyle(lineWidth: 5, lineCap: .round, lineJoin: .round))
        g.stroke(p, with: .color(color), style: StrokeStyle(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
    }

    /// A small sign with a dark back. Moves down when another sign is already there.
    private func sign(_ g: inout GraphicsContext, _ text: String, at p: CGPoint, _ tone: Tone, _ size: CGSize, _ taken: inout [CGRect]) {
        let t = g.resolve(Text(text).font(.system(size: 14, weight: .semibold)).foregroundColor(.white)), m = t.measure(in: CGSize(width: min(300, size.width * 0.62), height: 40))
        var r = CGRect(x: max(8, min(size.width - m.width - 28, p.x)), y: max(110, min(size.height - 60, p.y)), width: m.width + 20, height: m.height + 12)
        for _ in 0..<14 { guard let hit = taken.first(where: { $0.insetBy(dx: -3, dy: -3).intersects(r) }) else { break }; r.origin.y = hit.maxY + 5 }
        taken.append(r)
        g.fill(Path(roundedRect: r, cornerRadius: 9), with: .color(.black.opacity(0.76)))
        if tone != .info { g.fill(Path(roundedRect: CGRect(x: r.minX, y: r.minY, width: 3.5, height: r.height), cornerRadius: 2), with: .color(tone.color)) }
        g.draw(t, in: r.insetBy(dx: 10, dy: 6))
    }
}

struct Card: View {
    let s: Sight
    let quick: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline) {
                Text(s.title).font(.title3.weight(.semibold)).fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 10)
                if !quick && s.sure > 0 { Text("\(s.sure)%").font(.headline.monospacedDigit()).foregroundStyle((s.sure >= 85 ? Tone.good : s.sure >= 60 ? .ok : .bad).color) }
            }
            if !s.line.isEmpty { Text(s.line).foregroundStyle(.secondary) }
            if !s.facts.isEmpty {
                LazyVGrid(columns: [GridItem(.flexible(), alignment: .leading), GridItem(.flexible(), alignment: .leading)], alignment: .leading, spacing: 10) {
                    ForEach(Array(s.facts.enumerated()), id: \.offset) { _, f in
                        VStack(alignment: .leading, spacing: 1) { Text(f.k).font(.caption).foregroundStyle(.secondary); Text(f.v).font(.callout.weight(.semibold)) }
                    }
                }
            }
            if !s.next.isEmpty { Text(s.next).font(.callout) }
            if !s.alert.isEmpty { Text(s.alert).font(.callout).foregroundStyle(Tone.ok.color) }
        }
        .padding(18).frame(maxWidth: .infinity, alignment: .leading)
        .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
    }
}

struct Screen: View {
    @StateObject private var brain = Brain()
    @State private var showModes = false
    @State private var showAsk = false
    @State private var question = ""
    @State private var light = false
    @Environment(\.scenePhase) private var phase

    var body: some View {
        ZStack {
            GeometryReader { geo in
                ZStack {
                    CameraView(session: brain.camera.session)
                    Overlay(brain: brain)
                        .contentShape(Rectangle())
                        .onTapGesture { p in brain.ask(at: Fit(frame: brain.frame, screen: geo.size).back(p)) }
                }
                .onAppear { brain.screen = geo.size }
                .onChange(of: geo.size) { _, new in brain.screen = new }
            }
            .ignoresSafeArea()
            VStack(spacing: 14) { top; Spacer(); if let s = brain.shown { Card(s: s.sight, quick: s.quick) }; bottom }.padding(.horizontal, 14)
            if brain.blocked { closed }
            if !brain.agreed { welcome }
        }
        .preferredColorScheme(.dark)
        .task { if brain.agreed { await brain.begin() } }
        .onChange(of: phase) { _, p in if p == .active && !brain.frozen && brain.agreed { brain.camera.start() } else if p == .background { brain.camera.stop() } }
        .onAppear { UIApplication.shared.isIdleTimerDisabled = true }
        .sheet(isPresented: $showModes, onDismiss: { if brain.mode.id == "ask" { showAsk = true } }) { ModeList(brain: brain) { showModes = false } }
        .sheet(isPresented: $brain.needsSettings, onDismiss: { Task { await brain.reload() } }) { SettingsView(brain: brain) }
        .alert("Ask about what you see", isPresented: $showAsk) {
            TextField("Is this one vegan?", text: $question)
            Button("Ask") { let q = question; question = ""; if !q.isEmpty { brain.ask(question: q) } }
            Button("Cancel", role: .cancel) {}
        }
    }

    private var top: some View {
        HStack(alignment: .top) {
            Button { showModes = true } label: {
                VStack(alignment: .leading, spacing: 1) { Text(brain.mode.name).font(.headline); Text(brain.mode.about).font(.caption).foregroundStyle(.secondary).lineLimit(1) }
                    .padding(.horizontal, 16).padding(.vertical, 9).background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 17, style: .continuous))
            }
            Spacer()
            if !brain.status.isEmpty { Text(brain.status).font(.footnote.monospacedDigit()).padding(.horizontal, 12).padding(.vertical, 7).background(.ultraThinMaterial, in: Capsule()) }
            roundButton(light ? "flashlight.on.fill" : "flashlight.off.fill") { light.toggle(); brain.camera.light(light) }.accessibilityLabel("Light")
            roundButton("slider.horizontal.3") { brain.needsSettings = true }.accessibilityLabel("Settings")
        }
        .buttonStyle(.plain).padding(.top, 6)
    }

    private var bottom: some View {
        HStack(spacing: 44) {
            small("bubble.left", "Ask", false) { showAsk = true }
            Button { if brain.mode.id == "ask" { showAsk = true } else { brain.ask() } } label: {
                ZStack { Circle().stroke(.white, lineWidth: 4).frame(width: 78, height: 78); Circle().fill(brain.busy ? accent : .white).frame(width: 60, height: 60).scaleEffect(brain.busy ? 0.84 : 1).animation(.easeInOut(duration: 0.3), value: brain.busy) }
            }.accessibilityLabel("Scan now")
            small("pause", "Freeze", brain.frozen) { brain.freeze() }
        }
        .buttonStyle(.plain).padding(.bottom, 10)
    }

    // Apple wants a clear yes before a picture goes to an AI service
    private var welcome: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Point at anything").font(.system(size: 44, weight: .semibold))
            Text("When the view is sharp, one still picture goes to your server and from there to Claude, an AI service by Anthropic, which names what it sees. Nothing is recorded.").foregroundStyle(.secondary)
            Button("I agree, turn on the camera") { brain.agreed = true; Task { await brain.begin() } }.buttonStyle(.borderedProminent)
        }
        .padding(30).frame(maxWidth: .infinity, maxHeight: .infinity).background(.black)
    }

    private var closed: some View {
        VStack(spacing: 14) {
            Text("The camera is off for this app").font(.title2.weight(.semibold))
            Button("Open settings") { if let u = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(u) } }.buttonStyle(.borderedProminent)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity).background(.black)
    }

    private func roundButton(_ icon: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) { Image(systemName: icon).frame(width: 46, height: 46).background(.ultraThinMaterial, in: Circle()) }
    }
    private func small(_ icon: String, _ name: String, _ on: Bool, _ action: @escaping () -> Void) -> some View {
        Button(action: action) { VStack(spacing: 4) { Image(systemName: icon).font(.title3); Text(name).font(.caption) }.frame(width: 60).foregroundStyle(on ? accent : .white).shadow(radius: 4) }
    }
}

struct ModeList: View {
    @ObservedObject var brain: Brain
    let picked: () -> Void

    private var groups: [String] { brain.modes.reduce(into: []) { if !$0.contains($1.group) { $0.append($1.group) } } }

    var body: some View {
        NavigationStack {
            List {
                ForEach(groups, id: \.self) { g in
                    Section(g) {
                        ForEach(brain.modes.filter { $0.group == g }) { m in
                            Button { brain.choose(m); picked() } label: {
                                HStack {
                                    VStack(alignment: .leading) { Text(m.name).font(.headline); Text(m.about).font(.subheadline).foregroundStyle(.secondary) }
                                    Spacer()
                                    if m.id == brain.mode.id { Image(systemName: "checkmark").foregroundStyle(accent) }
                                }
                            }.buttonStyle(.plain)
                        }
                    }
                }
            }
            .navigationTitle("What should I look for?").navigationBarTitleDisplayMode(.inline)
        }
        .preferredColorScheme(.dark)
    }
}

struct SettingsView: View {
    @ObservedObject var brain: Brain
    @State private var token = Secret.token
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("http://my-mac.local:8787", text: $brain.server).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                    SecureField("App password", text: $token)
                } header: { Text("Server") } footer: { Text("The address the server prints when it starts. The password is APP_TOKEN from its .env file.") }
                Section("Answers") {
                    TextField("Language", text: $brain.language)
                    Toggle("Scan by itself when the view is sharp", isOn: $brain.auto)
                    Toggle("Say the answer out loud", isOn: $brain.voice)
                }
            }
            .navigationTitle("Settings").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { Secret.token = token.trimmingCharacters(in: .whitespacesAndNewlines); dismiss() } } }
        }
        .preferredColorScheme(.dark)
    }
}
