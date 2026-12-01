#!/usr/bin/env python3
"""Builds /pace/index.html, /pace/thanks/index.html and /pace/live-call.ics from
the double-close page shell (head CSS, nav, footer, Get Funded modal, site script).
Run from the repo root: python3 src/build_pace.py

Copy is Lila's final page.md (inputs/2026-12-01-pace). Call and booking details
live in the constants below; edit them and re-run to change the pages."""
import re
from urllib.parse import quote

# ---------------------------------------------------------------- settings
PACE_CALL_TIME = 'Tuesday, December 1 at 6:00 PM MT (8:00 PM ET, 5:00 PM PT)'
PACE_CALL_TIME_SHORT = 'Tuesday, December 1 &middot; 6:00 PM MT (8:00 PM ET, 5:00 PM PT)'
PACE_CALL_LINK = 'https://meet.google.com/utv-sqhb-rbj'
BOOK_PAUL_URL = 'https://meetings-na2.hubspot.com/admin3005'
BOOK_JUSTIN_URL = 'https://meetings-na2.hubspot.com/justin-pilakka'
CALL_START_UTC = '20261202T010000Z'   # Tue Dec 1, 6:00 PM MST
CALL_END_UTC = '20261202T020000Z'     # Tue Dec 1, 7:00 PM MST
CALL_TITLE = 'Live Morby method call (Real Quick Funds)'
CALL_DETAILS = ('We\'ll walk through real Morby method deals live: how the stack is built, '
                'where the cash to close comes from and how everyone gets paid. Join: ' + PACE_CALL_LINK)
PDF_URL = '/pace/transactional-funding-playbook.pdf'
SUBMIT_DEAL_URL = 'https://realquickfunds.com/'
FUNDING_HUB_URL = 'https://www.skool.com/fundinghub/about'
# Lila's thank-you line. Only true once the instant email is live
# (PACE_EMAIL_ENABLED=true on Render). Off at launch, so the line is dropped.
# To restore: EMAIL_COPY_LINE = 'We also emailed you a copy, so you\'ll have it later.'
EMAIL_COPY_LINE = ''

src = open('double-close/index.html').read()
HEAD_START = src[:src.index('<title>')]
STYLE = re.search(r'<style>.*?</style>', src, re.S).group(0)
FONTS = src[src.index('<link rel="preconnect"'):src.index('<style>')]
NAV = re.search(r'<nav>.*?</nav>', src, re.S).group(0)
NAV = NAV.replace('Get Funded ⚡', 'Get Funding ⚡')  # no "funded" on /pace (Connor's audit 12/1)
FOOTER = re.search(r'<footer id="contact">.*?</footer>', src, re.S).group(0)
# Connor's audit (12/1): footer legal line for /pace.
FOOTER = re.sub(r'(<div class="f-legal">).*?(<br>)', r'\1© 2026 Real Quick Funds, LLC · Lehi, Utah · Business purpose funding for investment property only. We do not provide consumer funding.\2', FOOTER, count=1, flags=re.S)
assert 'We do not provide consumer funding.' in FOOTER
TAIL = src[src.index('<!-- GET FUNDED MODAL -->'):]
# House rule for this page: no em-dashes anywhere in the rendered page.
TAIL = TAIL.replace(' — ', ' - ').replace('—', '-')
# Connor's audit (12/1): never the word "funded" on /pace, including the shared popup text.
TAIL = (TAIL.replace('End-buyer down payment funded from the spread', 'End-buyer down payment paid from the spread')
            .replace('reduce the funded amount', 'reduce the funding amount')
            .replace('Your end buyer is ready and funded', 'Your end buyer is ready with financing'))

PACE_CSS = '''<style>
.pacehero{padding:48px 0 56px}
.pacehero .grid{display:grid;grid-template-columns:1.05fr 1fr;grid-template-areas:"intro form" "gifts form";column-gap:48px;align-items:start}
.pacehero .intro{grid-area:intro}.pacehero .gifts{grid-area:gifts}.pacehero .pform{grid-area:form}
@media(max-width:900px){.pacehero .grid{grid-template-columns:1fr;grid-template-areas:"intro" "form" "gifts";row-gap:24px}}
.pacehero h1{font-size:clamp(30px,4.6vw,50px)}
.pacehero .sub{margin:18px 0 0;max-width:560px}
.gifts{display:grid;gap:12px;margin-top:22px;align-content:start}
@media(max-width:900px){.gifts{margin-top:0}}
.gift{display:flex;gap:14px;align-items:flex-start;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);border-radius:16px;padding:16px 18px}
.gift .n{flex:none;width:34px;height:34px;border-radius:10px;background:var(--orange);color:#141311;font-family:var(--disp);font-weight:800;display:flex;align-items:center;justify-content:center}
.gift h3{font-family:var(--disp);font-size:17px;color:#fff;font-weight:800;line-height:1.3}
.gift p{font-size:14.5px;color:#b3b1a9;margin-top:4px}
.gift p.when{color:#fff;font-weight:600}
.gift ul{margin:8px 0 0 18px;padding:0;font-size:14.5px;color:#b3b1a9}
.gift li{margin:4px 0}
.proof{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px}
.proof span{font-size:13px;color:#fff;background:rgba(244,158,12,.14);border:1px solid rgba(244,158,12,.4);border-radius:999px;padding:5px 11px;font-weight:600}
.pform{background:#fff;border-radius:24px;padding:26px;box-shadow:0 50px 110px -30px rgba(0,0,0,.75);color:var(--ink)}
.pform h2{font-family:var(--disp);font-size:22px;font-weight:800;line-height:1.2;margin-bottom:14px}
.pform .row2{display:grid;grid-template-columns:1fr 1fr;gap:10px}
@media(max-width:380px){.pform .row2{grid-template-columns:1fr;gap:0}}
.pform .fld input{font-family:'Inter',sans-serif;font-weight:500;font-size:16px;padding:11px 12px}
.pform fieldset{border:0;margin:6px 0 12px}
.pform legend{font-size:11px;color:var(--mut);text-transform:uppercase;letter-spacing:.07em;font-weight:600;margin-bottom:6px}
.choice{display:flex;gap:10px;align-items:center;border:1.5px solid var(--line);border-radius:12px;padding:12px 14px;margin-top:8px;cursor:pointer;font-weight:600;font-size:15px;line-height:1.35}
.choice:has(input:checked){border-color:var(--orange);background:#fff8ee}
.choice input{width:18px;height:18px;accent-color:var(--orange-d);flex:none}
.dealbox{display:flex;gap:10px;align-items:flex-start;font-size:14px;color:#54524b;margin:4px 0 16px;cursor:pointer;line-height:1.45}
.dealbox input{width:18px;height:18px;margin-top:2px;accent-color:var(--orange-d);flex:none}
.pform .btn{width:100%;justify-content:center;font-size:16px;padding:15px 26px}
.pform .btn[disabled]{opacity:.6;cursor:wait;transform:none}
.consent{font-size:12px;color:var(--mut);margin-top:12px;line-height:1.5}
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
.lastline{margin-top:28px;color:var(--mut)}
.bookbtns{display:flex;flex-wrap:wrap;gap:10px;margin-top:14px}
.bookbtns .btn{margin-top:0}
.booksmall{margin-top:28px;padding-top:18px;border-top:1px solid var(--line);max-width:760px}
.booksmall p{font-size:15px;color:var(--mut);margin:0}
.booksmall .bookbtns .btn{font-size:14px;padding:9px 16px}
@media(max-width:560px){.tybox .bookbtns .btn{width:100%;justify-content:center}}
@media(max-width:560px){.wrap{padding:0 18px}.pform{padding:20px 18px}.pacehero{padding:30px 0 40px}.ctaband{padding:36px 22px}.tybox{padding:20px 18px}.tybox .btn{width:100%;justify-content:center}}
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


def shell(up):
    nav, foot, tail = NAV, FOOTER, TAIL
    if up != '../':
        nav, foot, tail = (x.replace('"../', '"' + up) for x in (nav, foot, tail))
    return nav, foot, tail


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
    'UID:pace-live-call-20261201@realquickfunds.com',
    'DTSTAMP:20261201T080000Z',
    f'DTSTART:{CALL_START_UTC}', f'DTEND:{CALL_END_UTC}',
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
nav, foot, tail = shell('../')
pace = head('Free Transactional Funding Playbook + Live Morby Method Call | RealQuick Funds',
            'Get the Transactional Funding Playbook, plus a seat on tonight\'s live Morby method call.',
            '/pace/', '../') + nav + f'''
<header class="pagehero pacehero"><div class="wrap"><div class="grid">
  <div class="intro">
    <div class="k" style="color:var(--orange)">Two free gifts from Paul Brown</div>
    <h1>Get the Transactional Funding Playbook, plus a seat on tonight's live <span class="grad">Morby method call</span></h1>
    <p class="sub">The deals that die waiting on cash don't have to. Here's exactly how we fund EMD, double closes, Morby method and echo deals, and how you can close one this month.</p>
  </div>
  <div class="gifts">
    <div class="gift"><div class="n">1</div><div><h3>Gift 1: The Transactional Funding Playbook (free PDF)</h3>
      <ul>
        <li>How EMD funding, double closes, Morby method funding and echo deals actually work</li>
        <li>A simple example deal for each one, with the numbers laid out</li>
        <li>Which product fits which problem, on one cheat sheet</li>
        <li>The short version on hard money and DSCR</li>
        <li>How funding partners get paid on deals without owning a property</li>
      </ul></div></div>
    <div class="gift"><div class="n">2</div><div><h3>Gift 2: The live Morby method call</h3>
      <p class="when">{PACE_CALL_TIME}</p>
      <p>We'll walk through real Morby method deals live: how the stack is built, where the cash to close comes from and how everyone gets paid. Your join link comes on the next screen and in your email.</p></div></div>
    <div class="proof"><span>1,000+ deals reviewed in the last 12 months</span><span>Funding available nationwide, depending on the state and the deal</span><span>Same day decisions on most deals</span></div>
  </div>
  <form class="pform" id="form" action="/api/pace" method="post" novalidate>
    <h2>Send me both gifts</h2>
    <div class="ferr" id="ferr" role="alert"></div>
    <div class="row2">
      <div class="fld"><label for="p_first">First name</label><div class="inwrap"><input id="p_first" name="firstname" autocomplete="given-name" required maxlength="60"></div></div>
      <div class="fld"><label for="p_last">Last name</label><div class="inwrap"><input id="p_last" name="lastname" autocomplete="family-name" required maxlength="60"></div></div>
    </div>
    <div class="fld"><label for="p_email">Email</label><div class="inwrap"><input id="p_email" name="email" type="email" autocomplete="email" inputmode="email" required maxlength="254"></div></div>
    <div class="fld"><label for="p_phone">Phone (optional)</label><div class="inwrap"><input id="p_phone" name="phone" type="tel" autocomplete="tel" inputmode="tel" maxlength="40"></div></div>
    <fieldset id="p_track">
      <legend>I'm more interested in...</legend>
      <label class="choice"><input type="radio" name="track" value="borrower" required> Get funding for my deals</label>
      <label class="choice"><input type="radio" name="track" value="funder"> Earn by funding or referring deals</label>
    </fieldset>
    <label class="dealbox"><input type="checkbox" name="deal_call" value="1"> <span>I have a deal that needs escrow protected or transactional funding, or I know someone who does. Set up a call to discuss the deal.</span></label>
    <div class="hp" aria-hidden="true"><label>Company website <input name="company_website" tabindex="-1" autocomplete="off"></label></div>
    <input type="hidden" name="page_url" value=""><input type="hidden" name="referrer" value="">
    <input type="hidden" name="utm_source" value=""><input type="hidden" name="utm_medium" value=""><input type="hidden" name="utm_campaign" value=""><input type="hidden" name="utm_term" value=""><input type="hidden" name="utm_content" value="">
    <button class="btn" type="submit" id="p_submit">Send me the Playbook</button>
    <p class="consent">By submitting, you agree to get emails from Real Quick Funds about funding and this call. You can unsubscribe any time. See our <a href="../privacy/">Privacy Policy</a> and <a href="../terms/">Terms</a>.<span id="p_phone_consent" hidden> Because you shared your phone number, you agree Real Quick Funds may contact you at that number about your request.</span></p>
  </form>
</div></div></header>
<div class="content"><div class="wrap">
<div class="ctaband"><h2>Send me both gifts</h2>
<p>{PACE_CALL_TIME}</p>
<a class="btn" href="#form">Send me the Playbook</a></div>
<p style="margin-top:48px;font-size:16px;color:#9a978d;font-style:italic">Nothing on this website is legal advice. It reflects our opinions and our experience. For legal questions, consult your own counsel.</p>
</div></div>
''' + foot + '\n</main>\n' + '''<script>
(function(){
  var f=document.getElementById('form'),err=document.getElementById('ferr'),btn=document.getElementById('p_submit'),LABEL='Send me the Playbook';
  var q=new URLSearchParams(location.search);
  f.page_url.value=location.href.split('#')[0];f.referrer.value=(document.referrer||'').slice(0,500);
  ['utm_source','utm_medium','utm_campaign','utm_term','utm_content'].forEach(function(k){if(q.get(k))f[k].value=q.get(k).slice(0,200)});
  var MSG={firstname:'Please enter your first name.',lastname:'Please enter your last name.',email:'Please enter a valid email.',phone:'Please enter a valid phone number, or leave it blank.',track:'Please choose what you\\'re more interested in.',form:'Something went wrong. Please try again.'};
  function show(m){err.textContent=m;err.classList.add('on');err.scrollIntoView({block:'center',behavior:'smooth'})}
  if(q.get('error'))show(MSG[q.get('error')]||MSG.form);
  var phone=f.phone,pc=document.getElementById('p_phone_consent');
  phone.addEventListener('input',function(){pc.hidden=!phone.value.trim()});
  f.addEventListener('submit',function(e){
    e.preventDefault();err.classList.remove('on');
    if(!f.firstname.value.trim())return show(MSG.firstname);
    if(!f.lastname.value.trim())return show(MSG.lastname);
    if(!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(f.email.value.trim()))return show(MSG.email);
    var d=phone.value.replace(/\\D/g,'');if(phone.value.trim()&&(d.length<7||d.length>15))return show(MSG.phone);
    var t=f.querySelector('input[name=track]:checked');
    if(!t)return show(MSG.track);
    var data={};new FormData(f).forEach(function(v,k){data[k]=v});data.deal_call=f.deal_call.checked;
    btn.disabled=true;btn.textContent='Sending...';
    fetch('/api/pace',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)})
      .then(function(r){return r.json()})
      .then(function(j){
        if(j.ok){if(window.gtag)gtag('event','generate_lead',{lead_source:'pace-burner-2026-12-01',lead_track:t.value});location.href=j.redirect||'/pace/thanks/';return}
        show(j.error||MSG.form);btn.disabled=false;btn.textContent=LABEL;
      })
      .catch(function(){show('We could not reach our server. Please check your connection and try again.');btn.disabled=false;btn.textContent=LABEL});
  });
})();
</script>
''' + tail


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

# ---------------------------------------------------------------- /pace/thanks/
nav, foot, tail = shell('../../')
last_line = f'<p class="lastline">{EMAIL_COPY_LINE}</p>' if EMAIL_COPY_LINE else ''
thanks = head('You\'re in | RealQuick Funds', 'Your Transactional Funding Playbook and live call link.', '/pace/thanks/', '../../') + nav + f'''
<header class="pagehero"><div class="wrap">
  <h1>You're in. Here are <span class="grad">both gifts.</span></h1>
</div></header>
<div class="content"><div class="wrap">
<div class="tybox"><h2>The Transactional Funding Playbook</h2>
<a class="btn" id="pdf_link" href="{PDF_URL}" target="_blank" rel="noopener">Download the Transactional Funding Playbook</a></div>
<div class="tybox"><h2>Tonight's live Morby method call</h2><p class="when">{PACE_CALL_TIME_SHORT}</p>
<a class="btn btn-dark" id="call_link" href="{PACE_CALL_LINK}" target="_blank" rel="noopener">Join the call</a>
<p class="cal">Add to calendar (<a href="{GCAL_URL}" target="_blank" rel="noopener">Google</a> / <a href="{OUTLOOK_URL}" target="_blank" rel="noopener">Outlook</a> / <a href="/pace/live-call.ics" download target="_blank" rel="noopener">.ics</a>)</p></div>
<div class="tybox" id="dealcall" hidden><h2>Let's talk about your deal.</h2><p>Pick a time that works and we'll walk through it with you.</p>
<div class="bookbtns"><a class="btn" data-book="paul" href="{BOOK_PAUL_URL}" target="_blank" rel="noopener">Book a call with Paul</a>
<a class="btn btn-dark" data-book="justin" href="{BOOK_JUSTIN_URL}" target="_blank" rel="noopener">Book a call with Justin</a></div></div>
<div class="tybox" data-track="borrower"><p>Got a deal ready now? Submit it at realquickfunds.com. It takes about two minutes.</p>
<a class="btn" href="{SUBMIT_DEAL_URL}" target="_blank" rel="noopener">Submit a deal</a></div>
<div class="tybox" data-track="funder"><p>Want to see how our funding partners get paid? Look around the Funding Hub.</p>
<a class="btn btn-dark" href="{FUNDING_HUB_URL}" target="_blank" rel="noopener">Visit the Funding Hub</a></div>
<div class="booksmall" id="booksmall"><p>Want to talk through a deal? Book a call any time.</p>
<div class="bookbtns"><a class="btn btn-dark" data-book="paul" href="{BOOK_PAUL_URL}" target="_blank" rel="noopener">Book a call with Paul</a>
<a class="btn btn-dark" data-book="justin" href="{BOOK_JUSTIN_URL}" target="_blank" rel="noopener">Book a call with Justin</a></div></div>
{last_line}
</div></div>
''' + foot + '\n</main>\n' + '''<script>
(function(){
  var q=new URLSearchParams(location.search),track=q.get('track');
  /* Deal box checked: big booking block up top; otherwise the small one at the bottom. */
  if(q.get('deal')==='1'){document.getElementById('dealcall').hidden=false;document.getElementById('booksmall').hidden=true}
  /* Show the block for their track; if the track is unknown, show both. */
  if(track==='borrower'||track==='funder')document.querySelectorAll('[data-track]').forEach(function(el){el.hidden=el.getAttribute('data-track')!==track});
  function ev(name,p){if(window.gtag)gtag('event',name,p||{})}
  ev('playbook_signup',{lead_track:track||'unknown',deal_call_requested:q.get('deal')==='1'});
  document.getElementById('pdf_link').addEventListener('click',function(){ev('playbook_pdf_click',{lead_track:track||'unknown'})});
  document.getElementById('call_link').addEventListener('click',function(){ev('live_call_click',{lead_track:track||'unknown'})});
  document.querySelectorAll('[data-book]').forEach(function(a){a.addEventListener('click',function(){ev('deal_call_booking_click',{lead_track:track||'unknown',booked_with:a.getAttribute('data-book'),deal_call_requested:q.get('deal')==='1'})})});
})();
</script>
''' + tail
thanks = force_blank_anchors(thanks)

import os
os.makedirs('pace/thanks', exist_ok=True)
open('pace/index.html', 'w').write(pace)
open('pace/thanks/index.html', 'w').write(thanks)
open('pace/live-call.ics', 'w', newline='').write(ICS)
for name, html in (('pace', pace), ('thanks', thanks), ('ics', ICS)):
    assert '—' not in html, f'em-dash in {name}'
    assert 'partner lender' not in html.lower(), f'"partner lenders" in {name}'
    assert 'PACE_' not in html and 'TODO-LILA' not in html, f'unfilled placeholder in {name}'
for a in re.findall(r'<a\b[^>]*>', thanks, re.I):
    assert 'target="_blank"' in a and 'noopener' in a, f'thanks anchor missing new-tab attrs: {a}'
print('built pace/index.html, pace/thanks/index.html and pace/live-call.ics')
