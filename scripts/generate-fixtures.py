#!/usr/bin/env python3
"""
Regenerate the synthetic media fixtures in fixtures/media/.

The fixtures are committed, so you only need this if you change or add one.
Every image is drawn from code: no personal photos, no camera metadata, no location.

    pip install pillow pillow-heif      # pillow-heif is only needed for the HEIC fixture
    npm run fixtures:generate

After regenerating, run `npm test`: fixtures/media/fixtures.test.ts checks every file against
manifest.json, so a changed fixture must come with a matching manifest change.
"""
import io
import json
import os

from PIL import Image, ImageDraw

OUT = os.path.join(os.path.dirname(__file__), "..", "fixtures", "media")


def numbered_panels(width, height, panels, label_prefix=""):
    """A test card: colored vertical panels, numbered, with a grid. Slicing mistakes are obvious."""
    colors = [(230, 57, 70), (241, 162, 8), (42, 157, 143), (69, 123, 157), (106, 76, 147), (38, 70, 83)]
    img = Image.new("RGB", (width, height), "white")
    draw = ImageDraw.Draw(img)
    for i in range(panels):
        x0 = round(i * width / panels)
        x1 = round((i + 1) * width / panels)
        draw.rectangle([x0, 0, x1 - 1, height - 1], fill=colors[i % len(colors)])
        draw.text((x0 + 8, 8), f"{label_prefix}{i + 1}", fill="white")
    step = max(8, min(width, height) // 10)
    for x in range(0, width, step):
        draw.line([(x, 0), (x, height)], fill=(255, 255, 255), width=1)
    for y in range(0, height, step):
        draw.line([(0, y), (width, y)], fill=(255, 255, 255), width=1)
    # An arrow pointing "up" so a wrong rotation is visible at a glance.
    cx, cy = width // 2, height // 2
    s = min(width, height) // 6
    draw.polygon([(cx, cy - s), (cx - s // 2, cy), (cx + s // 2, cy)], fill="black")
    draw.rectangle([cx - s // 6, cy, cx + s // 6, cy + s], fill="black")
    return img


def exif_with_orientation(orientation):
    exif = Image.Exif()
    exif[0x0112] = orientation  # Orientation
    return exif.tobytes()


def save(name, data):
    path = os.path.join(OUT, name)
    with open(path, "wb") as f:
        f.write(data)
    return len(data)


def jpeg_bytes(img, **kw):
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=85, **kw)
    return buf.getvalue()


def main():
    os.makedirs(OUT, exist_ok=True)

    # 1. Plain landscape JPEG, 3 numbered panels: the Carousel split case.
    landscape = numbered_panels(600, 400, 3)
    save("landscape-600x400.jpg", jpeg_bytes(landscape, exif=exif_with_orientation(1)))

    # 2. The iPhone portrait case: pixels stored landscape (400 × 300), EXIF orientation 6
    #    (rotate 90° clockwise to display). Shown correctly it's 300 × 400 with the arrow up.
    upright = numbered_panels(300, 400, 2, "P")
    stored = upright.transpose(Image.Transpose.ROTATE_90)  # undo what orientation 6 will do
    save("portrait-exif6-400x300.jpg", jpeg_bytes(stored, exif=exif_with_orientation(6)))

    # 3. PNG with transparency (screenshots, stickers).
    rgba = numbered_panels(256, 256, 2).convert("RGBA")
    alpha = Image.new("L", (256, 256), 255)
    ImageDraw.Draw(alpha).ellipse([0, 0, 255, 255], fill=255)
    ImageDraw.Draw(alpha).rectangle([0, 0, 63, 63], fill=0)
    rgba.putalpha(alpha)
    buf = io.BytesIO()
    rgba.save(buf, "PNG")
    save("square-alpha-256.png", buf.getvalue())

    # 4. HEIC, what the iPhone camera actually produces.
    try:
        import pillow_heif

        pillow_heif.register_heif_opener()
        buf = io.BytesIO()
        numbered_panels(640, 480, 4).save(buf, "HEIF", quality=60)
        save("landscape-640x480.heic", buf.getvalue())
    except ImportError:
        print("pillow-heif not installed: kept the existing HEIC fixture")

    # 5. Oversized: 8000 × 8000 (64 MP, ~256 MB once decoded to RGBA) but tiny on disk, because
    #    it's a 1-bit image. Import must downscale it instead of decoding it at full size.
    big = Image.new("1", (8000, 8000), 1)
    ImageDraw.Draw(big).rectangle([1000, 1000, 6999, 6999], fill=0)
    buf = io.BytesIO()
    big.save(buf, "PNG", optimize=False)
    save("oversized-8000x8000.png", buf.getvalue())

    # 6. Malformed: a real JPEG cut off halfway (an interrupted iCloud download).
    whole = jpeg_bytes(landscape)
    save("truncated.jpg", whole[: len(whole) // 2])

    # 7. Malformed: text with a .jpg name (a renamed file).
    save("not-an-image.jpg", b"This is not an image. It is a text file with a .jpg name.\n")

    print("Fixtures written to", os.path.abspath(OUT))


if __name__ == "__main__":
    main()
