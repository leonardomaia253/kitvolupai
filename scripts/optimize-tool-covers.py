"""Regenerate responsive WebP covers from the original JPEGs (requires Pillow)."""
from pathlib import Path
from PIL import Image, ImageOps

directory = Path(__file__).resolve().parents[1] / "frontend/public/static/tool-covers"
for source in sorted(directory.glob("*.jpg")):
    with Image.open(source) as original:
        image = ImageOps.exif_transpose(original).convert("RGB")
        for width in (360, 720):
            resized = image.resize((width, round(image.height * width / image.width)), Image.Resampling.LANCZOS)
            resized.save(directory / f"{source.stem}-{width}.webp", "WEBP", quality=78, method=6)
