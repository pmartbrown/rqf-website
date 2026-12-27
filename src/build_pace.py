#!/usr/bin/env python3
"""Builds /pace/index.html and /pace/thanks/index.html from
the double-close page CSS/fonts shell, with a logo-only nav and slim footer.
Run from the repo root: python3 src/build_pace.py

Copy is Playbook-first (Paul approved): /pace/ leads with the free Transactional Funding
Playbook, and live Tuesday/Thursday calls are a secondary Funding Hub bonus.
v6 hero (12/2): Paul's playbook-spread image.
The instant email is still off, so these pages do not promise a welcome email."""
import os
import re
from datetime import datetime, timedelta
from urllib.parse import quote

# ---------------------------------------------------------------- settings
CALL_TIME_MT = '6:00 PM MT'          # start time, Mountain. Set to 'TBD' to hide the time everywhere.
CALL_DATE = (2026, 12, 8)            # Tuesday, Dec 8, 2026
CALL_MINUTES = 60
PACE_CALL_LINK = 'https://meet.google.com/utv-sqhb-rbj'
CALL_TITLE = 'Echo Funding Training (Real Quick Funds)'
CALL_DETAILS = ('We\'ll walk through real Echo deals live: how the deal is set up, '
                'where the cash comes from and how everyone gets paid. Join: ' + PACE_CALL_LINK)
PDF_URL = '/pace/transactional-funding-playbook.pdf?v=5'
SPREAD_WIDTHS = (360, 560, 840, 1120)   # pace/playbook-spread-<w>.avif/.webp, built by src/build_pace_spread.py
SPREAD_V = 1                             # bump when the spread images change
SPREAD_SIZES = '(max-width:560px) 50vw, (max-width:900px) 230px, 520px'
BOOK_URL = f'/pace/playbook-spread-560.webp?v={SPREAD_V}'
BOOK_ALT = ('The Transactional Funding Playbook from Real Quick Funds: the cover with inside pages '
            'fanned out behind it, covering EMD Funding, Double Closes, Stack Method Funding and Echo Deals')

# ---------------------------------------------------------------- call time, derived from the settings
_day = datetime(*CALL_DATE)
CALL_DAY = f'{_day:%A}, {_day:%B} {_day.day}'                   # Tuesday, December 8
CALL_DAY_SHORT = f'{_day:%b} {_day.day}'                          # Dec 8
CALL_DAY_TH = f'{_day:%b} {_day.day}' + ('th' if 10 <= _day.day % 100 <= 20 else {1: 'st', 2: 'nd', 3: 'rd'}.get(_day.day % 10, 'th'))  # Dec 8th
TIME_SET = CALL_TIME_MT.strip().upper() != 'TBD'
if TIME_SET:
    _m = re.fullmatch(r'(\d{1,2}):(\d{2}) ([AP]M) MT', CALL_TIME_MT.strip())
    assert _m, 'CALL_TIME_MT must look like "6:00 PM MT" or be "TBD"'
    _h = int(_m.group(1)) % 12 + (12 if _m.group(3) == 'PM' else 0)
    _start_mt = _day.replace(hour=_h, minute=int(_m.group(2)))
    _end_mt = _start_mt + timedelta(minutes=CALL_MINUTES)
    _MT_UTC = 7 if not (3 <= _day.month <= 11) else 6               # MST in Dec; MDT Mar-Nov (rough, fine for this page)

    def _clock(t):
        return f'{t.hour % 12 or 12}:{t:%M} {"AM" if t.hour < 12 else "PM"}'
    _zones = ', '.join(f'{_clock(_start_mt + timedelta(hours=d))} {z}' for d, z in ((2, 'ET'), (1, 'CT'), (-1, 'PT')))
    CALL_TIME_LINE = f'{CALL_TIME_MT} ({_zones})'                       # 6:00 PM MT (8:00 PM ET, 7:00 PM CT, 5:00 PM PT)
    CALL_WHEN = f'{CALL_DAY} at {CALL_TIME_LINE}, until {_clock(_end_mt)} MT'
    CALL_START_UTC = f'{_start_mt + timedelta(hours=_MT_UTC):%Y%m%dT%H%M%SZ}'
    CALL_END_UTC = f'{_end_mt + timedelta(hours=_MT_UTC):%Y%m%dT%H%M%SZ}'

    def _short(t):                                                      # 8 PM, or 8:30 PM
        return f'{t.hour % 12 or 12}' + (f':{t:%M}' if t.minute else '') + (' AM' if t.hour < 12 else ' PM')
    CALL_ZONES_SHORT = ' · '.join(f'{_short(_start_mt + timedelta(hours=d))} {z}' for d, z in ((2, 'ET'), (1, 'CT'), (-1, 'PT')))
else:
    CALL_TIME_LINE = ''
    CALL_WHEN = CALL_DAY
    CALL_START_UTC = f'{_day:%Y%m%d}'                                    # all-day until the time is set
    CALL_END_UTC = f'{_day + timedelta(days=1):%Y%m%d}'
def _nb(s):
    return re.sub(r'(\d) ([AP]M) ([MECP]T)', r'\1&nbsp;\2&nbsp;\3', s)


WHEN_HTML = '<b>Bonus: Live funding calls most Tuesdays &amp; Thursdays</b> <span>See upcoming calls in the Funding Hub</span>'
# Phones get a concise 2-line version of the same evergreen schedule.
WHEN_SHORT_HTML = '<b>Bonus: Tue &amp; Thu live calls</b><span>See the Funding Hub</span>'
FUNDING_HUB_CALENDAR = 'https://www.skool.com/fundinghub/calendar'

src = open('double-close/index.html').read()
HEAD_START = src[:src.index('<title>')]
STYLE = re.search(r'<style>.*?</style>', src, re.S).group(0)
FONTS = src[src.index('<link rel="preconnect"'):src.index('<style>')]

PACE_CSS = '''<style>
body{background:var(--deep)}
.nav-in{height:64px}.brand img{height:40px}
.pacehero{position:relative;overflow:hidden;padding:18px 0 40px;color:#fff;background:var(--deep)}
.pacehero:before{content:"";position:absolute;width:760px;height:760px;border-radius:50%;background:rgba(254,149,6,.20);filter:blur(120px);top:-320px;right:-160px;pointer-events:none}
.pacehero:after{content:"";position:absolute;width:520px;height:520px;border-radius:50%;background:rgba(255,181,77,.10);filter:blur(100px);bottom:-260px;left:-160px;pointer-events:none}
.pacehero .wrap{position:relative;z-index:1}
.pacehero .grid{display:grid;grid-template-columns:minmax(0,590px) minmax(0,1fr);grid-template-areas:"head book" "sub book" "when book" "form book";grid-template-rows:auto auto auto 1fr;column-gap:64px;align-items:start}
.pacehero .grid>*{min-width:0}
.ph-head{grid-area:head}.ph-sub{grid-area:sub}.ph-when{grid-area:when}.pform{grid-area:form}.bookwrap{grid-area:book}
.eyebrow{display:inline-flex;align-items:center;gap:10px;font-family:var(--mono);font-size:12.5px;font-weight:600;letter-spacing:.2em;text-transform:uppercase;color:var(--orange);margin-bottom:8px}
.eyebrow:before{content:"";width:26px;height:2px;border-radius:2px;background:var(--orange)}
.pacehero h1{color:#fff;font-size:clamp(34px,3.45vw,50px);line-height:1.06;letter-spacing:-.035em}
.pacehero h1 .hl{display:inline-block;margin-top:.10em;background:linear-gradient(100deg,var(--orange),#ffb54d);color:#141311;padding:.02em .26em .06em;border-radius:16px;box-shadow:0 18px 40px -16px rgba(254,149,6,.55);white-space:nowrap}
.ph-sub{margin:10px 0 0;max-width:560px;font-size:18px;line-height:1.45;color:#c9c7c0;font-weight:500}
.ph-when{display:inline-flex;align-items:center;gap:12px;justify-self:start;margin-top:12px;background:var(--orange);color:#141311;border-radius:14px;padding:9px 16px 9px 10px;font-family:var(--disp);font-weight:600;font-size:15px;line-height:1.3;box-shadow:0 16px 36px -18px rgba(254,149,6,.6)}
.ph-when .ic{flex:none;display:grid;place-items:center;width:36px;height:36px;border-radius:10px;background:rgba(20,19,17,.12);color:#141311}
.ph-when b{display:block;color:#141311;font-weight:800;font-size:16px}
.ph-when span{color:#2b1a00}
.ph-when .wshort{display:none}
.bookwrap{position:relative;align-self:center;display:flex;justify-content:center}
.bookwrap:before{content:"";position:absolute;inset:12% 6% 6% 10%;border-radius:50%;background:radial-gradient(closest-side,rgba(254,149,6,.26),rgba(254,149,6,0));filter:blur(14px)}
.bookwrap img{position:relative;display:block;width:100%;max-width:520px;height:auto;filter:drop-shadow(0 28px 34px rgba(0,0,0,.55)) drop-shadow(0 6px 10px rgba(0,0,0,.35))}
.pform{margin-top:12px;background:#fff;border-radius:22px;padding:18px 22px 16px;box-shadow:0 1px 0 rgba(255,255,255,.6) inset,0 40px 90px -30px rgba(0,0,0,.75),0 8px 24px -12px rgba(0,0,0,.4);color:var(--ink)}
.pform .row2{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.pform .fld{margin-bottom:10px}
.pform .fld .inwrap{margin-top:4px;border-radius:11px;background:#fcfbf8;transition:border-color .15s,box-shadow .15s,background .15s}
.pform .fld .inwrap:focus-within{border-color:var(--orange);background:#fff;box-shadow:0 0 0 4px rgba(254,149,6,.16)}
.pform .fld input::placeholder{color:transparent}
.pform .fld input{font-family:'Inter',sans-serif;font-weight:500;font-size:16px;padding:10px 12px}
.pform .q{font-size:11px;letter-spacing:.07em;text-transform:uppercase;color:var(--mut);font-weight:600;margin:2px 0 6px}
.pform .pills{display:grid;grid-template-columns:repeat(2,1fr);gap:10px}
.pform .pills label{display:flex;align-items:center;justify-content:center;text-align:center;border:1.5px solid var(--line);border-radius:11px;padding:8px;font-size:14px;font-weight:600;line-height:1.25;cursor:pointer;min-height:44px;background:#fff;transition:border-color .15s,background .15s}
.pform .pills label:hover{border-color:#e2c48f}
.pform .pills input{position:absolute;opacity:0;pointer-events:none}
.pform .pills label:has(input:checked){border-color:var(--orange);background:#fff5e4;box-shadow:0 0 0 3px rgba(254,149,6,.12)}
.pform .pills label:has(input:focus-visible){outline:2px solid var(--ink);outline-offset:2px}
.dealbox{display:flex;gap:10px;align-items:center;font-size:14.5px;color:#3d3b35;margin:10px 0 0;cursor:pointer;line-height:1.4}
.dealbox input{width:19px;height:19px;accent-color:var(--orange-d);flex:none}
.pform .btn{width:100%;justify-content:center;margin-top:12px;font-size:17px;padding:14px;letter-spacing:-.01em;box-shadow:0 14px 28px -12px rgba(224,127,0,.8)}
.pform .btn:after{content:"\\2192";font-weight:800;transition:transform .18s}
.pform .btn:hover:after{transform:translateX(3px)}
.pform .btn[disabled]{opacity:.6;cursor:wait;transform:none}
.pform .btn[disabled]:after{content:none}
.pform .micro{margin:8px 0 0;font-size:13px;line-height:1.4;text-align:center;color:var(--mut)}
.pform .consent{margin-top:8px}
.consent{font-size:12px;color:var(--mut);line-height:1.5}
.consent a{text-decoration:underline}
.ferr{display:none;background:#fdecec;color:#a02020;border-radius:10px;padding:10px 12px;font-size:14px;margin-bottom:12px}
.ferr.on{display:block}
.hp{position:absolute!important;left:-9999px!important;width:1px;height:1px;overflow:hidden}
.paceinfo{position:relative;background:linear-gradient(180deg,#1d1b18,var(--deep) 75%);border-top:1px solid rgba(255,255,255,.07);padding:64px 0 72px;color:#e9e6de}
.paceinfo .k{color:var(--orange);margin-bottom:10px}
.paceinfo h2{color:#fff;font-size:clamp(26px,3vw,38px);max-width:640px}
.gets{list-style:none;margin:28px 0 0;padding:0;display:grid;grid-template-columns:repeat(3,1fr);gap:18px}
.gets li{background:linear-gradient(180deg,rgba(255,255,255,.055),rgba(255,255,255,.02));border:1px solid rgba(255,255,255,.09);border-radius:20px;padding:24px 22px;box-shadow:0 24px 50px -30px rgba(0,0,0,.8);font-size:16px;line-height:1.5;color:#b9b6ad}
.gets .n{display:grid;place-items:center;width:38px;height:38px;border-radius:12px;background:var(--orange);color:#141311;font-family:var(--disp);font-weight:800;font-size:16px;margin-bottom:14px;box-shadow:0 10px 24px -12px rgba(254,149,6,.7)}
.gets b{display:block;font-family:var(--disp);font-size:18px;color:#fff;margin-bottom:4px;letter-spacing:-.01em}
.gets li.plus{background:transparent;border:1.5px dashed rgba(254,149,6,.4);box-shadow:none}
.gets li.plus .n{background:transparent;border:1.5px solid rgba(254,149,6,.7);color:var(--orange);font-size:22px;box-shadow:none}
.stat{margin-top:22px;font-size:14px;color:#9a978d}
.affil{margin-top:28px;background:rgba(254,149,6,.07);border:1px solid rgba(254,149,6,.35);border-radius:18px;padding:16px 20px;color:#e9e6de;font-size:15px;line-height:1.55}
.affil p{margin:0;color:#d6d3ca;font-size:15px;line-height:1.55}
.affil strong{font-weight:800;color:var(--orange)}
.affil p+p{margin-top:6px;font-size:13.5px;color:#a9a69d}
.content .affil{max-width:760px}
/* thanks hero glow: a soft radial fade that reaches full black inside the header, so no hard edge on any screen */
.pagehero:before{width:auto;height:auto;inset:0;top:0;right:0;border-radius:0;filter:none;background:radial-gradient(ellipse 75% 140% at 88% 0%,rgba(254,149,6,.22),rgba(254,149,6,.09) 38%,rgba(254,149,6,0) 66%)}
.pagehero .eyebrow{margin-bottom:14px}
.pagehero .sub{margin:16px 0 0;max-width:640px}
.tybox{background:linear-gradient(180deg,rgba(255,255,255,.055),rgba(255,255,255,.02));border:1px solid rgba(255,255,255,.09);border-radius:20px;padding:24px;max-width:760px;margin-top:16px;box-shadow:0 24px 50px -30px rgba(0,0,0,.8)}
.tybox h2{margin:0 0 6px!important;color:#fff}
.tybox .btn{margin-top:14px}
.tybox .btn-dark{background:#fff;color:#141311;box-shadow:0 10px 24px -14px rgba(0,0,0,.8)}
.tybox .when{font-weight:600;color:#e9e6de}
.cal{font-size:14px;color:#9a978d;margin-top:12px}
.cal a{text-decoration:underline;color:#e9e6de}
.content .wrap>p{margin-top:18px;color:#9a978d;font-size:15px}
.pfoot{background:var(--deep);border-top:1px solid rgba(255,255,255,.07);color:#9a978d;font-size:13px;padding:32px 0;margin-top:0;line-height:1.6}
.pfoot p{margin:0 0 8px}
.pfoot a{text-decoration:underline}
@media(max-width:1100px){.pacehero .grid{column-gap:36px}}
@media(max-width:900px){
.pacehero{padding:14px 0 32px}
.pacehero .grid{grid-template-columns:minmax(0,1fr) 230px;grid-template-areas:"head head" "sub book" "when book" "form form";grid-template-rows:none;column-gap:20px}
.bookwrap{align-self:center;margin-top:8px}
.ph-when{margin-top:10px}
.pform{margin-top:12px}
.gets{grid-template-columns:1fr;gap:12px}
.paceinfo{padding:44px 0 48px}
}
@media(max-width:560px){
.wrap{padding:0 16px}
.nav-in{height:48px}.brand img{height:32px}
.pacehero{padding:4px 0 22px}
.pacehero:before{width:420px;height:420px;filter:blur(90px);top:-240px;right:-220px;background:rgba(254,149,6,.16)}
.pacehero:after{width:360px;height:360px;bottom:-220px;left:-200px}
.eyebrow{font-size:10px;line-height:1.2;letter-spacing:.18em;margin-bottom:4px}
.eyebrow:before{width:18px}
.pacehero h1{font-size:clamp(25px,7vw,30px);line-height:1.02;letter-spacing:-.03em}
.pacehero h1 .hl{border-radius:11px;padding:.02em .26em .06em;margin-top:.10em}
.pacehero .grid{grid-template-columns:minmax(0,1fr) 40%;grid-template-areas:"head head" "sub book" "when book" "form form";column-gap:10px}
.ph-sub{margin-top:6px;font-size:14.5px;line-height:1.38}
.bookwrap{align-self:start;margin:0 -10px 0 -6px}
.bookwrap:before{inset:8% 0 2% 0}
.bookwrap img{filter:drop-shadow(0 14px 18px rgba(0,0,0,.6)) drop-shadow(0 3px 6px rgba(0,0,0,.4))}
.ph-when{display:block;margin-top:8px;padding:6px 10px;font-size:11.5px;line-height:1.35;border-radius:10px;background:rgba(254,149,6,.1);border:1px solid rgba(254,149,6,.45);box-shadow:none;color:#e9e6de}
.ph-when .ic,.ph-when .wfull{display:none}
.ph-when .wshort{display:block}
.ph-when b{font-size:12.5px;color:var(--orange);white-space:nowrap}
.ph-when span{display:block;color:#c9c7c0;white-space:nowrap}
.pform{margin-top:6px;padding:10px 11px 10px;border-radius:18px}
.pform .row2{gap:8px}
.pform .fld{margin-bottom:6px}
.pform .fld label{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.pform .fld .inwrap{margin-top:0}
.pform .fld input{padding:8.5px 11px}
.pform .fld input::placeholder{color:#8a877f;opacity:1}
.pform .q{margin:0 0 3px;font-size:10px;line-height:1.2}
.pform .pills{gap:8px}
.pform .pills label{font-size:12.5px;line-height:1.2;min-height:38px;padding:4px 6px}
.dealbox{margin-top:6px;font-size:14px;line-height:1.3}
.pform .btn{margin-top:8px;padding:11px;font-size:16.5px}
.pform .micro{margin-top:6px;font-size:12px}
.gets li{padding:20px 18px}
.tybox{padding:20px 18px}.tybox .btn{width:100%;justify-content:center}
}
</style>
'''


def head(title, desc, canonical, up):
    h = HEAD_START.replace('<meta name="viewport"', '<meta name="robots" content="noindex, nofollow">\n<meta name="viewport"')
    return (h + f'<title>{title}</title>\n'
            f'<meta name="description" content="{desc}">\n'
            f'<link rel="icon" type="image/png" href="{up}assets/favicon-32.png">\n'
            f'<link rel="apple-touch-icon" href="{up}assets/apple-touch-icon.png">\n'
            f'<link rel="canonical" href="https://realquickfunds.com{canonical}">\n'
            + FONTS + STYLE + '\n' + PACE_CSS + '</head>\n<body>\n<div class="aurora"><div class="a2"></div></div>\n<main>\n')


def pace_nav(up):
    return (f'<nav><div class="wrap nav-in"><a class="brand" href="{up}">'
            f'<img src="{up}assets/lockup_dark.png" alt="RealQuick Funds" width="68" height="46">'
            f'</a></div></nav>\n')


# The Pace disclosure, shown once per page (the boxed version; the footer no longer repeats it).
AFFIL = '''<div class="affil" role="note">
    <p><strong>Not affiliated with Pace Morby.</strong> Paul Brown and Real Quick Funds do not represent Pace Morby or any of his companies. This Playbook is a free gift, offered as thanks for the generosity Pace shows the investors he teaches.</p>
    <p>Pace Morby and Morby Method are associated with Pace Morby. Real Quick Funds is not affiliated with, sponsored by, or endorsed by Pace Morby or his companies.</p>
  </div>'''


def pace_foot(up):
    return f'''<footer class="pfoot"><div class="wrap">
  <p>Business purpose funding for investment property only. We do not provide consumer funding.</p>
  <p>Nothing on this website is legal advice.</p>
  <p>© 2026 Real Quick Funds, LLC · Lehi, Utah · <a href="{up}privacy/">Privacy Policy</a> · <a href="{up}terms/">Terms of Use</a></p>
</div></footer>
'''


# ---------------------------------------------------------------- calendar links
def _iso(t):
    return f'{t[0:4]}-{t[4:6]}-{t[6:8]}T{t[9:11]}:{t[11:13]}:{t[13:15]}Z'


GCAL_URL = ('https://calendar.google.com/calendar/render?action=TEMPLATE'
            f'&text={quote(CALL_TITLE)}&dates={CALL_START_UTC}/{CALL_END_UTC}'
            f'&details={quote(CALL_DETAILS)}&location={quote(PACE_CALL_LINK)}')
OUTLOOK_URL = ('https://outlook.live.com/calendar/0/deeplink/compose?path=%2Fcalendar%2Faction%2Fcompose&rru=addevent'
               f'&subject={quote(CALL_TITLE)}&startdt={quote(_iso(CALL_START_UTC))}&enddt={quote(_iso(CALL_END_UTC))}'
               f'&body={quote(CALL_DETAILS)}&location={quote(PACE_CALL_LINK)}')


def _ics_text(s):
    return s.replace('\\', '\\\\').replace(';', '\\;').replace(',', '\\,').replace('\n', '\\n')


ICS = '\r\n'.join([
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Real Quick Funds//Pace call//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    f'UID:pace-echo-call-{CALL_DATE[0]}{CALL_DATE[1]:02d}{CALL_DATE[2]:02d}@realquickfunds.com',
    'DTSTAMP:20261202T080000Z',
    *((f'DTSTART:{CALL_START_UTC}', f'DTEND:{CALL_END_UTC}') if TIME_SET else
      (f'DTSTART;VALUE=DATE:{CALL_START_UTC}', f'DTEND;VALUE=DATE:{CALL_END_UTC}')),
    f'SUMMARY:{_ics_text(CALL_TITLE)}',
    f'DESCRIPTION:{_ics_text(CALL_DETAILS)}',
    f'LOCATION:{_ics_text(PACE_CALL_LINK)}',
    f'URL:{PACE_CALL_LINK}',
    'BEGIN:VALARM', 'TRIGGER:-PT15M', 'ACTION:DISPLAY', 'DESCRIPTION:Echo Funding Training starts in 15 minutes', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', ''])
for line in ICS.split('\r\n'):
    assert len(line.encode()) <= 75 or line.startswith('DESCRIPTION'), line
# RFC 5545 line folding (75 octets) for the long DESCRIPTION line.
ICS = '\r\n'.join(
    '\r\n '.join(l[i:i + 73] for i in range(0, len(l), 73)) if len(l) > 75 else l
    for l in ICS.split('\r\n'))

# ---------------------------------------------------------------- /pace/
SPREAD_AVIF = ', '.join(f'/pace/playbook-spread-{w}.avif?v={SPREAD_V} {w}w' for w in SPREAD_WIDTHS)
SPREAD_WEBP = ', '.join(f'/pace/playbook-spread-{w}.webp?v={SPREAD_V} {w}w' for w in SPREAD_WIDTHS)
pace = head('Free Transactional Funding Playbook | Real Quick Funds',
            'Get the free Transactional Funding Playbook from Paul Brown: real example deals and actual numbers for EMD, Double Closes, Stack Method, and Echo Deals.',
            '/pace/', '../') + pace_nav('../') + f'''
<header class="pacehero"><div class="wrap"><div class="grid">
  <div class="ph-head">
    <div class="eyebrow">Free Playbook from Paul Brown</div>
    <h1>Get the FREE Playbook<br><span class="hl">Transactional Funding</span></h1>
  </div>
  <p class="ph-sub">Fund EMD, Double Closes, Stack Method, and Echo Deals with real deal examples and actual numbers.</p>
  <div class="ph-when"><span class="ic" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="17" rx="3"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/></svg></span><div class="wfull">{WHEN_HTML}</div><div class="wshort">{WHEN_SHORT_HTML}</div></div>
  <div class="bookwrap"><picture>
    <source type="image/avif" srcset="{SPREAD_AVIF}" sizes="{SPREAD_SIZES}">
    <img src="{BOOK_URL}" srcset="{SPREAD_WEBP}" sizes="{SPREAD_SIZES}" alt="{BOOK_ALT}" width="560" height="779" fetchpriority="high">
  </picture></div>
  <form class="pform" id="form" action="/api/pace" method="post" novalidate>
    <div class="ferr" id="ferr" role="alert"></div>
    <div class="row2">
      <div class="fld"><label for="p_first">First name</label><div class="inwrap"><input id="p_first" name="firstname" placeholder="First name" autocomplete="given-name" required maxlength="60"></div></div>
      <div class="fld"><label for="p_last">Last name</label><div class="inwrap"><input id="p_last" name="lastname" placeholder="Last name" autocomplete="family-name" required maxlength="60"></div></div>
    </div>
    <div class="row2">
      <div class="fld"><label for="p_email">Email</label><div class="inwrap"><input id="p_email" name="email" type="email" placeholder="Email" autocomplete="email" inputmode="email" required maxlength="254"></div></div>
      <div class="fld"><label for="p_phone">Phone (optional)</label><div class="inwrap"><input id="p_phone" name="phone" type="tel" placeholder="Phone (optional)" autocomplete="tel" inputmode="tel" maxlength="40"></div></div>
    </div>
    <div class="q">I want to...</div>
    <div class="pills" role="radiogroup">
      <label><input type="radio" name="track" value="borrower" checked>Fund my deals</label>
      <label><input type="radio" name="track" value="funder">Earn by funding or referring deals</label>
    </div>
    <label class="dealbox"><input type="checkbox" name="deal_call" value="1"> <span>I have a deal now</span></label>
    <div class="hp" aria-hidden="true"><label>Company website <input name="company_website" tabindex="-1" autocomplete="off"></label></div>
    <input type="hidden" name="page_url" value=""><input type="hidden" name="referrer" value="">
    <input type="hidden" name="utm_source" value=""><input type="hidden" name="utm_medium" value=""><input type="hidden" name="utm_campaign" value=""><input type="hidden" name="utm_term" value=""><input type="hidden" name="utm_content" value="">
    <button class="btn" type="submit" id="p_submit">Get the Free Playbook</button>
    <p class="micro">Instant PDF download. No credit card, no fluff.</p>
    <p class="consent">By signing up, you agree to get emails from Real Quick Funds about funding and upcoming calls. Unsubscribe any time. <a href="../privacy/">Privacy</a> · <a href="../terms/">Terms</a>.<span id="p_phone_consent" hidden> Because you shared your phone number, you agree Real Quick Funds may contact you at that number about your request.</span></p>
  </form>
</div></div></header>
<section class="paceinfo"><div class="wrap">
  <h2>What's inside the Playbook.</h2>
  <ul class="gets">
    <li><span class="n">1</span><b>All 4 funding types, side by side</b>EMD Funding, Double Closes, Stack Method Funding, and Echo Deals: when to use each one and how it works.</li>
    <li><span class="n">2</span><b>Real example deals &amp; numbers</b>Every funding type walks through a concrete deal with real numbers so you can see how the capital moves from contract to closing.</li>
    <li class="plus"><span class="n" aria-hidden="true">+</span><b>Instant PDF + Funding Hub bonus</b>Download the Playbook the second you sign up, plus get the Funding Hub calendar for our live Tuesday &amp; Thursday calls.</li>
  </ul>
  <p class="stat">1,000+ deals reviewed in the last 12 months. Funding available nationwide, depending on the state and the deal.</p>
  {AFFIL}
</div></section>
''' + pace_foot('../') + '\n</main>\n' + r'''<script>
(function(){
  var f=document.getElementById('form'),err=document.getElementById('ferr'),btn=document.getElementById('p_submit'),LABEL='Get the Free Playbook';
  var q=new URLSearchParams(location.search);
  f.page_url.value=location.href.split('#')[0];f.referrer.value=(document.referrer||'').slice(0,500);
  ['utm_source','utm_medium','utm_campaign','utm_term','utm_content'].forEach(function(k){if(q.get(k))f[k].value=q.get(k).slice(0,200)});
  var MSG={firstname:'Please enter your first name.',lastname:'Please enter your last name.',email:'Please enter a valid email.',phone:'Please enter a valid phone number, or leave it blank.',track:'Please choose what you want to do.',form:'Something went wrong. Please try again.'};
  function show(m){err.textContent=m;err.classList.add('on');err.scrollIntoView({block:'center',behavior:'smooth'})}
  if(q.get('error'))show(MSG[q.get('error')]||MSG.form);
  var phone=f.phone,pc=document.getElementById('p_phone_consent');
  phone.addEventListener('input',function(){pc.hidden=!phone.value.trim()});
  f.addEventListener('submit',function(e){
    e.preventDefault();err.classList.remove('on');
    if(!f.firstname.value.trim())return show(MSG.firstname);
    if(!f.lastname.value.trim())return show(MSG.lastname);
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.value.trim()))return show(MSG.email);
    var d=phone.value.replace(/\D/g,'');if(phone.value.trim()&&(d.length<7||d.length>15))return show(MSG.phone);
    var t=f.querySelector('input[name=track]:checked');
    if(!t)return show(MSG.track);
    var data={};new FormData(f).forEach(function(v,k){data[k]=v});data.deal_call=f.deal_call.checked;
    btn.disabled=true;btn.textContent='Sending...';
    fetch('/api/pace',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)})
      .then(function(r){return r.json()})
      .then(function(j){
        if(j.ok){if(window.gtag)gtag('event','generate_lead',{lead_source:'pace-burner-2026-12-01',lead_track:t.value,lead_deal_call:f.deal_call.checked});location.href=j.redirect||'/pace/thanks/';return}
        show(j.error||MSG.form);btn.disabled=false;btn.textContent=LABEL;
      })
      .catch(function(){show('We could not reach our server. Please check your connection and try again.');btn.disabled=false;btn.textContent=LABEL});
  });
})();
</script>
'''

# ---------------------------------------------------------------- /pace/thanks/


def force_blank_anchors(html):
    """Add target=_blank rel=noopener to every <a> so the thanks page stays open."""
    def repl(m):
        tag = m.group(0)
        if not re.search(r'\btarget=', tag, re.I):
            tag = re.sub(r'>$', ' target="_blank">', tag)
        if re.search(r'\brel=', tag, re.I):
            def add_rel(rm):
                q, val = rm.group(1), rm.group(2)
                parts = val.split()
                if 'noopener' not in parts:
                    val = (val + ' noopener').strip()
                return f'rel={q}{val}{q}'
            tag = re.sub(r'\brel=(["\'])([^"\']*)\1', add_rel, tag, count=1)
        else:
            tag = re.sub(r'>$', ' rel="noopener">', tag)
        return tag
    return re.sub(r'<a\b[^>]*>', repl, html, flags=re.I)


thanks = head('You\'re in | Real Quick Funds', 'Download your free Transactional Funding Playbook with real deal examples and numbers for EMD funding, Double Closes, Stack Method, and Echo Deals.', '/pace/thanks/', '../../') + pace_nav('../../') + f'''
<header class="pagehero"><div class="wrap">
  <div class="eyebrow">You're in · Instant download</div>
  <h1>Your <span class="grad">Transactional Funding Playbook</span> is ready.</h1>
  <p class="sub">Download your copy below to see the real deal examples and numbers for EMD, Double Closes, Stack Method, and Echo Deals.</p>
</div></header>
<div class="content" style="background:var(--deep);padding:32px 0 48px"><div class="wrap">
<div class="tybox"><h2>1. Download your Playbook</h2>
<a class="btn" id="pdf_link" href="{PDF_URL}" target="_blank" rel="noopener">Download the Playbook PDF</a></div>
<div class="tybox"><h2>2. Want to see live deals walked through?</h2><p class="when">We host live funding calls most Tuesdays and Thursdays inside the Funding Hub. Check the calendar and jump on the next one.</p>
<a class="btn btn-dark" id="call_link" href="{FUNDING_HUB_CALENDAR}" target="_blank" rel="noopener noreferrer">See Upcoming Calls in the Funding Hub</a></div>
<p>Have a live deal that needs EMD, Double Close, Stack Method, or Echo funding? <a href="https://realquickfunds.com" target="_blank" rel="noopener noreferrer" style="text-decoration:underline">Explore funding options at realquickfunds.com →</a></p>
{AFFIL}
</div></div>
''' + pace_foot('../../') + '\n</main>\n' + r'''<script>
(function(){
  var q=new URLSearchParams(location.search),track=q.get('track');
  var first=(q.get('first')||'').trim(),h1=document.querySelector('.pagehero h1');
  if(first&&h1){
    var safe=first.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
    h1.innerHTML="You're in, "+safe+". Your <span class=\"grad\">Transactional Funding Playbook</span> is ready.";
  }
  function ev(name,p){if(window.gtag)gtag('event',name,p||{})}
  ev('playbook_signup',{lead_track:track||'unknown',deal_call_requested:q.get('deal')==='1'});
  document.getElementById('pdf_link').addEventListener('click',function(){ev('playbook_pdf_click',{lead_track:track||'unknown'})});
  document.getElementById('call_link').addEventListener('click',function(){ev('live_call_click',{lead_track:track||'unknown'})});
})();
</script>
'''
thanks = force_blank_anchors(thanks)

os.makedirs('pace/thanks', exist_ok=True)
open('pace/index.html', 'w').write(pace)
open('pace/thanks/index.html', 'w').write(thanks)
if os.path.exists('pace/live-call.ics'):
    os.remove('pace/live-call.ics')
for name, html in (('pace', pace), ('thanks', thanks)):
    assert '—' not in html, f'em-dash in {name}'
    assert 'partner lender' not in html.lower(), f'"partner lenders" in {name}'
    assert 'PACE_' not in html and 'TODO-LILA' not in html, f'unfilled placeholder in {name}'
for name, html in (('pace', pace), ('thanks', thanks)):
    assert 'Same day decisions' not in html, f'"Same day decisions" in {name}'
    assert 'Skool Community' not in html, f'"Skool Community" in {name}'
    assert 'Get Funding' not in html, f'"Get Funding" in {name}'
    assert 'meetings-na2.hubspot.com' not in html, f'booking link in {name}'
    assert 'We do not provide consumer funding.' in html, f'missing Connor footer in {name}'
    assert 'not affiliated with, sponsored by, or endorsed by Pace Morby' in html, f'missing Pace Morby disclaimer in {name}'
    assert 'Paul Brown and Real Quick Funds do not represent Pace Morby or any of his companies.' in html, f'missing affiliation disclosure in {name}'
    assert 'This Playbook is a free gift, offered as thanks for the generosity Pace shows the investors he teaches.' in html, f'missing gift disclosure in {name}'
for name, html in (('pace', pace), ('thanks', thanks)):
    assert html.count('class="affil"') == 1 and '<strong>Not affiliated with Pace Morby.</strong>' in html, f'Pace disclosure box in {name}'
    assert html.count('do not represent Pace Morby') == 1 and html.count('not affiliated with, sponsored by') == 1, f'Pace disclosure repeated in {name}'
assert '2. Want to see live deals walked through?' in thanks
for name, html in (('pace', pace), ('thanks', thanks)):
    low = html.lower()
    assert 'tonight' not in low and 'dec 1 ' not in low and 'dec 1,' not in low and 'december 1,' not in low, f'old Dec 1 call copy in {name}'
    assert 'morby method call' not in low, f'old call name in {name}'
    assert 'TBD' not in html, f'TBD shown in {name}'
    assert 'dec 8' not in low and 'december 8' not in low and 'utv-sqhb-rbj' not in low, f'stale Dec 8 call copy in {name}'
    assert 'Submit' not in html, f'"Submit" in {name}'
assert 'Bonus: Live funding calls most Tuesdays' in pace
assert '<span class="hl">Transactional Funding</span>' in pace
assert BOOK_URL in pace and f'alt="{BOOK_ALT}"' in pace
for w in SPREAD_WIDTHS:
    for ext in ('avif', 'webp'):
        assert os.path.getsize(f'pace/playbook-spread-{w}.{ext}') < 300 * 1024, f'spread {w}.{ext} too big'
assert 'FREE PLAYBOOK FROM PAUL BROWN' in pace.upper()
assert 'Get the FREE Playbook<br><span class="hl">Transactional Funding</span>' in pace
assert 'Fund EMD, Double Closes, Stack Method, and Echo Deals with real deal examples and actual numbers.' in pace
assert 'padding:18px 0 40px' in pace
assert 'padding:.02em .26em .06em' in pace
assert PDF_URL in thanks and '?v=5' in PDF_URL
assert 'Get the Free Playbook' in pace
assert 'Get the Playbook + my seat' not in pace
assert 'Instant PDF download. No credit card, no fluff.' in pace
assert "What's inside the Playbook." in pace
assert '1,000+ deals reviewed in the last 12 months. Funding available nationwide, depending on the state and the deal.' in pace
assert FUNDING_HUB_CALENDAR in thanks
assert 'https://realquickfunds.com' in thanks
assert 'Download the Playbook PDF' in thanks
assert 'See Upcoming Calls in the Funding Hub' in thanks
assert 'Explore funding options at realquickfunds.com' in thanks
assert 'name="track"' in pace
assert 'name="lastname"' in pace and 'name="phone"' in pace
assert 'name="deal_call"' in pace
assert 'name="intent"' not in pace
assert 'Fund my deals' in pace
assert 'Earn by funding or referring deals' in pace
assert 'Earn on referrals' not in pace
assert 'I have a deal now' in pace
assert 'I have a deal that needs escrow protected or transactional funding' not in pace
assert 'Phone (optional)' in pace
assert 'we\'ll reach out' not in (pace + thanks).lower()
assert 'check your email' not in (pace + thanks).lower()
assert 'in your email' not in (pace + thanks).lower()
assert 'class="nav-links"' not in pace and 'nav-burger' not in pace.split('</style>')[-1]
for a in re.findall(r'<a\b[^>]*>', thanks, re.I):
    assert 'target="_blank"' in a and 'noopener' in a, f'thanks anchor missing new-tab attrs: {a}'
print('built pace/index.html and pace/thanks/index.html')
