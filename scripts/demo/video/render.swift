// Renders a FitLog demo video from a storyboard: title cards, app recordings inside a phone frame,
// captions and music. Runs on macOS frameworks only, so nothing is uploaded or downloaded.
//
//   swiftc -O render.swift -o /tmp/render && /tmp/render storyboard.json out.mp4
//
// Storyboard paths are read relative to the storyboard file.
import AVFoundation
import AppKit
import CoreText
import VideoToolbox

struct Phone: Decodable {
  let clip: String?
  let image: String?
  let from: Double?
  let speed: Double?
  let label: String?
}

struct Scene: Decodable {
  let type: String  // title | app | trio | list | end
  let duration: Double
  let kicker: String?
  let title: String?
  let sub: String?
  let items: [String]?
  let phone: Phone?
  let phones: [Phone]?
}

struct Storyboard: Decodable {
  let width: Int
  let height: Int
  let fps: Int
  let fonts: [String]
  let music: String?
  let scenes: [Scene]
}

func fail(_ message: String) -> Never {
  FileHandle.standardError.write((message + "\n").data(using: .utf8)!)
  exit(1)
}

let arguments = CommandLine.arguments
guard arguments.count == 3 else { fail("usage: render storyboard.json out.mp4") }
let boardURL = URL(fileURLWithPath: arguments[1])
let outputURL = URL(fileURLWithPath: arguments[2])
let base = boardURL.deletingLastPathComponent()
func resolve(_ path: String) -> URL { URL(fileURLWithPath: path, relativeTo: base) }

let board: Storyboard
do {
  board = try JSONDecoder().decode(Storyboard.self, from: Data(contentsOf: boardURL))
} catch { fail("storyboard: \(error)") }

// MARK: - Look

func rgb(_ hex: Int, _ alpha: CGFloat = 1) -> NSColor {
  NSColor(
    srgbRed: CGFloat((hex >> 16) & 255) / 255, green: CGFloat((hex >> 8) & 255) / 255,
    blue: CGFloat(hex & 255) / 255, alpha: alpha)
}
let background = rgb(0x0E0F0A)
let lime = rgb(0xCAFD00)
let ink = rgb(0xF4F5EA)
let muted = rgb(0xA9AD97)
let bezel = rgb(0x1C1E17)

var descriptors: [CTFontDescriptor] = []
for path in board.fonts {
  let url = resolve(path) as CFURL
  guard let found = CTFontManagerCreateFontDescriptorsFromURL(url) as? [CTFontDescriptor],
    let first = found.first
  else { fail("font not readable: \(path)") }
  descriptors.append(first)
}
guard descriptors.count == 2 else { fail("fonts: give [regular, bold]") }
func regular(_ size: CGFloat) -> NSFont { CTFontCreateWithFontDescriptor(descriptors[0], size, nil) }
func bold(_ size: CGFloat) -> NSFont { CTFontCreateWithFontDescriptor(descriptors[1], size, nil) }

let width = CGFloat(board.width)
let height = CGFloat(board.height)
let tall = height > width
let unit = min(width, height) / 1080

// MARK: - Sources

/// The frames of one recording, read forward. Screen recordings have a variable frame rate, so the
/// frame shown at time t is the last one stamped at or before t.
final class Clip {
  private let reader: AVAssetReader
  private let output: AVAssetReaderTrackOutput
  private var current: CGImage?
  private var pending: (time: Double, image: CGImage)?
  private var first: Double?

  init(_ url: URL) {
    let asset = AVURLAsset(url: url)
    guard let track = asset.tracks(withMediaType: .video).first,
      let reader = try? AVAssetReader(asset: asset)
    else { fail("cannot read \(url.path)") }
    self.reader = reader
    output = AVAssetReaderTrackOutput(
      track: track,
      outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA])
    reader.add(output)
    guard reader.startReading() else { fail("cannot start \(url.path)") }
    pending = next()
    current = pending?.image
  }

  private func next() -> (time: Double, image: CGImage)? {
    guard let sample = output.copyNextSampleBuffer() else { return nil }
    guard let pixels = CMSampleBufferGetImageBuffer(sample) else { return next() }
    var image: CGImage?
    VTCreateCGImageFromCVPixelBuffer(pixels, options: nil, imageOut: &image)
    guard let made = image else { return next() }
    let stamp = CMSampleBufferGetPresentationTimeStamp(sample).seconds
    if first == nil { first = stamp }
    return (stamp - first!, made)
  }

  func frame(at time: Double) -> CGImage? {
    while let waiting = pending, waiting.time <= time {
      current = waiting.image
      pending = next()
    }
    return current
  }
}

func loadImage(_ path: String) -> CGImage {
  guard let image = NSImage(contentsOf: resolve(path)),
    let made = image.cgImage(forProposedRect: nil, context: nil, hints: nil)
  else { fail("image not readable: \(path)") }
  return made
}

final class Source {
  private let clip: Clip?
  private let still: CGImage?
  private let from: Double
  private let speed: Double
  let label: String?

  init(_ phone: Phone) {
    clip = phone.clip.map { Clip(resolve($0)) }
    still = phone.image.map(loadImage)
    if clip == nil && still == nil { fail("a phone needs a clip or an image") }
    from = phone.from ?? 0
    speed = phone.speed ?? 1
    label = phone.label
  }

  func frame(_ local: Double) -> CGImage? { still ?? clip?.frame(at: from + local * speed) }
}

// MARK: - Drawing (top-left origin)

func paragraph(_ align: NSTextAlignment, _ lineHeight: CGFloat) -> NSParagraphStyle {
  let style = NSMutableParagraphStyle()
  style.alignment = align
  style.lineHeightMultiple = lineHeight
  style.lineBreakStrategy = .pushOut
  return style
}

/// Draws wrapped text and returns the height it used.
@discardableResult
func text(
  _ string: String, _ font: NSFont, _ colour: NSColor, x: CGFloat, y: CGFloat, w: CGFloat,
  align: NSTextAlignment = .left, lineHeight: CGFloat = 1, alpha: CGFloat = 1
) -> CGFloat {
  let value = NSAttributedString(
    string: string,
    attributes: [
      .font: font, .foregroundColor: colour.withAlphaComponent(colour.alphaComponent * alpha),
      .paragraphStyle: paragraph(align, lineHeight),
    ])
  let box = value.boundingRect(
    with: NSSize(width: w, height: 4000), options: [.usesLineFragmentOrigin, .usesFontLeading])
  value.draw(
    with: NSRect(x: x, y: y, width: w, height: ceil(box.height) + 4),
    options: [.usesLineFragmentOrigin, .usesFontLeading])
  return ceil(box.height)
}

func measure(_ string: String, _ font: NSFont, w: CGFloat, lineHeight: CGFloat = 1) -> CGFloat {
  let value = NSAttributedString(
    string: string,
    attributes: [.font: font, .paragraphStyle: paragraph(.left, lineHeight)])
  return ceil(
    value.boundingRect(
      with: NSSize(width: w, height: 4000), options: [.usesLineFragmentOrigin, .usesFontLeading]
    ).height)
}

func rounded(_ ctx: CGContext, _ rect: CGRect, _ radius: CGFloat, _ colour: NSColor) {
  ctx.setFillColor(colour.cgColor)
  ctx.addPath(CGPath(roundedRect: rect, cornerWidth: radius, cornerHeight: radius, transform: nil))
  ctx.fillPath()
}

/// A plain phone: a dark body, a thin edge and the screen clipped to matching corners.
func phone(_ ctx: CGContext, _ image: CGImage?, centre: CGFloat, top: CGFloat, h: CGFloat, alpha: CGFloat) {
  let ratio = image.map { CGFloat($0.width) / CGFloat($0.height) } ?? 0.45
  let border = h * 0.013
  let screenH = h - border * 2
  let screenW = screenH * ratio
  let body = CGRect(x: centre - screenW / 2 - border, y: top, width: screenW + border * 2, height: h)
  let screen = body.insetBy(dx: border, dy: border)
  ctx.saveGState()
  ctx.setAlpha(alpha)
  ctx.beginTransparencyLayer(auxiliaryInfo: nil)
  rounded(ctx, body.insetBy(dx: -2, dy: -2), h * 0.062 + 2, rgb(0x3A3D2E))
  rounded(ctx, body, h * 0.062, bezel)
  ctx.addPath(
    CGPath(roundedRect: screen, cornerWidth: h * 0.05, cornerHeight: h * 0.05, transform: nil))
  ctx.clip()
  ctx.setFillColor(background.cgColor)
  ctx.fill(screen)
  if let image {
    ctx.translateBy(x: screen.minX, y: screen.maxY)
    ctx.scaleBy(x: 1, y: -1)
    ctx.interpolationQuality = .high
    ctx.draw(image, in: CGRect(x: 0, y: 0, width: screen.width, height: screen.height))
  }
  ctx.endTransparencyLayer()
  ctx.restoreGState()
}

/// The kit's soft shapes, drifting slowly, so a still card is never dead.
func decoration(_ ctx: CGContext, _ time: Double, _ strength: CGFloat) {
  let drift = CGFloat(sin(time * 0.5)) * 18 * unit
  let spots: [(CGFloat, CGFloat, CGFloat)] = [(0.92, 0.1, 340), (0.04, 0.94, 260)]
  for (index, spot) in spots.enumerated() {
    let side = spot.2 * unit
    let x = width * spot.0 - side / 2 + (index == 0 ? drift : -drift)
    let y = height * spot.1 - side / 2 + drift
    ctx.saveGState()
    ctx.translateBy(x: x + side / 2, y: y + side / 2)
    ctx.rotate(by: CGFloat(time) * 0.06 * (index == 0 ? 1 : -1))
    rounded(
      ctx, CGRect(x: -side / 2, y: -side / 2, width: side, height: side), side * 0.36,
      lime.withAlphaComponent(strength))
    ctx.restoreGState()
  }
}

func ease(_ t: Double) -> CGFloat {
  let c = max(0, min(1, t))
  return CGFloat(1 - pow(1 - c, 3))
}

/// How far in an element is, `delay` seconds into its scene.
func enter(_ local: Double, _ delay: Double) -> CGFloat { ease((local - delay) / 0.45) }

func heading(
  _ scene: Scene, _ local: Double, x: CGFloat, y: CGFloat, w: CGFloat, size: CGFloat,
  align: NSTextAlignment
) -> CGFloat {
  var top = y
  let rise = 28 * unit
  if let kicker = scene.kicker {
    let a = enter(local, 0.05)
    top += text(
      kicker.uppercased(), bold(30 * unit), lime, x: x, y: top + (1 - a) * rise, w: w,
      align: align, alpha: a)
    top += 18 * unit
  }
  if let title = scene.title {
    let a = enter(local, 0.15)
    top += text(
      title, bold(size), ink, x: x, y: top + (1 - a) * rise, w: w, align: align,
      lineHeight: 0.94, alpha: a)
    top += 28 * unit
  }
  if let sub = scene.sub {
    let a = enter(local, 0.3)
    top += text(
      sub, regular(36 * unit), muted, x: x, y: top + (1 - a) * rise, w: w, align: align,
      lineHeight: 1.08, alpha: a)
  }
  return top - y
}

func headingHeight(_ scene: Scene, w: CGFloat, size: CGFloat) -> CGFloat {
  var total: CGFloat = 0
  if let kicker = scene.kicker { total += measure(kicker, bold(30 * unit), w: w) + 18 * unit }
  if let title = scene.title {
    total += measure(title, bold(size), w: w, lineHeight: 0.94) + 28 * unit
  }
  if let sub = scene.sub { total += measure(sub, regular(36 * unit), w: w, lineHeight: 1.08) }
  return total
}

func draw(_ ctx: CGContext, _ scene: Scene, _ sources: [Source], _ local: Double, _ global: Double) {
  let margin = (tall ? 72 : 130) * unit
  switch scene.type {
  case "title", "end":
    decoration(ctx, global, scene.type == "end" ? 0.16 : 0.1)
    let size = (tall ? 112 : 128) * unit
    let w = width - margin * 2
    let block = headingHeight(scene, w: w, size: size)
    let used = heading(
      scene, local, x: margin, y: (height - block) / 2, w: w, size: size, align: .center)
    let a = enter(local, 0.5)
    rounded(
      ctx,
      CGRect(
        x: width / 2 - 60 * unit * a, y: (height - block) / 2 + used + 44 * unit,
        width: 120 * unit * a, height: 10 * unit), 5 * unit, lime.withAlphaComponent(a))
  case "list":
    decoration(ctx, global, 0.07)
    let w = width - margin * 2
    let size = (tall ? 80 : 84) * unit
    let items = scene.items ?? []
    let rowFont = regular(42 * unit)
    let rows = items.map { measure($0, rowFont, w: w - 96 * unit) + 60 * unit }
    let block = headingHeight(scene, w: w, size: size) + 56 * unit + rows.reduce(0, +)
    var top = max(margin, (height - block) / 2)
    top += heading(scene, local, x: margin, y: top, w: w, size: size, align: .left) + 56 * unit
    for (index, item) in items.enumerated() {
      // Rows arrive one at a time, spread over the first two thirds of the scene.
      let a = enter(local, 0.6 + Double(index) * (scene.duration * 0.55) / Double(max(1, items.count)))
      let h = rows[index]
      let x = margin - (1 - a) * 40 * unit
      rounded(
        ctx, CGRect(x: x, y: top, width: w, height: h - 16 * unit), 28 * unit,
        rgb(0x1A1C14, a))
      rounded(
        ctx, CGRect(x: x + 30 * unit, y: top + (h - 16 * unit) / 2 - 10 * unit, width: 20 * unit, height: 20 * unit),
        7 * unit, lime.withAlphaComponent(a))
      text(
        item, rowFont, ink, x: x + 80 * unit, y: top + 20 * unit, w: w - 96 * unit, alpha: a)
      top += h
    }
  case "app":
    guard let source = sources.first else { fail("an app scene needs a phone") }
    decoration(ctx, global, 0.06)
    let size = (tall ? 84 : 96) * unit
    let a = enter(local, 0)
    if tall {
      let w = width - margin * 2
      let used = heading(scene, local, x: margin, y: 100 * unit, w: w, size: size, align: .center)
      let top = max(500 * unit, 140 * unit + used)
      phone(
        ctx, source.frame(local), centre: width / 2, top: top + (1 - a) * 40 * unit,
        h: height - top - 60 * unit, alpha: a)
    } else {
      let phoneH = height - 110 * unit
      let w = width * 0.48
      let block = headingHeight(scene, w: w, size: size)
      _ = heading(scene, local, x: margin, y: (height - block) / 2, w: w, size: size, align: .left)
      phone(
        ctx, source.frame(local), centre: width * 0.76, top: 55 * unit + (1 - a) * 40 * unit,
        h: phoneH, alpha: a)
    }
  case "trio":
    decoration(ctx, global, 0.06)
    let w = width - margin * 2
    let size = (tall ? 80 : 72) * unit
    let used = heading(scene, local, x: margin, y: 64 * unit, w: w, size: size, align: .center)
    let top = 64 * unit + used + 48 * unit
    if tall && sources.count == 3 {
      // Side by side, three phones would be thumbnails in a tall frame: fan them, the middle in front.
      let front = min(height - top - 160 * unit, 1240 * unit)
      let middleTop = top + max(0, (height - top - front - 110 * unit) / 2)
      for index in [0, 2, 1] {
        let a = enter(local, 0.2 + Double(index) * 0.18)
        let h = index == 1 ? front : front * 0.76
        let centre = width * (index == 0 ? 0.24 : index == 1 ? 0.5 : 0.76)
        let y = middleTop + (front - h) / 2
        phone(ctx, sources[index].frame(local), centre: centre, top: y + (1 - a) * 60 * unit, h: h, alpha: a)
        if let label = sources[index].label {
          let under = index == 1 ? middleTop + front + 22 * unit : y + h + 22 * unit
          let x = index == 0 ? width * 0.17 : index == 1 ? width * 0.5 : width * 0.83
          text(label, bold(34 * unit), ink, x: x - 150 * unit, y: under, w: 300 * unit, align: .center, alpha: a)
        }
      }
      return
    }
    let count = CGFloat(sources.count)
    let labelRoom = 72 * unit
    let available = height - top - labelRoom - 24 * unit
    let fit = ((width - margin) / count - 28 * unit) / 0.47
    let h = min(available, fit)
    let step = min(width / count, h * 0.47 + 90 * unit)
    for (index, source) in sources.enumerated() {
      let a = enter(local, 0.2 + Double(index) * 0.18)
      let centre = width / 2 + (CGFloat(index) - (count - 1) / 2) * step
      let y = top + max(0, (available - h) / 2)
      phone(ctx, source.frame(local), centre: centre, top: y + (1 - a) * 60 * unit, h: h, alpha: a)
      if let label = source.label {
        text(
          label, bold(30 * unit), ink, x: centre - step / 2, y: y + h + 22 * unit, w: step,
          align: .center, alpha: a)
      }
    }
  default:
    fail("unknown scene type \(scene.type)")
  }
}

// MARK: - Writing

let silent = outputURL.deletingPathExtension().appendingPathExtension("silent.mp4")
for url in [silent, outputURL] { try? FileManager.default.removeItem(at: url) }
guard let writer = try? AVAssetWriter(outputURL: silent, fileType: .mp4) else { fail("no writer") }
let input = AVAssetWriterInput(
  mediaType: .video,
  outputSettings: [
    AVVideoCodecKey: AVVideoCodecType.h264,
    AVVideoWidthKey: board.width,
    AVVideoHeightKey: board.height,
    AVVideoColorPropertiesKey: [
      AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
      AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
      AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2,
    ],
    AVVideoCompressionPropertiesKey: [
      AVVideoAverageBitRateKey: 10_000_000,
      AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
    ],
  ])
input.expectsMediaDataInRealTime = false
let adaptor = AVAssetWriterInputPixelBufferAdaptor(
  assetWriterInput: input,
  sourcePixelBufferAttributes: [
    kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
    kCVPixelBufferWidthKey as String: board.width,
    kCVPixelBufferHeightKey as String: board.height,
  ])
writer.add(input)
guard writer.startWriting() else { fail("\(String(describing: writer.error))") }
writer.startSession(atSourceTime: .zero)

let space = CGColorSpace(name: CGColorSpace.sRGB)!
var written = 0
var start = 0.0
for scene in board.scenes {
  let sources = (scene.phones ?? scene.phone.map { [$0] } ?? []).map(Source.init)
  let frames = Int((scene.duration * Double(board.fps)).rounded())
  for index in 0..<frames {
    autoreleasepool {
      let local = Double(index) / Double(board.fps)
      while !input.isReadyForMoreMediaData { Thread.sleep(forTimeInterval: 0.002) }
      guard let pool = adaptor.pixelBufferPool else { fail("no buffer pool") }
      var made: CVPixelBuffer?
      CVPixelBufferPoolCreatePixelBuffer(nil, pool, &made)
      guard let buffer = made else { fail("no buffer") }
      CVPixelBufferLockBaseAddress(buffer, [])
      guard
        let ctx = CGContext(
          data: CVPixelBufferGetBaseAddress(buffer), width: board.width, height: board.height,
          bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(buffer), space: space,
          bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue
            | CGBitmapInfo.byteOrder32Little.rawValue)
      else { fail("no context") }
      ctx.translateBy(x: 0, y: height)
      ctx.scaleBy(x: 1, y: -1)
      NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: true)
      ctx.setFillColor(background.cgColor)
      ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))
      draw(ctx, scene, sources, local, start + local)
      // Every scene leaves through the background colour, so cuts never jump.
      let leaving = (local - (scene.duration - 0.28)) / 0.28
      if leaving > 0 {
        ctx.setFillColor(background.withAlphaComponent(CGFloat(min(1, leaving))).cgColor)
        ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))
      }
      CVPixelBufferUnlockBaseAddress(buffer, [])
      let stamp = CMTime(value: CMTimeValue(written), timescale: CMTimeScale(board.fps))
      if !adaptor.append(buffer, withPresentationTime: stamp) {
        fail("append failed: \(String(describing: writer.error))")
      }
      written += 1
    }
  }
  start += Double(frames) / Double(board.fps)
}
input.markAsFinished()
writer.endSession(atSourceTime: CMTime(value: CMTimeValue(written), timescale: CMTimeScale(board.fps)))
let finished = DispatchSemaphore(value: 0)
writer.finishWriting { finished.signal() }
finished.wait()
if writer.status != .completed { fail("\(String(describing: writer.error))") }

// MARK: - Music

if let music = board.music {
  let video = AVURLAsset(url: silent)
  let audio = AVURLAsset(url: resolve(music))
  let mix = AVMutableComposition()
  guard let picture = video.tracks(withMediaType: .video).first,
    let sound = audio.tracks(withMediaType: .audio).first,
    let pictureTrack = mix.addMutableTrack(
      withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid),
    let soundTrack = mix.addMutableTrack(
      withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid)
  else { fail("music: missing track") }
  do {
    try pictureTrack.insertTimeRange(
      CMTimeRange(start: .zero, duration: video.duration), of: picture, at: .zero)
    try soundTrack.insertTimeRange(
      CMTimeRange(start: .zero, duration: CMTimeMinimum(video.duration, audio.duration)),
      of: sound, at: .zero)
  } catch { fail("music: \(error)") }
  guard let export = AVAssetExportSession(asset: mix, presetName: AVAssetExportPresetPassthrough)
  else { fail("no export session") }
  export.outputURL = outputURL
  export.outputFileType = .mp4
  export.shouldOptimizeForNetworkUse = true
  let done = DispatchSemaphore(value: 0)
  export.exportAsynchronously { done.signal() }
  done.wait()
  if export.status != .completed { fail("export: \(String(describing: export.error))") }
  try? FileManager.default.removeItem(at: silent)
} else {
  try? FileManager.default.moveItem(at: silent, to: outputURL)
}
print(String(format: "%@ %.1f s", outputURL.lastPathComponent, Double(written) / Double(board.fps)))
