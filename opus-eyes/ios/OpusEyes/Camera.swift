// Camera in, frames out. The frames come on their own queue so the screen never waits.
import AVFoundation
import CoreImage
import UIKit

final class Camera: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate {
    let session = AVCaptureSession()
    var onFrame: ((CVPixelBuffer, Double) -> Void)?
    private let queue = DispatchQueue(label: "eyes.camera", qos: .userInitiated)
    private var device: AVCaptureDevice?
    private var ready = false

    static func allowed() async -> Bool {
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized: return true
        case .notDetermined: return await AVCaptureDevice.requestAccess(for: .video)
        default: return false
        }
    }

    func start() {
        queue.async { [self] in
            if !ready { configure() }
            if ready && !session.isRunning { session.startRunning() }
        }
    }

    func stop() { queue.async { [self] in if session.isRunning { session.stopRunning() } } }

    private func configure() {
        // The wide lens focuses close and is on every iPhone
        guard let cam = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back), let input = try? AVCaptureDeviceInput(device: cam) else { return }
        device = cam
        session.beginConfiguration()
        session.sessionPreset = .hd1920x1080
        if session.canAddInput(input) { session.addInput(input) }
        let out = AVCaptureVideoDataOutput()
        out.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarFullRange]
        out.alwaysDiscardsLateVideoFrames = true // an old frame is worth nothing
        out.setSampleBufferDelegate(self, queue: queue)
        if session.canAddOutput(out) { session.addOutput(out) }
        if let c = out.connection(with: .video), c.isVideoRotationAngleSupported(90) { c.videoRotationAngle = 90 } // upright frames
        session.commitConfiguration()
        if (try? cam.lockForConfiguration()) != nil {
            if cam.isFocusModeSupported(.continuousAutoFocus) { cam.focusMode = .continuousAutoFocus }
            if cam.isExposureModeSupported(.continuousAutoExposure) { cam.exposureMode = .continuousAutoExposure }
            cam.unlockForConfiguration()
        }
        ready = true
    }

    func light(_ on: Bool) {
        queue.async { [self] in
            guard let device, device.hasTorch, (try? device.lockForConfiguration()) != nil else { return }
            device.torchMode = on ? .on : .off
            device.unlockForConfiguration()
        }
    }

    func captureOutput(_ output: AVCaptureOutput, didOutput sample: CMSampleBuffer, from connection: AVCaptureConnection) {
        guard let px = CMSampleBufferGetImageBuffer(sample) else { return }
        onFrame?(px, CMSampleBufferGetPresentationTimeStamp(sample).seconds)
    }
}

enum Picture {
    private static let context = CIContext(options: [.cacheIntermediates: false])

    /// Reads the brightness plane directly, which takes a fraction of a millisecond
    static func grey(_ px: CVPixelBuffer, width: Int = 72) -> Grey? {
        CVPixelBufferLockBaseAddress(px, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(px, .readOnly) }
        guard let base = CVPixelBufferGetBaseAddressOfPlane(px, 0) else { return nil }
        let w = CVPixelBufferGetWidthOfPlane(px, 0), h = CVPixelBufferGetHeightOfPlane(px, 0), row = CVPixelBufferGetBytesPerRowOfPlane(px, 0)
        let p = base.assumingMemoryBound(to: UInt8.self), gw = width, gh = max(24, width * h / max(w, 1)), step = max(1, w / gw / 4)
        var out = [Float](repeating: 0, count: gw * gh)
        for y in 0..<gh { for x in 0..<gw {
            let cx = (2 * x + 1) * w / (2 * gw), cy = (2 * y + 1) * h / (2 * gh)
            var s = 0
            for (dx, dy) in [(-step, -step), (step, -step), (-step, step), (step, step)] {
                s += Int(p[min(h - 1, max(0, cy + dy)) * row + min(w - 1, max(0, cx + dx))])
            }
            out[y * gw + x] = Float(s) / 4
        } }
        return Grey(w: gw, h: gh, px: out)
    }

    /// Cuts out one part of the frame, makes it small and packs it as JPEG
    static func jpeg(_ px: CVPixelBuffer, area: Box, longest: Double, quality: Double) -> Data? {
        let H = Double(CVPixelBufferGetHeight(px)), k = min(1, longest / max(area.w, area.h))
        let image = CIImage(cvPixelBuffer: px)
            .cropped(to: CGRect(x: area.x, y: H - area.y - area.h, width: area.w, height: area.h)) // Core Image counts from the bottom
            .transformed(by: CGAffineTransform(translationX: -area.x, y: -(H - area.y - area.h)))
            .transformed(by: CGAffineTransform(scaleX: k, y: k))
        let size = CGRect(x: 0, y: 0, width: (area.w * k).rounded(.down), height: (area.h * k).rounded(.down))
        guard let cg = context.createCGImage(image, from: size) else { return nil }
        return UIImage(cgImage: cg).jpegData(compressionQuality: quality)
    }
}
