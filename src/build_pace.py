#!/usr/bin/env python3
"""Builds /pace/index.html, /pace/thanks/index.html and /pace/live-call.ics from
the double-close page CSS/fonts shell, with a logo-only nav and slim footer.
Run from the repo root: python3 src/build_pace.py

Copy is Lila's 12/1 one-CTA proposal (Paul approved in Lila's chat 9:57 AM MT), moved to the
Dec 8 Echo Funding live call on 12/2. Call details live in the constants below; edit them and
re-run to change the pages. The start time is ONE constant: CALL_TIME_MT.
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
CALL_TITLE = 'Echo Funding live call (Real Quick Funds)'
CALL_DETAILS = ('We\'ll walk through real Echo deals live: how the deal is set up, '
                'where the cash comes from and how everyone gets paid. Join: ' + PACE_CALL_LINK)
PDF_URL = '/pace/transactional-funding-playbook.pdf?v=5'
BOOK_URL = '/pace/playbook-3d.webp?v=1'   # built by src/build_pace_mockup.py from the PDF
BOOK_ALT = ('The Transactional Funding Playbook from Real Quick Funds, shown as a 3D book '
            'with an inside page fanned out behind the cover')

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
else:
    CALL_TIME_LINE = ''
    CALL_WHEN = CALL_DAY
    CALL_START_UTC = f'{_day:%Y%m%d}'                                    # all-day until the time is set
    CALL_END_UTC = f'{_day + timedelta(days=1):%Y%m%d}'
WHEN_HTML = f'<b>{CALL_DAY}</b>' + (f' <span>{re.sub(r"(\d) ([AP]M) ([MECP]T)", r"\1&nbsp;\2&nbsp;\3", CALL_TIME_LINE)}</span>' if TIME_SET else '')

src = open('double-close/index.html').read()
HEAD_START = src[:src.index('<title>')]
STYLE = re.search(r'<style>.*?</style>', src, re.S).group(0)
FONTS = src[src.index('<link rel="preconnect"'):src.index('<style>')]

PACE_CSS = '''<style>
.pacehero{padding:44px 0 56px;background:radial-gradient(120% 90% at 0% 0%,#ffb54d 0%,var(--orange) 45%,var(--orange-d) 100%);color:var(--ink)}
.pacehero .grid{display:grid;grid-template-columns:1fr 1fr;grid-template-areas:"intro book" "form book";column-gap:40px;row-gap:22px;align-items:start}
.pacehero .intro{grid-area:intro}.pacehero .pform{grid-area:form;max-width:560px}.pacehero .bookwrap{grid-area:book;align-self:center}
.pacehero .k{color:var(--ink)!important;margin-bottom:10px}
.pacehero h1{color:var(--ink);font-size:clamp(32px,4.4vw,54px);line-height:1.04}
.pacehero h1 .hl{background:var(--deep);color:var(--orange);padding:0 .16em;border-radius:10px;-webkit-box-decoration-break:clone;box-decoration-break:clone}
.pacehero .sub{margin:16px 0 0;max-width:540px;font-size:18px;color:#2a2620;font-weight:500}
.when2{display:inline-block;margin-top:16px;font-family:var(--disp);font-weight:700;color:#fff;font-size:16px;background:var(--deep);border-radius:12px;padding:10px 14px;line-height:1.4}
.when2 b{color:var(--orange);display:block}
.pacehero .grid>*{min-width:0}
.bookwrap{display:flex;justify-content:center}
.bookwrap img{display:block;width:100%;max-width:560px;height:auto;filter:drop-shadow(0 30px 40px rgba(60,30,0,.25))}
@media(max-width:900px){.pacehero{padding:20px 0 36px}.pacehero .grid{grid-template-columns:1fr;grid-template-areas:"intro" "book" "form";row-gap:14px}.pacehero .pform{max-width:none}.bookwrap img{max-width:340px}}
.paceinfo{background:var(--deep);padding:36px 0 40px}
.paceinfo .grid2{display:grid;grid-template-columns:1fr 1fr;gap:40px;align-items:start}
@media(max-width:900px){.paceinfo{padding:24px 0 28px}.paceinfo .grid2{grid-template-columns:1fr;gap:4px}}
.affil{background:#fff7ea;border:1.5px solid #d4922a;border-radius:14px;padding:14px 16px;color:#151412;font-size:16px;line-height:1.5}
.affil p{margin:0;color:#151412;font-size:16px;line-height:1.5}
.affil strong{font-weight:800;color:#151412}
.list ul{list-style:none;margin:26px 0 0;padding:0;display:grid;gap:10px}
.list li{color:#d9d6cd;font-size:16px;padding-left:28px;position:relative;line-height:1.45}
.list li:before{content:"\\2713";position:absolute;left:0;top:0;color:var(--orange);font-weight:800}
.list .stat{margin-top:22px;font-size:13px;color:#9a978d}
@media(max-width:900px){.list ul{margin-top:4px}}
.pform{background:#fff;border-radius:24px;padding:26px;box-shadow:0 50px 110px -30px rgba(0,0,0,.75);color:var(--ink)}
.pform .row2{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.pform .fld input{font-family:'Inter',sans-serif;font-weight:500;font-size:16px;padding:11px 12px}
.pform .pills{display:grid;grid-template-columns:repeat(2,1fr);gap:6px;margin-top:4px}
.dealbox{display:flex;gap:10px;align-items:flex-start;font-size:14px;color:#54524b;margin:8px 0 0;cursor:pointer;line-height:1.45}
.dealbox input{width:18px;height:18px;margin-top:2px;accent-color:var(--orange-d);flex:none}
.pform .pills label{display:flex;align-items:center;justify-content:center;text-align:center;border:1px solid var(--line);border-radius:12px;padding:9px 6px;font-size:13px;font-weight:600;line-height:1.2;cursor:pointer;min-height:44px;background:#fff}
.pform .pills input{position:absolute;opacity:0;pointer-events:none}
.pform .pills label:has(input:checked){border-color:var(--orange);background:#fff7ea}
.pform .q{font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:var(--mut);font-weight:600;margin:12px 0 6px}
.pform .btn{width:100%;justify-content:center;margin-top:14px;font-size:16px;padding:15px}
.pform .btn[disabled]{opacity:.6;cursor:wait;transform:none}
.pform .consent{margin-top:10px}
.consent{font-size:12px;color:var(--mut);line-height:1.5}
.consent a{text-decoration:underline}
.ferr{display:none;background:#fdecec;color:#a02020;border-radius:10px;padding:10px 12px;font-size:14px;margin-bottom:12px}
.ferr.on{display:block}
.hp{position:absolute!important;left:-9999px!important;width:1px;height:1px;overflow:hidden}
.tybox{background:#fff;border:1px solid var(--line);border-radius:20px;padding:24px;max-width:760px;margin-top:16px;box-shadow:0 20px 50px -30px rgba(21,20,18,.25)}
.tybox h2{margin:0 0 6px!important}
.tybox .btn{margin-top:14px}
.tybox .when{font-weight:600;color:var(--ink)}
.cal{font-size:14px;color:var(--mut);margin-top:12px}
.cal a{text-decoration:underline}
.content .wrap>p{margin-top:18px;color:var(--mut);font-size:15px}
.pfoot{background:var(--deep);color:#9a978d;font-size:13px;padding:28px 0;line-height:1.6}
.pfoot p{margin:0 0 8px}
.pfoot a{text-decoration:underline}
body{background:var(--deep)}
@media(max-width:560px){.wrap{padding:0 18px}.pacehero{padding:14px 0 28px}.pacehero .grid{row-gap:10px}.pacehero .sub{margin-top:8px;font-size:17px}.when2{margin-top:10px;font-size:15px}.bookwrap img{max-width:280px}.pform{padding:20px 18px}.tybox{padding:20px 18px}.tybox .btn{width:100%;justify-content:center}}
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


def pace_foot(up):
    return f'''<footer class="pfoot"><div class="wrap">
  <p>Business purpose funding for investment property only. We do not provide consumer funding.</p>
  <p>Not affiliated with Pace Morby. Paul Brown and Real Quick Funds do not represent Pace Morby or any of his companies. This Playbook is a free gift, offered as thanks for the generosity Pace shows the investors he teaches.</p>
  <p>Pace Morby and Morby Method are associated with Pace Morby. Real Quick Funds is not affiliated with, sponsored by, or endorsed by Pace Morby or his companies.</p>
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
    'BEGIN:VALARM', 'TRIGGER:-PT15M', 'ACTION:DISPLAY', 'DESCRIPTION:Live call starts in 15 minutes', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', ''])
for line in ICS.split('\r\n'):
    assert len(line.encode()) <= 75 or line.startswith('DESCRIPTION'), line
# RFC 5545 line folding (75 octets) for the long DESCRIPTION line.
ICS = '\r\n'.join(
    '\r\n '.join(l[i:i + 73] for i in range(0, len(l), 73)) if len(l) > 75 else l
    for l in ICS.split('\r\n'))

# ---------------------------------------------------------------- /pace/
pace = head(f'Free Playbook + a Seat at the {CALL_DAY_SHORT} Echo Funding Live Call | Real Quick Funds',
            f'Get the Transactional Funding Playbook, plus a seat at the {CALL_DAY_SHORT} Echo Funding live call.',
            '/pace/', '../') + pace_nav('../') + f'''
<header class="pagehero pacehero"><div class="wrap"><div class="grid">
  <div class="intro">
    <div class="k" style="color:var(--orange)">Free from Paul Brown</div>
    <h1>Free Playbook + a Seat at the {CALL_DAY_TH} <span class="hl">Echo Funding Live Call</span></h1>
    <p class="sub">Get the Transactional Funding Playbook free, then join us live as we walk through real Echo deals, step by step.</p>
    <div class="when2">{WHEN_HTML}</div>
  </div>
  <div class="bookwrap"><img src="{BOOK_URL}" alt="{BOOK_ALT}" width="720" height="768" fetchpriority="high" decoding="async"></div>
  <form class="pform" id="form" action="/api/pace" method="post" novalidate>
    <div class="ferr" id="ferr" role="alert"></div>
    <div class="row2">
      <div class="fld"><label for="p_first">First name</label><div class="inwrap"><input id="p_first" name="firstname" autocomplete="given-name" required maxlength="60"></div></div>
      <div class="fld"><label for="p_last">Last name</label><div class="inwrap"><input id="p_last" name="lastname" autocomplete="family-name" required maxlength="60"></div></div>
    </div>
    <div class="row2">
      <div class="fld"><label for="p_email">Email</label><div class="inwrap"><input id="p_email" name="email" type="email" autocomplete="email" inputmode="email" required maxlength="254"></div></div>
      <div class="fld"><label for="p_phone">Phone (optional)</label><div class="inwrap"><input id="p_phone" name="phone" type="tel" autocomplete="tel" inputmode="tel" maxlength="40"></div></div>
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
    <button class="btn" type="submit" id="p_submit">Get the Playbook + my seat</button>
    <p class="consent">By signing up, you agree to get emails from Real Quick Funds about funding and this call. Unsubscribe any time. <a href="../privacy/">Privacy</a> · <a href="../terms/">Terms</a>.<span id="p_phone_consent" hidden> Because you shared your phone number, you agree Real Quick Funds may contact you at that number about your request.</span></p>
  </form>
</div></div></header>
<section class="paceinfo"><div class="wrap"><div class="grid2">
  <div class="affil" role="note">
    <p><strong>Not affiliated with Pace Morby.</strong> Paul Brown and Real Quick Funds do not represent Pace Morby or any of his companies. This Playbook is a free gift, offered as thanks for the generosity Pace shows the investors he teaches.</p>
  </div>
  <div class="list">
    <ul>
      <li>The Playbook PDF: every funding type, with an example deal and the numbers</li>
      <li>The live call: real Echo Funding deals, walked through step by step</li>
      <li>Your PDF and join link show up the second you sign up</li>
    </ul>
    <p class="stat">1,000+ deals reviewed in the last 12 months. Funding available nationwide, depending on the state and the deal.</p>
  </div>
</div></div></section>
''' + pace_foot('../') + '\n</main>\n' + r'''<script>
(function(){
  var f=document.getElementById('form'),err=document.getElementById('ferr'),btn=document.getElementById('p_submit'),LABEL='Get the Playbook + my seat';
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


thanks = head('You\'re in | Real Quick Funds', 'Your Transactional Funding Playbook and live call link.', '/pace/thanks/', '../../') + pace_nav('../../') + f'''
<header class="pagehero"><div class="wrap">
  <h1>You're in. Here are <span class="grad">both gifts.</span></h1>
</div></header>
<div class="content" style="background:var(--bg);padding:32px 0 48px"><div class="wrap">
<div class="tybox"><h2>1. Your Playbook</h2>
<a class="btn" id="pdf_link" href="{PDF_URL}" target="_blank" rel="noopener">Download the Playbook (PDF)</a></div>
<div class="tybox"><h2>2. Your seat at the Echo Funding live call</h2><p class="when">{CALL_WHEN}</p>
<a class="btn btn-dark" id="call_link" href="{PACE_CALL_LINK}" target="_blank" rel="noopener">Join the call</a>
<p class="cal">Add to calendar: <a href="{GCAL_URL}" target="_blank" rel="noopener">Google</a> · <a href="{OUTLOOK_URL}" target="_blank" rel="noopener">Outlook</a> · <a href="/pace/live-call.ics" download target="_blank" rel="noopener">Apple (.ics)</a></p></div>
<p>Save this page so you have the link on {CALL_DAY.split(',')[0]}. Got a deal ready now? Bring it to the call.</p>
</div></div>
''' + pace_foot('../../') + '\n</main>\n' + r'''<script>
(function(){
  var q=new URLSearchParams(location.search),track=q.get('track');
  var first=(q.get('first')||'').trim(),h1=document.querySelector('.pagehero h1');
  if(first&&h1){
    var safe=first.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
    h1.innerHTML="You're in, "+safe+". Here are <span class=\"grad\">both gifts.</span>";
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
open('pace/live-call.ics', 'w', newline='').write(ICS)
for name, html in (('pace', pace), ('thanks', thanks), ('ics', ICS)):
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
assert 'class="affil"' in pace and '<strong>Not affiliated with Pace Morby.</strong>' in pace
for name, html in (('pace', pace), ('thanks', thanks), ('ics', ICS)):
    low = html.lower()
    assert 'tonight' not in low and 'dec 1 ' not in low and 'dec 1,' not in low and 'december 1,' not in low, f'old Dec 1 call copy in {name}'
    assert 'morby method call' not in low, f'old call name in {name}'
    assert 'TBD' not in html, f'TBD shown in {name}'
assert CALL_DAY in pace and CALL_DAY in thanks
assert 'Echo Funding Live Call' in pace and 'Echo Funding live call' in thanks
assert (CALL_TIME_MT in pace.replace('&nbsp;', ' ') and CALL_TIME_MT in thanks) == TIME_SET
assert BOOK_URL in pace and f'alt="{BOOK_ALT}"' in pace
assert os.path.getsize(BOOK_URL.split('?')[0].lstrip('/')) < 300 * 1024
assert PDF_URL in thanks
assert 'Get the Playbook + my seat' in pace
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
print('built pace/index.html, pace/thanks/index.html and pace/live-call.ics')
