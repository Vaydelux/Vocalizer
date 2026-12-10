"""Generate the original Vocalizer waveform mark as a multi-size Windows ICO."""
from pathlib import Path
from PIL import Image, ImageDraw

out = Path("electron/build/icon.ico")
out.parent.mkdir(parents=True, exist_ok=True)
im = Image.new("RGBA", (256, 256), (0, 0, 0, 0))
draw = ImageDraw.Draw(im)
draw.rounded_rectangle((12, 12, 244, 244), radius=56, fill="#28213e", outline="#a996ff", width=4)
for x, top, bottom in [(56,114,142),(92,87,169),(128,58,198),(164,87,169),(200,114,142)]:
    draw.rounded_rectangle((x-8, top-8, x+8, bottom+8), radius=8, fill="#e6dfff")
im.save(out, format="ICO", sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)])
print(out)
