// Checks a rendered video: prints its length, size and audio tracks, and writes a contact sheet of
// frames sampled evenly through it, so what was rendered can be looked at.
//
//   swiftc -O inspect.swift -o /tmp/inspect && /tmp/inspect video.mp4 sheet.png [frames]
import AVFoundation
import AppKit

let arguments = CommandLine.arguments
guard arguments.count >= 3 else {
  print("usage: inspect video.mp4 sheet.png [frames]")
  exit(1)
}
let asset = AVURLAsset(url: URL(fileURLWithPath: arguments[1]))
let count = arguments.count > 3 ? Int(arguments[3]) ?? 12 : 12
guard let video = asset.tracks(withMediaType: .video).first else {
  print("no video track")
  exit(1)
}
let size = video.naturalSize
let seconds = asset.duration.seconds
print(
  String(
    format: "%.1f s  %.0fx%.0f  %.0f fps  audio tracks: %d", seconds, size.width, size.height,
    video.nominalFrameRate, asset.tracks(withMediaType: .audio).count))

let generator = AVAssetImageGenerator(asset: asset)
generator.appliesPreferredTrackTransform = true
generator.requestedTimeToleranceBefore = .zero
generator.requestedTimeToleranceAfter = .zero
let columns = size.width > size.height ? 3 : 6
let rows = (count + columns - 1) / columns
let tileW: CGFloat = size.width > size.height ? 640 : 320
let tileH = tileW * size.height / size.width
let sheet = NSImage(size: NSSize(width: tileW * CGFloat(columns), height: tileH * CGFloat(rows)))
sheet.lockFocus()
NSColor.red.setFill()
NSRect(origin: .zero, size: sheet.size).fill()
for index in 0..<count {
  let at = seconds * (Double(index) + 0.5) / Double(count)
  guard
    let frame = try? generator.copyCGImage(
      at: CMTime(seconds: at, preferredTimescale: 600), actualTime: nil)
  else { continue }
  let x = CGFloat(index % columns) * tileW
  let y = sheet.size.height - CGFloat(index / columns + 1) * tileH
  NSImage(cgImage: frame, size: NSSize(width: tileW, height: tileH))
    .draw(in: NSRect(x: x + 2, y: y + 2, width: tileW - 4, height: tileH - 4))
}
sheet.unlockFocus()
guard let tiff = sheet.tiffRepresentation, let bitmap = NSBitmapImageRep(data: tiff),
  let png = bitmap.representation(using: .png, properties: [:])
else { exit(1) }
try png.write(to: URL(fileURLWithPath: arguments[2]))
