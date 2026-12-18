# SC-2 journeys: exit 0 if the logger footer shows End rest, 1 if it shows Log set (1080 x 2400 screenshot), since
# uiautomator cannot dump the logger. "End rest · next set" has dark text where "Log set" has only its lime fill (its
# check icon starts further right), so dark pixels in that patch of the footer mean End rest.
import sys
from PIL import Image

try:
    im = Image.open(sys.argv[1]).convert('RGB')
    dark = sum(1 for x in range(290, 390) for y in range(2140, 2196) if sum(im.getpixel((x, y))) < 300)
except Exception as error:  # an empty or broken screenshot is neither answer: exit 2
    print(f'rest-showing: {error}', file=sys.stderr)
    sys.exit(2)
sys.exit(0 if dark > 200 else 1)
