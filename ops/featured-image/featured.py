#!/usr/bin/env python3
"""OmniHub Daily: auto featured image + brand og image for posts without one. Runs from cron."""
import json, base64, urllib.request, re, html, io, os, sys, textwrap
from PIL import Image, ImageDraw, ImageFont
D = os.path.dirname(os.path.abspath(__file__))
NAVY, NAVY2, ORANGE, WHITE, SOFT = (11, 42, 91), (17, 60, 124), (242, 140, 40), (255, 255, 255), (198, 214, 240)
F = lambda n, s: ImageFont.truetype(os.path.join(D, n + '.ttf'), s)
CATS = {38: 'ADMIT CARD', 39: 'RESULT', 40: 'ANSWER KEY', 41: 'SYLLABUS', 42: 'ADMISSION', 1: 'LATEST JOB'}

def wrap(draw, text, font, width):
    words, lines, cur = text.split(), [], ''
    for w in words:
        t = (cur + ' ' + w).strip()
        if draw.textlength(t, font=font) <= width: cur = t
        else: lines.append(cur); cur = w
    if cur: lines.append(cur)
    return lines

def render(title, badge, org=''):
    W, H = 1200, 675
    im = Image.new('RGB', (W, H), NAVY)
    d = ImageDraw.Draw(im)
    for y in range(H):  # subtle vertical gradient
        a = y / H
        d.line([(0, y), (W, y)], fill=tuple(int(NAVY[i] * (1 - a) + NAVY2[i] * a) for i in range(3)))
    d.ellipse([W - 330, -170, W + 170, 330], outline=(36, 78, 150), width=40)
    logo = Image.open(os.path.join(D, 'logo.png')).convert('RGBA').resize((76, 76), Image.LANCZOS)
    im.paste(logo, (60, 52), logo)
    d.text((152, 58), 'OmniHub Daily', font=F('Poppins-Bold', 34), fill=WHITE)
    d.text((153, 100), 'Sarkari Naukri • Result • Admit Card', font=F('Poppins-Medium', 19), fill=SOFT)
    bf = F('Poppins-SemiBold', 22); bw = d.textlength(badge, font=bf)
    d.rounded_rectangle([60, 175, 60 + bw + 40, 219], radius=22, fill=ORANGE)
    d.text((80, 182), badge, font=bf, fill=WHITE)
    size = 58
    while size > 34:
        tf = F('Poppins-Bold', size); lines = wrap(d, title, tf, W - 140)
        if len(lines) <= 4: break
        size -= 4
    lines = lines[:4]
    y = 250
    for ln in lines:
        d.text((60, y), ln, font=tf, fill=WHITE); y += int(size * 1.25)
    d.rectangle([0, H - 70, W, H], fill=(8, 30, 66))
    d.ellipse([60, H - 47, 82, H - 25], fill=(34, 170, 90))
    d.line([(65, H - 36), (70, H - 31), (78, H - 41)], fill=WHITE, width=3)
    d.text((94, H - 52), 'Official source se verified', font=F('Poppins-Medium', 22), fill=SOFT)
    d.text((W - 60 - d.textlength('omnihubdaily.com', font=F('Poppins-SemiBold', 24)), H - 54), 'omnihubdaily.com', font=F('Poppins-SemiBold', 24), fill=ORANGE)
    b = io.BytesIO(); im.save(b, 'JPEG', quality=88, optimize=True); return b.getvalue()

def main():
    env = dict(l.split('=', 1) for l in open('/opt/omnihub.env').read().splitlines() if l.startswith('OMNIHUB_WP_'))
    auth = 'Basic ' + base64.b64encode(f"{env['OMNIHUB_WP_USERNAME'].strip()}:{env['OMNIHUB_WP_APP_PASSWORD'].strip()}".encode()).decode()
    def req(m, path, data=None, raw=None, headers=None):
        h = {'Authorization': auth, 'User-Agent': 'omnihub-featured'}
        if data is not None: h['Content-Type'] = 'application/json'; raw = json.dumps(data).encode()
        h.update(headers or {})
        r = urllib.request.Request('https://omnihubdaily.com/wp-json/wp/v2/' + path, method=m, data=raw, headers=h)
        return json.load(urllib.request.urlopen(r, timeout=60))
    posts = req('GET', 'posts?per_page=50&status=publish,draft&_fields=id,title,slug,featured_media,categories')
    for p in posts:
        if p['featured_media']: continue
        title = html.unescape(re.sub('<[^>]+>', '', p['title']['rendered'])).strip()
        badge = next((CATS[c] for c in p['categories'] if c in CATS), 'LATEST UPDATE')
        img = render(title, badge)
        slug = re.sub('[^a-z0-9]+', '-', title.lower()).strip('-')[:60] or f'post-{p["id"]}'
        m = req('POST', 'media', raw=img, headers={'Content-Type': 'image/jpeg', 'Content-Disposition': f'attachment; filename="{slug}.jpg"'})
        req('POST', f"media/{m['id']}", {'alt_text': title, 'title': title})
        req('POST', f"posts/{p['id']}", {'featured_media': m['id']})
        print('set', p['id'], m['id'])

if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1] == 'test':
        open('/tmp/fi/test.jpg', 'wb').write(render('SSC Delhi Police SI & CAPF 2026 Paper I Tentative Answer Key Jaari', 'ANSWER KEY'))
    else: main()
