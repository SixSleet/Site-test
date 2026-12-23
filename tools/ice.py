# from the raw simulation to two grey pictures side by side: when the ice arrives (left) and how thick it is (right)
import sys, numpy as np
from PIL import Image
from scipy import ndimage as nd
n = 2048; src, out = sys.argv[1], sys.argv[2]
a = np.fromfile(src, dtype=np.float32)[:n*n].reshape(n, n); on = a >= 0; m = a.max()
gap, idx = nd.distance_transform_edt(~on, return_indices=True); inside = nd.distance_transform_edt(on)
t = np.where(on, a, 0) / m                      # 0 at the seed, 1 where the longest arm ends
fill = t[idx[0], idx[1]] + gap * 0.0045         # water between the branches freezes later, slowly, from the sides
t = np.where(on, t, fill); t = nd.gaussian_filter(t, 0.8)
near = nd.gaussian_filter(np.where(on, 1 - np.exp(-(inside - .5) / 3.2), 0), 0.7)
old = nd.gaussian_filter(on.astype(np.float32), 9)      # stems, where ice is dense, stand a little higher
h = np.clip(near * (.62 + .38 * old) , 0, 1)
print(src, 'arrival', t.min(), t.max(), 'at the rim circle', np.percentile(t[np.hypot(*(np.mgrid[:n, :n] - n/2)) < n*.42], [50, 99]), 'covered', on.mean())
T = np.clip(t / 1.35, 0, 1) ** .5               # finer steps where growth is fast to the eye
for size in (2048, 1024):
    q = [Image.fromarray((x * 255 + .5).astype(np.uint8)).resize((size, size), Image.LANCZOS) for x in (T, h)]
    im = Image.new('L', (size * 2, size)); im.paste(q[0], (0, 0)); im.paste(q[1], (size, 0))
    im.save(f"{out}-{size}.webp", quality=70, method=6)
