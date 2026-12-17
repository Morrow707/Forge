"""Writes 800w and 1600w WebP copies of every marketing screenshot (2026-12-16, the SEO pass).

    python3 scripts/make-responsive-marketing-images.py

The full-size PNG and its WebP stay as they are (scripts/optimize-marketing-images.mjs); these
are the smaller files a phone downloads through srcset (BrowserFrame in landing.tsx). Pillow, not
sharp: sharp is not a dependency of this repo. Quality 82, the same as the full-size WebP.
Skips a copy that is already newer than its PNG.
"""
import os
import sys
from pathlib import Path

from PIL import Image

WIDTHS = (800, 1600)
QUALITY = 82
DIR = Path(__file__).resolve().parent.parent / "client" / "public" / "marketing"


def main() -> int:
    written = 0
    for png in sorted(DIR.glob("shot-*.png")):
        with Image.open(png) as img:
            img = img.convert("RGB")
            for width in WIDTHS:
                out = png.with_name(f"{png.stem}-{width}.webp")
                if out.exists() and out.stat().st_mtime >= png.stat().st_mtime:
                    continue
                height = round(img.height * width / img.width)
                img.resize((width, height), Image.LANCZOS).save(out, "WEBP", quality=QUALITY, method=6)
                written += 1
                print(f"  {out.name}: {width}x{height}, {os.path.getsize(out) // 1024} kB")
    print(f"{written} responsive copies written.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
