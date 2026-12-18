#!/usr/bin/env python3
"""SC-3.exif mutation checks: break one guard at a time, run the tests, record which test fails, restore with git.
usage (from the repo root, tree clean): python3 -I docs/evidence/SC-3.exif/mutations.py > docs/evidence/SC-3.exif/mutations.txt"""
import subprocess, sys

PICKER = 'apps/mobile/src/features/progress/photo-picker.ts'
ORIENT = 'apps/mobile/src/data/jpeg-orientation.ts'
NATIVE = 'apps/mobile/src/features/progress/native-upright.ts'
TESTS = ['src/features/progress/__tests__/photo-picker.test.ts', 'src/data/__tests__/jpeg-orientation.test.ts',
         'src/features/progress/__tests__/native-upright.test.ts']

MUTATIONS = [
  ('M1 remove the upright step (strip the picked bytes as they are)', PICKER,
   "const upright = type === 'image/jpeg' ? await uprightBytes(deps, file.uri, bytes) : bytes;",
   "const upright = bytes;"),
  ('M2 never see an Orientation (every file counts as upright)', ORIENT,
   "const value = u16(entry + 8);\n    return value >= 1 && value <= 8 ? (value as JpegOrientation) : UPRIGHT;",
   "return UPRIGHT;"),
  ('M3 accept a result that was not turned (drop the size check)', PICKER,
   "if (after.width !== expected.width || after.height !== expected.height)\n    throw new PhotoError('unreadable');\n  return result;",
   "return result;"),
  ('M4 store the picture sideways when the step fails (swallow the failure)', PICKER,
   "const result = await deps.upright(uri).catch(() => null);",
   "const result = await deps.upright(uri).catch(() => bytes);"),
  ('M5 re-encode a file that is already upright (Orientation 1 goes through the step)', PICKER,
   "if (orientation === 1) return bytes;", ""),
  ('M6 treat Orientation 3 as upright (only quarter turns are fixed)', PICKER,
   "if (orientation === 1) return bytes;", "if (orientation <= 3) return bytes;"),
  ('M7 keep the picked temporary copy when the step fails (remove only after success)', PICKER,
   "} finally {\n        if (deps.isTemporary(file.uri)) await deps.remove(file.uri).catch(() => undefined);\n      }",
   "} catch (error) {\n        throw error;\n      }\n      if (deps.isTemporary(file.uri)) await deps.remove(file.uri).catch(() => undefined);"),
  ('M8 native step: leave the cache copy behind', NATIVE,
   "if (saved) removeQuietly(saved);", ""),
  ('M9 native step: save at full quality (could pass the 5 MiB cap)', NATIVE,
   "export const UPRIGHT_JPEG_QUALITY = 0.9;", "export const UPRIGHT_JPEG_QUALITY = 1;"),
  ('M10 native step: do not release the native image', NATIVE,
   "      image.release();\n", ""),
  ('M11 orientation reader trusts a wrong tag type', ORIENT,
   "if (u16(entry + 2) !== TYPE_SHORT || u32(entry + 4) !== 1) return UPRIGHT;", ""),
  ('M12 quarter-turn boundary moved (only Orientation 6 swaps the size)', PICKER,
   "orientation >= 5;", "orientation === 6;"),
  ('M13 no pixel limit before the decode', PICKER,
   "if (before.width * before.height > MAX_UPRIGHT_PIXELS) throw new PhotoError('too_large');", ""),
  ('M14 reader does not skip fill bytes', ORIENT,
   "if (marker === 0xff) {\n      at += 1; // fill byte\n      continue;\n    }", ""),
  ('M15 reader takes any APP1 block for Exif', ORIENT,
   "marker === 0xe1 && isExif(bytes, at + 4) ?", "marker === 0xe1 ?"),
  ('M16 the original is removed before the step has read it', PICKER,
   "const upright = type === 'image/jpeg' ? await uprightBytes(deps, file.uri, bytes) : bytes;",
   "if (deps.isTemporary(file.uri)) await deps.remove(file.uri).catch(() => undefined);\n        const upright = type === 'image/jpeg' ? await uprightBytes(deps, file.uri, bytes) : bytes;"),
]

def run():
    r = subprocess.run(['pnpm', '--filter', '@fitlog/mobile', 'exec', 'jest', '--runInBand', *TESTS],
                       capture_output=True, text=True)
    out = r.stdout + r.stderr
    failed = [l.strip() for l in out.splitlines() if l.strip().startswith('●') and '›' in l]
    summary = next((l for l in out.splitlines() if l.startswith('Tests:')), '')
    return r.returncode, sorted(set(failed)), summary

assert subprocess.run(['git', 'status', '--porcelain'], capture_output=True, text=True).stdout.strip() == '', 'tree must be clean'
code, failed, summary = run()
print(f'baseline: exit {code}; {summary}')
bad = 0
for name, path, old, new in MUTATIONS:
    text = open(path).read()
    if old not in text:
        print(f'{name}: PATTERN NOT FOUND in {path}'); bad += 1; continue
    open(path, 'w').write(text.replace(old, new, 1))
    try:
        code, failed, summary = run()
    finally:
        subprocess.run(['git', 'checkout', '--', path], check=True)
    verdict = 'KILLED' if code != 0 else 'SURVIVED'
    bad += verdict == 'SURVIVED'
    print(f'{name}: {verdict}; {summary}')
    for f in failed[:4]: print(f'    {f}')
code, _, summary = run()
print(f'restored: exit {code}; {summary}')
sys.exit(1 if bad else 0)
