#!/usr/bin/env python3
"""Generate Android VectorDrawable XMLs for the tab bar from Ionicons.ttf.

GOO-502: the Compose tab bar can't render RN's Ionicons font (GoodPartsIcon),
and hand-drawn XML assets would fork the icon language GOO-447 unified. So the
drawables are generated FROM the exact Ionicons glyphs GoodPartsIcon renders
(iconGlyphs.ts): pixel-identical shapes, one icon language, zero hand-drawn
paths. Re-run after an @expo/vector-icons upgrade changes Ionicons.ttf:

    python3 scripts/generate-tab-icons.py

Requires fontTools (`pip install fonttools`).
"""
import json
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

FONT = 'node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/Ionicons.ttf'
GLYPHMAP = 'node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json'
# route -> Ionicons glyph. Keep in lock-step with the icon names TAB_CONFIG
# declares (tabConfig.ts) via IONICON_NAMES (iconGlyphs.ts): book, tag, people,
# sparkles.
ICONS = {
    'journal': 'book-outline',
    'mentions': 'pricetag-outline',
    'parts': 'people-outline',
    'insights': 'sparkles-outline',
}

font = TTFont(FONT)
upem = font['head'].unitsPerEm
ascender = font['hhea'].ascent
descender = font['hhea'].descent  # negative
height = ascender - descender
cmap = font.getBestCmap()
glyphmap = json.load(open(GLYPHMAP))
glyph_set = font.getGlyphSet()

for route, icon in ICONS.items():
    glyph = glyph_set[cmap[glyphmap[icon]]]
    pen = SVGPathPen(glyph_set)
    # Fonts are y-up; VectorDrawable is y-down: flip and shift by the ascender.
    glyph.draw(TransformPen(pen, (1, 0, 0, -1, 0, ascender)))
    path = pen.getCommands()
    xml = f"""<!-- Generated from Ionicons.ttf glyph \"{icon}\" (scripts/generate-tab-icons.py) -->
<vector xmlns:android=\"http://schemas.android.com/apk/res/android\"
    android:width=\"24dp\"
    android:height=\"24dp\"
    android:viewportWidth=\"{upem}\"
    android:viewportHeight=\"{height}\">
  <path
      android:fillColor=\"#FF000000\"
      android:pathData=\"{path}\" />
</vector>
"""
    out = f'assets/tab-icons/{route}.xml'
    with open(out, 'w') as f:
        f.write(xml)
    print(out, len(path), 'path chars')
