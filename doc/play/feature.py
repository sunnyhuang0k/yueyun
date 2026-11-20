# Feature graphic (1024 x 500) of the Google Play listing, zh and en.
from playwright.sync_api import sync_playwright
# Run from doc/play: python3 feature.py (writes feature-zh.png, feature-en.png, feature-fr.png).
moon = open('icon-square.svg').read()
moon = moon.replace('<rect width="512" height="512" fill="url(#bg)"/>', '')
TEXT = {
  'zh': ('月韵', '简单、私密的经期记录', '记录 · 预测 · 同步　记录只在你的设备上', "'Noto Serif CJK SC'"),
  'en': ('Yueyun', 'Simple, private period tracking', 'Record · Forecast · Sync — your data stays yours', "'Noto Serif', 'Noto Serif CJK SC'"),
  'fr': ('Yueyun', 'Le suivi des règles, simple et privé', 'Noter · Prévoir · Synchroniser — vos données restent à vous', "'Noto Serif', 'Noto Serif CJK SC'"),
}
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1024, 'height': 500})
    for lang, (name, tag, sub, font) in TEXT.items():
        pg.set_content(f"""<html><body style="margin:0">
<div style="width:1024px;height:500px;display:flex;align-items:center;gap:28px;padding:0 56px;box-sizing:border-box;
 background:linear-gradient(135deg,#fda4af 0%,#fb7185 55%,#be185d 100%);font-family:{font};color:#fff">
 <div style="width:270px;height:270px;flex:none">{moon.replace('<svg ', '<svg width="270" height="270" ')}</div>
 <div>
  <div style="font-size:{'96' if lang=='zh' else '84'}px;font-weight:700;letter-spacing:{'8' if lang=='zh' else '1'}px;line-height:1.1">{name}</div>
  <div style="font-size:{ {'zh':'36','en':'34','fr':'31'}[lang] }px;margin-top:18px;font-weight:600;white-space:nowrap">{tag}</div>
  <div style="font-size:{ {'zh':'22','en':'21','fr':'19'}[lang] }px;margin-top:22px;opacity:.9;white-space:nowrap;font-family:'Noto Sans CJK SC',sans-serif">{sub}</div>
 </div></div></body></html>""")
        pg.wait_for_timeout(300)
        pg.screenshot(path=f'feature-{lang}.png')
    b.close()
