#!/usr/bin/env python3
"""Build the /answers/ Q&A pages (43 answers + index) in the site's existing design.

Run from the repo root:  python3 src/build_answers.py
Then check:              python3 scripts/check_answers.py

Writes only answers/**/index.html and adds an idempotent "Questions and answers"
section to sitemap.xml, llms.txt and llms-full.txt. It does not touch any other page.

Design pieces are taken from the live site, not copied by hand:
  - CSS and footer come from index.html (same as src/build_pages.py)
  - NAV and EXTRA_CSS come from src/build_pages.py
  - mobile-nav script comes from index.html's main script
Answers pages differ from the product pages in three small ways, on purpose:
  - the nav "Get Funded" button links to /apply/ instead of opening the funding-type modal
  - the footer drops the Hard Money / DSCR links and the "all 50 states" line
  - the footer Company column adds "Common questions"
Content lives in src/answers_content.py. Rules for that content (Real Quick Funds voice,
pricing only on cost pages, competitors only on six pages, Morby disclaimer, legal flags)
are enforced by scripts/check_answers.py.
"""
import html, json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'src'))
import answers_content as C  # noqa: E402

# ---- CTA constants (single source of truth) ----
FUNDING_BOX_URL = 'https://www.skool.com/fundinghub/classroom/12003a22?md=2b9416f5ae3f493a8e5dbc1c003381c2'
FUNDING_HUB_URL = 'https://www.skool.com/fundinghub'
FUNDING_BOX_LABEL = 'See the Funding Box in the Funding Hub'
FUNDING_HUB_LABEL = 'New here? Join the Funding Hub'
APPLY_URL = '/apply/'            # live page verified 2026-12-11 (HTTP 200, funding request form)
APPLY_LABEL = 'Submit a deal'
STACK_CALC_URL = '/calculators/stack/'

SITE_URL = 'https://realquickfunds.com'
OG_IMG = 'https://realquickfunds.com/assets/og-image-v2.png'
BRAND = 'Real Quick Funds'
INDEX_H1 = 'Common questions about Double Close, Seller Carry-back and EMD funding'
INDEX_TITLE = 'Common Questions: Double Close, Seller Carry-back and EMD Funding | Real Quick Funds'
INDEX_DESC = ('Straight answers from Real Quick Funds on Double Close, transactional funding, '
              'Seller Carry-back, Stack deals, EMD funding and gator lending.')
SITEMAP_LASTMOD = '2026-12-27'

def _read(p):
    with open(os.path.join(ROOT, p), encoding='utf-8') as f:
        return f.read()

IDX = _read('index.html')
BP = _read('src/build_pages.py')
CSS = re.search(r'<style>(.*?)</style>', IDX, re.S).group(1).replace("url('assets/", "url('/assets/")
EXTRA_CSS = re.search(r"EXTRA_CSS = '''(.*?)'''", BP, re.S).group(1)
NAV = re.search(r"NAV = '''(.*?)'''", BP, re.S).group(1)
NAV = NAV.replace('<button class="btn" onclick="openModal()">Get Funded ⚡</button>',
                  '<a class="btn" href="/apply/">Get Funded ⚡</a>')
assert 'href="/apply/">Get Funded' in NAV, 'nav pattern changed in build_pages.py'
SCRIPT_MAIN = max(re.findall(r'<script>(.*?)</script>', IDX, re.S), key=len)
NAV_JS = re.search(r'(/\* ---------- mobile nav ---------- \*/.*?)/\* ---------- market rates', SCRIPT_MAIN, re.S).group(1)

FOOTER = re.search(r'(<footer[^>]*>.*?</footer>)', IDX, re.S).group(1)
# index.html paths are relative to the site root; make them root-absolute first
FOOTER = re.sub(r'(href|src)="(?!https?:|mailto:|#|/)', lambda m: m.group(1) + '="/', FOOTER)
for drop in ('<a href="/hml/">Hard Money</a>', '<a href="/dscr/">DSCR</a>',
             '<a href="/calculators/dscr/">DSCR Calculator</a>', 'Funding in all 50 states · '):
    assert drop in FOOTER, 'footer pattern changed: %s' % drop
    FOOTER = FOOTER.replace(drop, '')
if '<a href="/answers/">Common questions</a>' not in FOOTER:
    FOOTER = FOOTER.replace('<a href="/faq/">FAQ</a>', '<a href="/faq/">FAQ</a><a href="/answers/">Common questions</a>')

ANS_CSS = '''
.pagehero .sub.answer{color:#e9e6dd;font-size:18px;line-height:1.6;max-width:780px;margin-top:18px}
.hubnote{margin-top:14px;font-size:14px;color:#b3b1a9}
.hubnote a{color:var(--orange);font-weight:700;text-decoration:none}
.hubnote a:hover{text-decoration:underline}
.ctaband .btn-ghost{background:rgba(255,255,255,.06);color:#fff;border:1px solid rgba(255,255,255,.18);box-shadow:none;margin-left:8px}
.ctaband .btn-ghost:hover{border-color:var(--orange);color:var(--orange)}
.content p a,.content li a{color:var(--orange-d);font-weight:600}
.alts li b{color:var(--ink)}
.upd{margin-top:40px;font-size:14px;color:#9a978d}
.fine{margin-top:12px;font-size:14px;color:#9a978d;font-style:italic;max-width:760px}
.qlist .faqi h3 a{color:var(--ink);text-decoration:none}
.qlist .faqi h3 a:hover{color:var(--orange-d)}
'''

TOPIC = {t['id']: t for t in C.TOPICS}
PAGES = C.PAGES
BY_SLUG = {p['slug']: p for p in PAGES}

def esc(s):
    return html.escape(s, quote=True)

def strip_tags(s):
    return re.sub(r'<[^>]+>', '', s)

def mentions_morby(text):
    return bool(re.search(r'Morby|Gator Method', text))

def page_url(slug=None):
    return SITE_URL + '/answers/' + (slug + '/' if slug else '')

def relativize(h, up):
    h = re.sub(r'(href|src)="/(?!/)', lambda m: '%s="%s' % (m.group(1), up), h)
    h = h.replace("url('/assets/", "url('%sassets/" % up)
    return h

def jsonld(obj):
    return '<script type="application/ld+json">%s</script>' % json.dumps(obj, ensure_ascii=False).replace('</', '<\\/')

def cta_buttons(p):
    """Hero/band buttons. Pricing pages lead with Submit a deal; all others lead with the Funding Box."""
    if p and p.get('pricing'):
        b = '<a class="btn" href="%s">%s</a>' % (APPLY_URL, APPLY_LABEL)
        if p['topic'] == 'seller-carryback':
            b += '<a class="btn btn-ghost" href="%s">Stack Method Calculator</a>' % STACK_CALC_URL
        return b, ''
    b = ('<a class="btn" href="%s" target="_blank" rel="noopener">%s</a>'
         '<a class="btn btn-ghost" href="%s">%s</a>') % (FUNDING_BOX_URL, FUNDING_BOX_LABEL, APPLY_URL, APPLY_LABEL)
    note = ('<p class="hubnote">The Funding Box is in the Funding Hub classroom, which is for members. '
            '<a href="%s" target="_blank" rel="noopener">%s</a></p>') % (FUNDING_HUB_URL, FUNDING_HUB_LABEL)
    return b, note

def shell(path, title, desc, canon, kicker, h1, sub_html, hero_btns, hero_note, body, jsonlds, legal=False):
    body_attr = ' data-needs-legal-review="true"' if legal else ''
    flag = ''
    out = '''<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
%s<!-- Google tag (gtag.js) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=G-GBE4HBBJPZ"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','G-GBE4HBBJPZ');</script>
<title>%s</title>
<meta name="description" content="%s">
<link rel="icon" type="image/png" href="/assets/favicon-32.png">
<link rel="apple-touch-icon" href="/assets/apple-touch-icon.png">
<link rel="canonical" href="%s">
<meta property="og:type" content="website"><meta property="og:site_name" content="RealQuick Funds"><meta property="og:title" content="%s"><meta property="og:description" content="%s"><meta property="og:url" content="%s"><meta property="og:image" content="%s"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:type" content="image/png"><meta property="og:image:alt" content="RealQuick Funds logo with the headline Get funded. Real quick.">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="%s"><meta name="twitter:description" content="%s"><meta name="twitter:image" content="%s"><meta name="twitter:image:alt" content="RealQuick Funds logo with the headline Get funded. Real quick.">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@500;600;700;800&family=Inter:wght@400;500;600;700&family=IBM+Plex+Mono:wght@500;600&display=swap" rel="stylesheet">
%s
<style>%s%s%s</style>
</head>
<body%s>
%s<div class="aurora"><div class="a2"></div></div>
<main>
%s
<header class="pagehero"><div class="wrap">
  <div class="k" style="color:var(--orange)">%s</div>
  <h1>%s</h1>
  %s
  <div class="hero-ctas" style="margin-top:26px">%s</div>
  %s
</div></header>
<div class="content"><div class="wrap">
%s
</div></div>
%s
</main>
<script>%s</script>
</body>
</html>
''' % (flag, esc(title), esc(desc), canon, esc(title), esc(desc), canon, OG_IMG, esc(title), esc(desc), OG_IMG,
       '\n'.join(jsonlds), CSS, EXTRA_CSS, ANS_CSS, body_attr, flag, NAV, kicker, esc(h1), sub_html,
       hero_btns, hero_note, body, FOOTER, NAV_JS)
    depth = path.count('/') + 1
    out = relativize(out, '../' * depth)
    full = os.path.join(ROOT, path)
    os.makedirs(full, exist_ok=True)
    with open(os.path.join(full, 'index.html'), 'w', encoding='utf-8') as f:
        f.write(out)

def breadcrumb(items):
    return {'@context': 'https://schema.org', '@type': 'BreadcrumbList',
            'itemListElement': [{'@type': 'ListItem', 'position': i + 1, 'name': n, 'item': u}
                                for i, (n, u) in enumerate(items)]}

def band(p):
    btns, note = cta_buttons(p)
    if p and p.get('pricing'):
        txt = 'Submit your deal and we will review it. Your exact terms come in writing before anything funds.'
    else:
        txt = ('See how we fund deals in the Funding Box, inside the Funding Hub classroom Start Here section, '
               'or submit your deal and we will review it.')
    return '<div class="ctaband"><h2>Have a deal to fund?</h2>\n<p>%s</p>\n%s%s</div>' % (txt, btns, note)

def fine_print(text_all, legal):
    out = '<p class="upd">Updated %s</p>\n' % C.UPDATED
    if mentions_morby(text_all):
        out += '<p class="fine">%s</p>\n' % C.MORBY_DISCLAIMER
    if not legal:
        out += ('<p class="fine">Nothing on this website is legal advice. It reflects our opinions and our experience. '
                'For legal questions, consult your own counsel.</p>\n')
    return out

def build_page(p):
    t = TOPIC[p['topic']]
    parts = ['<h2>More detail</h2>']
    parts += ['<p>%s</p>' % b for b in p['body']]
    if p.get('steps'):
        parts.append('<h2>Step by step</h2>')
        parts.append('<div class="steps">' + ''.join('<div class="step"><b>%02d</b><span>%s</span></div>' % (i + 1, s)
                                                     for i, s in enumerate(p['steps'])) + '</div>')
    if p.get('legal'):
        parts.append('<p class="fine" style="font-size:16px">%s</p>' % C.LEGAL_LINE)
    parts.append('<h2>How Real Quick Funds does it</h2>')
    parts += ['<p>%s</p>' % r for r in (p.get('rqf') or C.RQF[p['topic']])]
    if p.get('alts'):
        k = p['alts']
        parts.append('<h2>Other options</h2>')
        parts.append('<p>%s</p>' % C.ALT_INTRO[k])
        items = ['<li><b>%s</b></li>' % C.ALT_RQF_LINE[k]]
        items += ['<li><a href="%s" target="_blank" rel="nofollow noopener">%s</a>: %s</li>' % (u, esc(n), d)
                  for n, u, d in C.ALTS[k]]
        parts.append('<ul class="alts">%s</ul>' % ''.join(items))
    rel = [x for x in PAGES if x['topic'] == p['topic'] and x['slug'] != p['slug']][:5]
    parts.append('<h2>Related questions</h2>')
    parts.append('<ul>%s<li><a href="/answers/">All common questions</a></li></ul>' %
                 ''.join('<li><a href="/answers/%s/">%s</a></li>' % (x['slug'], esc(x['q'])) for x in rel))
    parts.append(band(p))
    parts.append(fine_print(strip_tags(' '.join(parts)) + ' ' + p['q'] + ' ' + p['answer'], p.get('legal')))
    body = '\n'.join(parts)

    canon = page_url(p['slug'])
    faq = {'@context': 'https://schema.org', '@type': 'FAQPage', 'url': canon,
           'dateModified': C.UPDATED_ISO,
           'mainEntity': [{'@type': 'Question', 'name': p['q'],
                           'acceptedAnswer': {'@type': 'Answer', 'text': p['answer']}}]}
    bc = breadcrumb([('Home', SITE_URL + '/'), ('Common questions', page_url()), (p['q'], canon)])
    btns, note = cta_buttons(p)
    shell('answers/' + p['slug'], '%s | %s' % (p['q'], BRAND), p.get('meta') or p['answer'], canon,
          'Common questions &middot; %s' % t['label'], p['q'],
          '<p class="sub answer" id="answer">%s</p>' % esc(p['answer']), btns, note, body,
          [jsonld(faq), jsonld(bc)], legal=p.get('legal', False))

def build_index():
    parts = []
    for t in C.TOPICS:
        parts.append('<h2>%s</h2>' % t['h2'])
        parts.append('<div class="qlist">' + ''.join(
            '<div class="faqi"><h3><a href="/answers/%s/">%s</a></h3><p>%s</p></div>' %
            (p['slug'], esc(p['q']), esc(first_sentence(p['answer'])))
            for p in PAGES if p['topic'] == t['id']) + '</div>')
    parts.append(band(None))
    all_text = ' '.join(p['q'] + ' ' + first_sentence(p['answer']) for p in PAGES)
    parts.append(fine_print(all_text, False))
    canon = page_url()
    coll = {'@context': 'https://schema.org', '@type': 'CollectionPage', 'name': INDEX_H1, 'url': canon,
            'dateModified': C.UPDATED_ISO, 'description': INDEX_DESC,
            'hasPart': [{'@type': 'FAQPage', 'name': p['q'], 'url': page_url(p['slug'])} for p in PAGES]}
    bc = breadcrumb([('Home', SITE_URL + '/'), ('Common questions', canon)])
    btns, note = cta_buttons(None)
    shell('answers', INDEX_TITLE, INDEX_DESC, canon, 'Common questions', INDEX_H1,
          '<p class="sub" style="max-width:640px">Straight answers from Real Quick Funds on Double Close and transactional funding, Seller Carry-back and Stack deals, EMD funding and gator lending.</p>',
          btns, note, '\n'.join(parts), [jsonld(coll), jsonld(bc)])

def first_sentence(s):
    """First sentence of a lead; takes two when the first is too short to stand alone ("Sometimes.")."""
    sents = re.findall(r'.+?[.?!](?=\s|$)', s)
    if not sents:
        return s
    out = sents[0].strip()
    if len(out.split()) < 7 and len(sents) > 1:
        out += ' ' + sents[1].strip()
    return out

# ---- sitemap / llms sections (idempotent) ----
def sitemap_entry(loc):
    return '  <url><loc>%s</loc><lastmod>%s</lastmod></url>\n' % (loc, SITEMAP_LASTMOD)

def update_sitemap():
    path = os.path.join(ROOT, 'sitemap.xml')
    sm = _read('sitemap.xml')
    sm = re.sub(r'  <url><loc>https://realquickfunds\.com/answers/[^<]*</loc>(?:<lastmod>[^<]*</lastmod>)?</url>\n', '', sm)
    sm = re.sub(r'<url><loc>([^<]+)</loc></url>',
                lambda m: '<url><loc>%s</loc><lastmod>%s</lastmod></url>' % (m.group(1), SITEMAP_LASTMOD), sm)
    sm = re.sub(r'<lastmod>[^<]*</lastmod>', '<lastmod>%s</lastmod>' % SITEMAP_LASTMOD, sm)
    lines = [sitemap_entry(page_url())] + [sitemap_entry(page_url(p['slug'])) for p in PAGES]
    sm = sm.replace('</urlset>', ''.join(lines) + '</urlset>')
    with open(path, 'w', encoding='utf-8') as f:
        f.write(sm)

def _replace_section(text, header, section, before=None):
    pat = re.compile(r'\n%s\n.*?(?=\n## |\Z)' % re.escape(header), re.S)
    if pat.search(text):
        return pat.sub(lambda m: '\n' + section.rstrip('\n') + '\n', text)
    if before and before in text:
        return text.replace('\n' + before, '\n' + section.rstrip('\n') + '\n\n' + before, 1)
    return text.rstrip('\n') + '\n\n' + section.rstrip('\n') + '\n'

def update_llms():
    h = '## Questions and answers'
    s = [h, 'Straight answers from Real Quick Funds to common investor questions. Index: %s' % page_url(), '']
    for t in C.TOPICS:
        s.append('### %s' % t['h2'])
        s += ['- [%s](%s): %s' % (p['q'], page_url(p['slug']), first_sentence(p['answer'])) for p in PAGES if p['topic'] == t['id']]
        s.append('')
    s.append(C.MORBY_DISCLAIMER)
    txt = _read('llms.txt')
    txt = _replace_section(txt, h, '\n'.join(s) + '\n', before='## Optional')
    with open(os.path.join(ROOT, 'llms.txt'), 'w', encoding='utf-8') as f:
        f.write(txt)

    s = [h, 'Updated %s. Index: %s' % (C.UPDATED, page_url()), '']
    for t in C.TOPICS:
        s.append('### %s' % t['h2'])
        s.append('')
        for p in PAGES:
            if p['topic'] != t['id']:
                continue
            s += ['**%s**' % p['q'], page_url(p['slug']), p['answer'], '']
    s.append(C.MORBY_DISCLAIMER)
    full = _read('llms-full.txt')
    full = _replace_section(full, h, '\n'.join(s) + '\n', before='## Contact and legal')
    with open(os.path.join(ROOT, 'llms-full.txt'), 'w', encoding='utf-8') as f:
        f.write(full)

if __name__ == '__main__':
    assert len(PAGES) == 43, len(PAGES)
    assert len(BY_SLUG) == 43, 'duplicate slugs'
    assert len(INDEX_DESC) <= 160, len(INDEX_DESC)
    for p in PAGES:
        meta = p.get('meta') or ''
        assert meta and len(meta) <= 160, (p['slug'], len(meta))
    for p in PAGES:
        build_page(p)
    build_index()
    update_sitemap()
    update_llms()
    print('built answers/ index + %d pages; sitemap and llms sections updated' % len(PAGES))
