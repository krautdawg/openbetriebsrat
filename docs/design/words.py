"""Outlines of the answer words from Golos Text 900, written to prototypes/words.json. Run: python3 words.py
Units are 1/1000 em; each word is cropped to its own ink, so a level in per cent is a level in the letters."""
import json, pathlib
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.transformPen import TransformPen
here = pathlib.Path(__file__).parent
f = instantiateVariableFont(TTFont(here / 'fonts/golos-text-latin-wght-normal.woff2'), {'wght': 900})
gs, cmap, k = f.getGlyphSet(), f.getBestCmap(), 1000 / f['head'].unitsPerEm
out = {}
for w in ['Ja', 'Nein', 'Nichts', 'Yes', 'No', 'Nothing', 'B']:
    b, x, places = BoundsPen(gs), 0, []
    for c in w:
        g = cmap[ord(c)]
        places.append((g, x)); gs[g].draw(TransformPen(b, (k, 0, 0, k, x, 0)))
        x += gs[g].width * k - 24
    x0, y0, x1, y1 = b.bounds
    pen = SVGPathPen(gs, ntos=lambda v: f'{v:.0f}')
    for g, x in places: gs[g].draw(TransformPen(pen, (k, 0, 0, -k, x - x0, y1)))
    out[w] = {'w': round(x1 - x0), 'h': round(y1 - y0), 'd': pen.getCommands()}
(here / 'prototypes/words.json').write_text(json.dumps(out))
print({w: (v['w'], v['h'], len(v['d'])) for w, v in out.items()})
