#!/usr/bin/env python3
"""Content and link checks for the /answers/ pages. Build-time only; not used by server.mjs.

Run from the repo root:  python3 scripts/check_answers.py
Exit code 0 = all checks pass, 1 = at least one failure (each one is printed).
"""
import glob, html, json, os, re, sys
from urllib.parse import urlparse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'src'))
import answers_content as C          # noqa: E402
import build_answers as B            # noqa: E402  (constants only; building runs under __main__)

SITE = 'https://realquickfunds.com'
PRICING_SLUGS = {p['slug'] for p in C.PAGES if p.get('pricing')}
LEGAL_SLUGS = {p['slug'] for p in C.PAGES if p.get('legal')}
ALT_SLUGS = {p['slug'] for p in C.PAGES if p.get('alts')}
EXPECTED_PRICING = {'how-much-does-transactional-funding-cost', 'seller-carry-back-terms-rates-down-payment',
                    'gator-lender-risks-costs-and-cheaper-emd'}
EXPECTED_ALTS = {'best-transactional-funding-company', 'find-a-double-close-lender', 'who-funds-seller-carry-back-deals',
                 'who-funds-stack-method-deals', 'where-to-get-emd-funding', 'find-a-gator-lender-for-emd'}
EXPECTED_LEGAL = {'is-double-closing-legal', 'double-close-risks', 'is-seller-carry-back-risky-for-sellers',
                  'is-buying-subject-to-legal', 'get-earnest-money-back-if-deal-falls-through', 'is-the-stack-method-risky',
                  'is-the-gator-method-legit', 'gator-method-course-cost', 'gator-lending-contract'}

FORBIDDEN = [
    (r'\bindependent', 'independent'), (r'\bunbiased', 'unbiased'), (r'sponsor', 'sponsor (outside the Morby disclaimer)'),
    (r'ifundwise', 'iFundWise'), (r'\bofficial', 'official'), (r'\bapproved\b', 'approved'), (r'\bcertified', 'certified'),
    (r'as taught by', 'as taught by'), (r'partner', 'partner'), (r'\bsubto\b', 'SubTo'), (r'summit\s*rei', 'Summit REI'),
    (r'hard[\s-]*money', 'hard money'), (r'\bdscr\b', 'DSCR'), (r'same[\s-]*day', 'same day'), (r'\bfast', 'fast'),
    (r'50\s*states', '50 states'), (r'guarant', 'guarantee'), (r'\bour picks?\b', 'our picks'), (r'\btop\s*5\b', 'top 5'),
    (r'owned by', 'owned by'), (r'\bpermanent', 'permanent'), (r'\$\s*100\s*m', '$100M'), (r'\$\s*40\s*m', '$40M'),
    (r'all-in', 'all-in'), (r'\bgator (funding|lender|lending) (program|partner)', 'gator branding'),
]
PROPER_NAME_OK = ['Sure Flow Capital Partners']
COMPETITORS = ['WholesaleDoubleClose', 'Coastal Capital', 'Top Shelf', 'Tidal Loans', 'Sure Flow', 'JJ Creative',
               'Levine Capital', 'TXF Hub', 'txfhub', 'Sling Funding', 'EMD DC', 'emddc', 'Sequent', 'Y2 Lending',
               'Best Transactional Funding']
# Percentages that are deal-structure facts (not fees) and may appear on any page.
STRUCTURE_PCT = [r'100%', r'35 to 40%', r'about 30%', r'20 to 30%']
APPROVED_PRICE = [r'1% of the amount we fund', r'\$1 million', r'2\.5%', r'\$1,000 to \$500,000',
                  r'1% up to \$1M \(minimum \$1,000\)', r'\$1M to \$50M', r'\(minimum \$2,500\)']

errors = []
def fail(where, msg):
    errors.append('%s: %s' % (where, msg))

def visible(h):
    """Text a reader or crawler sees: tags stripped, style/JS removed, JSON-LD and meta content kept."""
    ld = ' '.join(re.findall(r'<script type="application/ld\+json">(.*?)</script>', h, re.S))
    metas = ' '.join(re.findall(r'<meta [^>]*content="([^"]*)"', h))
    t = re.sub(r'<style>.*?</style>|<script.*?</script>|<!--.*?-->', ' ', h, flags=re.S)
    t = re.sub(r'<[^>]+>', ' ', t)
    return html.unescape(' '.join([t, ld, html.unescape(metas)]))

def check_links(path, h, where):
    base = os.path.dirname(path)
    for href in re.findall(r'href="([^"]+)"', h):
        if href.startswith(('http://', 'https://', 'mailto:', '#')):
            if re.search(r'realquickfunds\.com/(hml|dscr|morby-method)\b', href):
                fail(where, 'links a banned page %s' % href)
            if 'ifundwise' in href.lower():
                fail(where, 'links iFundWise')
            continue
        path_part = href.split('#')[0]
        # Root-absolute hrefs (including /#types) resolve from the site root.
        if path_part.startswith('/'):
            target = ROOT if path_part == '/' else os.path.normpath(os.path.join(ROOT, path_part.lstrip('/')))
        else:
            target = os.path.normpath(os.path.join(base, path_part))
        rel = os.path.relpath(target, ROOT)
        if re.match(r'(hml|dscr|morby-method)(/|$)', rel):
            fail(where, 'links a banned page %s' % href)
        if not (os.path.isfile(target) or os.path.isfile(os.path.join(target, 'index.html'))):
            fail(where, 'internal link does not resolve: %s' % href)

def check_common(path, h, where, legal, slug):
    nostyle = re.sub(r'<style>.*?</style>|<script>.*?</script>', ' ', h, flags=re.S)
    if '{{' in nostyle or re.search(r'[A-Z_]\s*\}\}', nostyle):
        fail(where, 'template token {{ }} left in output')
    if 'Updated December 11, 2026' not in h:
        fail(where, 'missing "Updated December 11, 2026"')
    if '<table' in h.lower():
        fail(where, 'contains a table')
    canon = re.findall(r'<link rel="canonical" href="([^"]+)"', h)
    want = SITE + '/answers/' + (slug + '/' if slug else '')
    if canon != [want]:
        fail(where, 'canonical %s != %s' % (canon, want))
    og = re.findall(r'<meta property="og:url" content="([^"]+)"', h)
    if og != [want]:
        fail(where, 'og:url %s != %s' % (og, want))
    if 'G-GBE4HBBJPZ' not in h:
        fail(where, 'missing the site analytics tag')
    lds = []
    for raw in re.findall(r'<script type="application/ld\+json">(.*?)</script>', h, re.S):
        try:
            lds.append(json.loads(raw))
        except ValueError as e:
            fail(where, 'JSON-LD does not parse: %s' % e)
    types = [x.get('@type') for x in lds]
    if 'BreadcrumbList' not in types:
        fail(where, 'missing BreadcrumbList JSON-LD')
    # forbidden words
    t = visible(h).replace(C.MORBY_DISCLAIMER, ' ')
    for ok in PROPER_NAME_OK:
        t = t.replace(ok, ' ')
    for pat, label in FORBIDDEN:
        m = re.search(pat, t, re.I)
        if m:
            fail(where, 'forbidden wording "%s": ...%s...' % (label, t[max(0, m.start() - 50):m.end() + 50].strip()))
    # spellings (visible text only, not URLs)
    t_nourl = re.sub(r'https?://\S+', ' ', t)
    for pat, label in [(r'\bdouble[ -]clos', 'write "Double Close"'), (r'\b[Ss]eller [Cc]arry ?back|\bseller carry-back|\b[Ss]eller [Cc]arryback',
                                                                     'write "Seller Carry-back"'), (r'\bemd\b|\bEmd\b', 'write "EMD"')]:
        m = re.search(pat, t_nourl)
        if m:
            fail(where, '%s: ...%s...' % (label, t_nourl[max(0, m.start() - 40):m.end() + 40].strip()))
    # Morby rules
    title = re.search(r'<title>(.*?)</title>', h, re.S).group(1)
    h1 = re.search(r'<h1>(.*?)</h1>', h, re.S).group(1)
    if re.search(r'morby', title + h1, re.I):
        fail(where, 'Morby in title or H1')
    for txt in re.findall(r'<a [^>]*>(.*?)</a>', h, re.S):
        if re.search(r'morby', txt, re.I):
            fail(where, 'Morby in link text: %s' % txt)
    if slug and 'morby' in slug:
        fail(where, 'Morby in slug')
    if re.search(r'Morby|Gator Method', visible(h)) and C.MORBY_DISCLAIMER not in h:
        fail(where, 'mentions Morby or the Gator Method without the disclaimer')
    if re.search(r'Pace Morby\b[^.]*\b(partner|approved|endorse|official)', t, re.I):
        fail(where, 'implies a Pace Morby connection')
    # legal flags
    if legal and 'data-needs-legal-review="true"' not in h:
        fail(where, 'legal page missing data-needs-legal-review')
    if 'NEEDS LEGAL REVIEW' in h:
        fail(where, 'NEEDS LEGAL REVIEW comment left in page')
    if legal and C.LEGAL_LINE not in h:
        fail(where, 'legal page missing the not-legal-advice line')
    if not legal and 'data-needs-legal-review' in h:
        fail(where, 'non-legal page carries the legal flag')
    check_links(path, h, where)
    return lds, t, h1, title

def check_page(p):
    slug = p['slug']
    path = os.path.join(ROOT, 'answers', slug, 'index.html')
    where = 'answers/%s' % slug
    if not os.path.isfile(path):
        fail(where, 'page missing')
        return
    h = open(path, encoding='utf-8').read()
    lds, t, h1, title = check_common(path, h, where, p.get('legal'), slug)
    if html.unescape(h1) != p['q']:
        fail(where, 'H1 differs from the question')
    lead = re.search(r'<p class="sub answer" id="answer">(.*?)</p>', h, re.S)
    lead = html.unescape(lead.group(1)) if lead else ''
    if lead != p['answer']:
        fail(where, 'lead answer missing at the top')
    n_sent = len(re.findall(r'[.?!](\s|$)', lead))
    if not 2 <= n_sent <= 4:
        fail(where, 'lead answer has %d sentences (want 2-4)' % n_sent)
    desc = re.findall(r'<meta name="description" content="([^"]*)"', h)
    ogd = re.findall(r'<meta property="og:description" content="([^"]*)"', h)
    twd = re.findall(r'<meta name="twitter:description" content="([^"]*)"', h)
    want_desc = p.get('meta') or lead
    if [html.unescape(x) for x in desc] != [want_desc] or [html.unescape(x) for x in ogd] != [want_desc] or [html.unescape(x) for x in twd] != [want_desc]:
        fail(where, 'meta/og/twitter description does not match the %s' % ('short meta field' if p.get('meta') else 'lead answer'))
    if p.get('meta') and len(p['meta']) > 160:
        fail(where, 'short meta field is %d characters (want <=160)' % len(p['meta']))
    if desc and len(html.unescape(desc[0])) > 160:
        fail(where, 'meta description is %d characters (want <=160)' % len(html.unescape(desc[0])))
    faq = [x for x in lds if x.get('@type') == 'FAQPage']
    if len(faq) != 1:
        fail(where, 'need exactly one FAQPage JSON-LD')
    else:
        f = faq[0]
        q = f['mainEntity'][0]
        if q.get('name') != p['q'] or q['acceptedAnswer'].get('text') != lead:
            fail(where, 'FAQPage question/answer does not match H1/lead')
        if f.get('dateModified') != '2026-12-11':
            fail(where, 'dateModified is not 2026-12-11')
    # CTAs
    if B.APPLY_LABEL not in h or 'apply/"' not in h:
        fail(where, 'missing the Submit a deal CTA')
    if slug not in PRICING_SLUGS:
        for c in (B.FUNDING_BOX_URL, B.FUNDING_HUB_URL, B.FUNDING_BOX_LABEL, B.FUNDING_HUB_LABEL):
            if c not in h:
                fail(where, 'missing Funding Box/Hub CTA: %s' % c)
    # pricing figures
    tp = t
    for pat in STRUCTURE_PCT:
        tp = re.sub(pat, ' ', tp)
    if slug in PRICING_SLUGS:
        for pat in APPROVED_PRICE:
            tp = re.sub(pat, ' ', tp)
    m = re.search(r'\$\s?\d|\d\s?%|\bper ?cent\b|\bmillion\b|\bminimum fee|\bbps\b|basis points', tp, re.I)
    if m:
        fail(where, 'pricing/number not allowed here: ...%s...' % tp[max(0, m.start() - 50):m.end() + 50].strip())
    if p['topic'] == 'seller-carryback' and 'calculators/stack/' not in h:
        fail(where, 'Seller Carry-back/Stack page missing the Stack calculator link')
    # competitors
    found = [c for c in COMPETITORS if c in t]   # case-sensitive: "best transactional funding" is a phrase, "Best Transactional Funding" a company
    if slug in ALT_SLUGS:
        if not found:
            fail(where, 'allowed comparison page shows no alternatives')
        first_comp = min(t.find(c) for c in found)
        if t.find('Real Quick Funds') > first_comp:
            fail(where, 'a competitor appears before Real Quick Funds')
        for a in re.findall(r'<a [^>]*href="https?://(?!(?:www\.)?skool\.com|realquickfunds\.com|meetings-na2\.hubspot\.com)[^"]*"[^>]*>', h):
            if 'rel="nofollow noopener"' not in a:
                fail(where, 'external competitor link without rel="nofollow noopener": %s' % a)
        if 'TXF Hub' in t and 'TXF Hub</a>: Affiliated with Real Quick Funds' not in h:
            fail(where, 'TXF Hub not described as affiliated with Real Quick Funds')
    elif found:
        fail(where, 'competitor names on a page that may not show them: %s' % found)

def check_index():
    path = os.path.join(ROOT, 'answers', 'index.html')
    where = 'answers/ (index)'
    h = open(path, encoding='utf-8').read()
    lds, t, h1, title = check_common(path, h, where, False, None)
    for p in C.PAGES:
        if 'answers/%s/"' % p['slug'] not in h and 'href="%s/"' % p['slug'] not in h:
            fail(where, 'index does not link %s' % p['slug'])
    for c in (B.FUNDING_BOX_URL, B.FUNDING_HUB_URL, B.APPLY_LABEL):
        if c not in h:
            fail(where, 'missing CTA %s' % c)
    if re.search(r'\$\s?\d|\d\s?%', t):
        fail(where, 'pricing figure on index')
    if any(c in t for c in COMPETITORS):
        fail(where, 'competitor name on index')
    desc = re.findall(r'<meta name="description" content="([^"]*)"', h)
    if [html.unescape(x) for x in desc] != [B.INDEX_DESC]:
        fail(where, 'index meta description does not match INDEX_DESC')
    if desc and len(html.unescape(desc[0])) > 160:
        fail(where, 'index meta description is %d characters (want <=160)' % len(html.unescape(desc[0])))

def check_site_files():
    urls = [SITE + '/answers/'] + [SITE + '/answers/%s/' % p['slug'] for p in C.PAGES]
    sm = open(os.path.join(ROOT, 'sitemap.xml'), encoding='utf-8').read()
    for u in urls:
        if sm.count('<loc>%s</loc>' % u) != 1:
            fail('sitemap.xml', 'missing or duplicated %s' % u)
    blocks = re.findall(r'<url>(.*?)</url>', sm, re.S)
    if not blocks:
        fail('sitemap.xml', 'no url entries')
    for block in blocks:
        loc = re.search(r'<loc>([^<]+)</loc>', block)
        lastmod = re.search(r'<lastmod>([^<]+)</lastmod>', block)
        if not lastmod:
            fail('sitemap.xml', 'missing lastmod for %s' % (loc.group(1) if loc else block.strip()))
        elif not re.fullmatch(r'\d{4}-\d{2}-\d{2}', lastmod.group(1)):
            fail('sitemap.xml', 'bad lastmod %s' % lastmod.group(1))
    for gone in ('what-is-stack-funding', 'what-is-a-stack-deal',
                 'how-the-stack-method-works-from-funding-to-closing', 'is-gator-lending-a-real-thing'):
        if '/answers/%s/' % gone in sm:
            fail('sitemap.xml', 'still lists merged page %s' % gone)
    for fn in ('llms.txt', 'llms-full.txt'):
        txt = open(os.path.join(ROOT, fn), encoding='utf-8').read()
        sec = re.search(r'\n## Questions and answers\n(.*?)(?=\n## |\Z)', txt, re.S)
        if not sec:
            fail(fn, 'missing "Questions and answers" section')
            continue
        s = sec.group(1)
        for u in urls:
            if u not in s:
                fail(fn, 'section does not list %s' % u)
        if C.MORBY_DISCLAIMER not in s:
            fail(fn, 'section mentions Morby/Gator Method without the disclaimer')
        sp = s.replace(C.MORBY_DISCLAIMER, ' ')
        for pat, label in FORBIDDEN:
            if re.search(pat, sp, re.I):
                fail(fn, 'forbidden wording in section: %s' % label)
        for c in COMPETITORS:
            if c in sp:
                fail(fn, 'competitor name in section: %s' % c)
        if fn == 'llms-full.txt':
            for p in C.PAGES:
                if p['answer'] not in s:
                    fail(fn, 'full answer missing for %s' % p['slug'])

def main():
    if len(C.PAGES) != 43:
        fail('content', 'expected 43 pages, found %d' % len(C.PAGES))
    if len(B.INDEX_DESC) > 160:
        fail('content', 'INDEX_DESC is %d characters (want <=160)' % len(B.INDEX_DESC))
    for p in C.PAGES:
        if not p.get('meta'):
            fail('content', 'missing short meta field for %s' % p['slug'])
        elif len(p['meta']) > 160:
            fail('content', 'meta for %s is %d characters (want <=160)' % (p['slug'], len(p['meta'])))
    if PRICING_SLUGS != EXPECTED_PRICING:
        fail('content', 'pricing pages differ from the approved set: %s' % sorted(PRICING_SLUGS ^ EXPECTED_PRICING))
    if ALT_SLUGS != EXPECTED_ALTS:
        fail('content', 'comparison pages differ from the allowed six: %s' % sorted(ALT_SLUGS ^ EXPECTED_ALTS))
    if LEGAL_SLUGS != EXPECTED_LEGAL:
        fail('content', 'legal pages differ from the list: %s' % sorted(LEGAL_SLUGS ^ EXPECTED_LEGAL))
    on_disk = {os.path.basename(os.path.dirname(f)) for f in glob.glob(os.path.join(ROOT, 'answers', '*', 'index.html'))}
    extra = on_disk - {p['slug'] for p in C.PAGES}
    if extra:
        fail('answers/', 'unexpected pages: %s' % sorted(extra))
    for p in C.PAGES:
        check_page(p)
    check_index()
    check_site_files()
    n = len(C.PAGES) + 1
    if errors:
        print('\n'.join(errors))
        print('\nFAIL: %d problem(s) across %d pages' % (len(errors), n))
        sys.exit(1)
    print('PASS: %d answers pages + index, sitemap, llms.txt, llms-full.txt' % (n - 1))

if __name__ == '__main__':
    main()
