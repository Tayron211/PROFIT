from pathlib import Path
from PIL import Image, ImageDraw

BASE = Path(__file__).resolve().parent
RES = BASE / "res"
ASSETS = BASE.parent / "static" / "assets"

EMBER = (232, 106, 58, 255)   # #e86a3a
WHITE = (245, 246, 248, 255)
BG = (9, 10, 13, 255)         # #090a0d

# Exact Pulso y Pico paths from static/assets/profit-icon.svg (viewBox 28 50 136 96)
PATH_EMBER = [(32,132),(66,94),(83,94),(95,72),(106,86),(160,54),(144,76),(104,100),(95,90),(86,105),(69,105),(46,132)]
PATH_WING  = [(52,136),(72,113),(89,113),(99,127),(116,99),(146,82),(134,99),(119,107),(113,117),(133,105),(122,120),(108,128),(98,143),(86,125),(75,125),(65,136)]

def render_icon(size: int, round_mask: bool = True) -> Image.Image:
    ss = 4
    S = size * ss
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    r = int(S * 0.22)
    if round_mask:
        draw.rounded_rectangle([0, 0, S - 1, S - 1], radius=r, fill=BG)
    else:
        draw.rectangle([0, 0, S - 1, S - 1], fill=BG)

    # Fit viewBox (28..164, 50..146) => w=136, h=96 into 70% of icon
    pad_w = S * 0.72
    scale = pad_w / 136.0
    ox = (S - 136.0 * scale) / 2.0 - 28.0 * scale
    oy = (S - 96.0 * scale) / 2.0 - 50.0 * scale

    pts_e = [(ox + x * scale, oy + y * scale) for x, y in PATH_EMBER]
    pts_w = [(ox + x * scale, oy + y * scale) for x, y in PATH_WING]
    draw.polygon(pts_e, fill=EMBER)
    draw.polygon(pts_w, fill=WHITE)
    return img.resize((size, size), Image.Resampling.LANCZOS)

sizes = {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192,
}
for folder, sz in sizes.items():
    out_dir = RES / folder
    out_dir.mkdir(parents=True, exist_ok=True)
    render_icon(sz, round_mask=True).save(out_dir / "ic_launcher.png")

ASSETS.mkdir(parents=True, exist_ok=True)
render_icon(192, round_mask=False).save(ASSETS / "profit-192.png")
render_icon(512, round_mask=False).save(ASSETS / "profit-512.png")
print("Generated launcher icons + PWA PNGs successfully.")
