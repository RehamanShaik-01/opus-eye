// Finds things in the frame on the phone itself: 80 everyday classes, no internet, no cost.
// Files come from "npm run setup". Without them the app still works, it just scans the middle of the view.
let detector = null;
export async function load() {
  try {
    const { FilesetResolver, ObjectDetector } = await import('./vendor/vision_bundle.mjs');
    const files = await FilesetResolver.forVisionTasks(new URL('./vendor/wasm', import.meta.url).href);
    const make = (delegate) => ObjectDetector.createFromOptions(files, { baseOptions: { modelAssetPath: new URL('./vendor/efficientdet_lite0.tflite', import.meta.url).href, delegate }, runningMode: 'VIDEO', scoreThreshold: 0.35, maxResults: 8 });
    detector = await make('GPU').catch(() => make('CPU'));
    return true;
  } catch (e) { console.warn('detector off', e); return false; }
}
export function detect(video, t) {
  if (!detector) return null;
  const r = detector.detectForVideo(video, t);
  // people are never followed or scanned
  return r.detections.map((d) => ({ x: d.boundingBox.originX, y: d.boundingBox.originY, w: d.boundingBox.width, h: d.boundingBox.height, name: d.categories[0].categoryName, score: d.categories[0].score })).filter((d) => d.name !== 'person' && d.name !== 'dining table');
}
