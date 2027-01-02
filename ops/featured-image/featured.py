#!/usr/bin/env python3
"""OmniHub Daily: auto featured image generator for WordPress posts without one. Runs from cron."""
import base64
import html
import io
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from PIL import Image, ImageDraw, ImageFont

D = os.path.dirname(os.path.abspath(__file__))
NAVY, NAVY2, ORANGE, WHITE, SOFT = (11, 42, 91), (17, 60, 124), (242, 140, 40), (255, 255, 255), (198, 214, 240)
CATEGORY_FALLBACK = {
    'admit-card': 'ADMIT CARD',
    'result': 'RESULT',
    'results': 'RESULT',
    'answer-key': 'ANSWER KEY',
    'syllabus': 'SYLLABUS',
    'admission': 'ADMISSION',
    'latest-jobs': 'LATEST JOB',
    'government-jobs': 'LATEST JOB',
}
SYSTEM_FONT_CANDIDATES = (
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
)


def load_font(name, size):
    local = os.path.join(D, f'{name}.ttf')
    if os.path.exists(local):
        return ImageFont.truetype(local, size)
    for candidate in SYSTEM_FONT_CANDIDATES:
        if os.path.exists(candidate):
            return ImageFont.truetype(candidate, size)
    return ImageFont.load_default()


def wrap(draw, text, font, width):
    words, lines, cur = text.split(), [], ''
    for w in words:
        t = (cur + ' ' + w).strip()
        if draw.textlength(t, font=font) <= width or not cur:
            cur = t
        else:
            lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


def load_env(path='/opt/omnihub.env'):
    env = {}
    with open(path, encoding='utf-8') as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith('#') or '=' not in line:
                continue
            k, v = line.split('=', 1)
            if k.startswith('OMNIHUB_WP_'):
                env[k.strip()] = v.strip().strip('"').strip("'")
    return env


def render(title, badge, site_name='OmniHub Daily', site_domain='omnihubdaily.com'):
    W, H = 1200, 675
    im = Image.new('RGB', (W, H), NAVY)
    d = ImageDraw.Draw(im)
    for y in range(H):  # subtle vertical gradient
        a = y / H
        d.line([(0, y), (W, y)], fill=tuple(int(NAVY[i] * (1 - a) + NAVY2[i] * a) for i in range(3)))
    d.ellipse([W - 330, -170, W + 170, 330], outline=(36, 78, 150), width=40)

    logo_path = os.path.join(D, 'logo.png')
    margin_x = 78
    text_x = margin_x
    if os.path.exists(logo_path):
        with Image.open(logo_path) as raw_logo:
            logo = raw_logo.convert('RGBA').resize((76, 76), Image.LANCZOS)
        im.paste(logo, (margin_x, 52), logo)
        text_x = margin_x + 92

    d.text((text_x, 58), site_name, font=load_font('Poppins-Bold', 34), fill=WHITE)
    d.text((text_x + 1, 100), 'Sarkari Naukri • Result • Admit Card', font=load_font('Poppins-Medium', 19), fill=SOFT)
    bf = load_font('Poppins-SemiBold', 22)
    bw = d.textlength(badge, font=bf)
    d.rounded_rectangle([margin_x, 175, margin_x + bw + 40, 219], radius=22, fill=ORANGE)
    d.text((margin_x + 20, 182), badge, font=bf, fill=WHITE)

    size = 56
    lines = [title]
    tf = load_font('Poppins-Bold', size)
    while size > 34:
        tf = load_font('Poppins-Bold', size)
        lines = wrap(d, title, tf, W - (margin_x * 2))
        if len(lines) <= 4:
            break
        size -= 4
    lines = lines[:4]
    y = 250
    for ln in lines:
        d.text((margin_x, y), ln, font=tf, fill=WHITE)
        y += int(size * 1.25)

    d.rectangle([0, H - 70, W, H], fill=(8, 30, 66))
    d.ellipse([margin_x, H - 47, margin_x + 22, H - 25], fill=(34, 170, 90))
    d.line([(margin_x + 5, H - 36), (margin_x + 10, H - 31), (margin_x + 18, H - 41)], fill=WHITE, width=3)
    d.text((margin_x + 34, H - 52), 'Official source se verified', font=load_font('Poppins-Medium', 22), fill=SOFT)
    dom_font = load_font('Poppins-SemiBold', 24)
    d.text((W - margin_x - d.textlength(site_domain, font=dom_font), H - 54), site_domain, font=dom_font, fill=ORANGE)
    b = io.BytesIO()
    im.save(b, 'JPEG', quality=94, subsampling=0, optimize=True)
    return b.getvalue()


def main():
    env_path = os.environ.get('OMNIHUB_ENV_FILE', '/opt/omnihub.env')
    env = load_env(env_path)
    wp_url = env.get('OMNIHUB_WP_URL', '').rstrip('/')
    user = env.get('OMNIHUB_WP_USERNAME', '')
    password = env.get('OMNIHUB_WP_APP_PASSWORD', '')
    if not wp_url or not user or not password:
        raise SystemExit('Missing OMNIHUB_WP_URL, OMNIHUB_WP_USERNAME, or OMNIHUB_WP_APP_PASSWORD in env file.')

    parsed = urllib.parse.urlparse(wp_url)
    site_domain = parsed.netloc or wp_url
    api_base = f'{wp_url}/wp-json/wp/v2/'
    auth = 'Basic ' + base64.b64encode(f'{user}:{password}'.encode('utf-8')).decode('ascii')

    def req(method, path, data=None, raw=None, headers=None, retries=3):
        h = {'Authorization': auth, 'User-Agent': 'omnihub-featured'}
        if data is not None:
            h['Content-Type'] = 'application/json'
            raw = json.dumps(data).encode('utf-8')
        h.update(headers or {})
        r = urllib.request.Request(api_base + path, method=method, data=raw, headers=h)
        last_err = None
        for attempt in range(1, retries + 1):
            try:
                with urllib.request.urlopen(r, timeout=60) as resp:
                    body = json.loads(resp.read().decode('utf-8'))
                    return body, resp.headers
            except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as err:
                last_err = err
                if attempt < retries:
                    time.sleep(attempt * 2)
        raise RuntimeError(f'WP API {method} {path} failed after {retries} attempts: {last_err}')

    # Resolve category badges dynamically instead of hardcoding WordPress term IDs.
    cat_badges = {}
    cats, _ = req('GET', 'categories?per_page=100&_fields=id,slug,name')
    for c in cats:
        slug = str(c.get('slug') or '').lower()
        if slug in CATEGORY_FALLBACK:
            cat_badges[c['id']] = CATEGORY_FALLBACK[slug]
        elif c.get('name'):
            cat_badges[c['id']] = str(c['name']).upper()[:22]

    page = 1
    total_pages = 1
    updated = 0
    while page <= total_pages:
        posts, hdrs = req(
            'GET',
            f'posts?per_page=50&page={page}&status=publish,draft&_fields=id,title,slug,featured_media,categories',
        )
        total_pages = int(hdrs.get('X-WP-TotalPages', '1') or 1)
        for p in posts:
            if p.get('featured_media'):
                continue
            title = html.unescape(re.sub('<[^>]+>', '', p['title']['rendered'])).strip()
            title = (
                title.replace('\u019f', 'ti')
                .replace('\u0275', 'ti')
                .replace('\u019e', 'ti')
                .replace('\ufb01', 'fi')
                .replace('\ufb02', 'fl')
                .replace('\ufb00', 'ff')
                .replace('\ufb03', 'ffi')
                .replace('\ufb04', 'ffl')
                .replace('\ufffd', '')
            )
            title = re.sub(r'\s+', ' ', title).strip()
            badge = next((cat_badges[c] for c in p.get('categories', []) if c in cat_badges), 'LATEST UPDATE')
            img = render(title, badge, site_domain=site_domain)
            slug = re.sub('[^a-z0-9]+', '-', title.lower()).strip('-')[:60] or f'post-{p["id"]}'
            media, _ = req(
                'POST',
                'media',
                raw=img,
                headers={
                    'Content-Type': 'image/jpeg',
                    'Content-Disposition': f'attachment; filename="{slug}.jpg"',
                },
            )
            req('POST', f"media/{media['id']}", {'alt_text': title, 'title': title})
            req('POST', f"posts/{p['id']}", {'featured_media': media['id']})
            updated += 1
            print('set', p['id'], media['id'])
        page += 1
    print(f'done: updated={updated} pages={total_pages}')


if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1] == 'test':
        out_dir = '/tmp/fi'
        os.makedirs(out_dir, exist_ok=True)
        out_path = os.path.join(out_dir, 'test.jpg')
        with open(out_path, 'wb') as f:
            f.write(render('SSC Delhi Police SI & CAPF 2026 Paper I Tentative Answer Key Jaari', 'ANSWER KEY'))
        print(f'wrote {out_path}')
    else:
        main()
