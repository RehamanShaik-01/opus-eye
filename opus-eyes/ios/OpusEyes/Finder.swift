// Finds the things worth looking at. Uses what is already inside every iPhone, so there is no model to download.
import CoreVideo
import Vision

final class Finder {
    private let objects = VNGenerateObjectnessBasedSaliencyImageRequest()

    /// Up to three boxes in frame pixels, counted from the top left corner
    func boxes(in px: CVPixelBuffer) -> [Box] {
        let W = Double(CVPixelBufferGetWidth(px)), H = Double(CVPixelBufferGetHeight(px))
        do { try VNImageRequestHandler(cvPixelBuffer: px, orientation: .up).perform([objects]) } catch { return [] }
        return (objects.results?.first?.salientObjects ?? []).filter { $0.confidence > 0.3 }.map {
            let b = $0.boundingBox // Vision counts from the bottom left corner, from 0 to 1
            return Box(x: Double(b.minX) * W, y: (1 - Double(b.maxY)) * H, w: Double(b.width) * W, h: Double(b.height) * H)
        }
    }
}
