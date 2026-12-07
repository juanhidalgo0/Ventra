import sys, os, glob
from PIL import Image
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'web', 'og')
for f in glob.glob(os.path.join(sys.argv[1], '*.png')):
    d = os.path.join(out, os.path.basename(f)[:-4] + '.jpg'); Image.open(f).convert('RGB').save(d, quality=86, optimize=True, progressive=True); print(d, os.path.getsize(d) // 1024, 'KB')
