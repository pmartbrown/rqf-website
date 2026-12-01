#!/usr/bin/env python3
"""Builds /pace/index.html and /pace/thanks/index.html from the double-close page
shell (head CSS, nav, footer, Get Funded modal, site script).
Run from the repo root: python3 src/build_pace.py

Placeholders still to fill (search for them): PACE_CALL_TIME, PACE_CALL_LINK,
PACE_BOOKING_URL, TODO-LILA."""
import re

src = open('double-close/index.html').read()
HEAD_START = src[:src.index('<title>')]
STYLE = re.search(r'<style>.*?</style>', src, re.S).group(0)
FONTS = src[src.index('<link rel="preconnect"'):src.index('<style>')]
NAV = re.search(r'<nav>.*?</nav>', src, re.S).group(0)
FOOTER = re.search(r'<footer id="contact">.*?</footer>', src, re.S).group(0)
TAIL = src[src.index('<!-- GET FUNDED MODAL -->'):]
# House rule for this page: no em-dashes anywhere in the rendered page.
TAIL = TAIL.replace(' — ', ' - ').replace('—', '-')

PACE_CSS = '''<style>
.pacehero{padding:48px 0 56px}
.pacehero .grid{display:grid;grid-template-columns:1.05fr 1fr;gap:48px;align-items:start}
@media(max-width:900px){.pacehero .grid{grid-template-columns:1fr;gap:28px}}
.gifts{display:grid;gap:12px;margin-top:22px}
.gift{display:flex;gap:14px;align-items:flex-start;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);border-radius:16px;padding:16px 18px}
.gift .n{flex:none;width:34px;height:34px;border-radius:10px;background:var(--orange);color:#141311;font-family:var(--disp);font-weight:800;display:flex;align-items:center;justify-content:center}
.gift h3{font-family:var(--disp);font-size:17px;color:#fff;font-weight:800;line-height:1.3}
.gift p{font-size:14px;color:#b3b1a9;margin-top:2px}
.ph{background:#fff2df;color:#8a4b00;border:1px dashed #e07f00;border-radius:6px;padding:0 6px;font-family:var(--mono);font-size:.85em;white-space:nowrap}
.pform{background:#fff;border-radius:24px;padding:26px;box-shadow:0 50px 110px -30px rgba(0,0,0,.75);color:var(--ink)}
.pform h2{font-family:var(--disp);font-size:22px;font-weight:800;line-height:1.2}
.pform .msub{font-size:14px;color:var(--mut);margin:4px 0 16px}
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
.offer{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-top:18px;max-width:1080px}
@media(max-width:900px){.offer{grid-template-columns:1fr 1fr}}
@media(max-width:480px){.offer{grid-template-columns:1fr}}
.offer div{background:#fff;border:1px solid var(--line);border-radius:14px;padding:16px 18px}
.offer b{font-family:var(--disp);display:block}
.offer span{font-size:13.5px;color:#54524b}
.todo{font-size:12px;color:#8a4b00;font-family:var(--mono)}
.tybox{background:#fff;border:1px solid var(--line);border-radius:20px;padding:24px;max-width:760px;margin-top:16px;box-shadow:0 20px 50px -30px rgba(21,20,18,.25)}
.tybox h2{margin:0 0 6px!important}
.tybox .btn{margin-top:14px}
@media(max-width:560px){.wrap{padding:0 18px}.pform{padding:20px 18px}.pacehero{padding:30px 0 40px}.ctaband{padding:36px 22px}}
</style>
'''

PLACEHOLDER_JS = '''<script>
/* Links still set to a placeholder token are disabled so a half-filled page never sends people to a 404. */
document.querySelectorAll('a[href^="PACE_"]').forEach(function(a){a.removeAttribute('href');a.setAttribute('aria-disabled','true');a.style.opacity='.55';a.style.pointerEvents='none';a.title='Link coming soon';});
</script>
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


# ---------------------------------------------------------------- /pace/
nav, foot, tail = shell('../')
pace = head('Free Transactional Funding Playbook + Live Morby Method Call | RealQuick Funds',
            'Get the free Transactional Funding Playbook and an invite to tonight\'s live Morby method call from RealQuick Funds.',
            '/pace/', '../') + nav + '''
<header class="pagehero pacehero"><div class="wrap"><div class="grid">
  <div>
    <div class="k" style="color:var(--orange)">For Pace Morby's community</div>
    <!-- TODO-LILA: replace hero copy with Lila's final copy from rqf-playbook/page.md -->
    <h1>Two free gifts to get your next deal <span class="grad">funded.</span></h1>
    <p class="sub" style="max-width:560px">You heard about RealQuick Funds on Pace's call. Grab the playbook we use to fund creative deals, then join us live tonight to walk through real Morby method deals.</p>
    <div class="gifts">
      <div class="gift"><div class="n">1</div><div><h3>The Transactional Funding Playbook (PDF)</h3><p>How double closes, EMD funding, the Stack Method and the Echo Method get funded, step by step, with no money of your own.</p></div></div>
      <div class="gift"><div class="n">2</div><div><h3>Invite to tonight's live Morby method call</h3><p>Tonight at <span class="ph" data-placeholder="PACE_CALL_TIME">PACE_CALL_TIME</span>. Bring your deal questions. The link arrives on the next page.</p></div></div>
    </div>
    <p class="micro">Same-day decisions on most deals &middot; funding in all 50 states &middot; no credit pull on transactional funding</p>
  </div>
  <form class="pform" id="form" action="/api/pace" method="post" novalidate>
    <h2>Send me both gifts</h2>
    <div class="msub">Takes 30 seconds. The download link shows right away.</div>
    <div class="ferr" id="ferr" role="alert"></div>
    <div class="fld"><label for="p_name">Name</label><div class="inwrap"><input id="p_name" name="name" autocomplete="name" required maxlength="120"></div></div>
    <div class="fld"><label for="p_email">Email</label><div class="inwrap"><input id="p_email" name="email" type="email" autocomplete="email" inputmode="email" required maxlength="254"></div></div>
    <div class="fld"><label for="p_phone">Phone <span class="hint">optional</span></label><div class="inwrap"><input id="p_phone" name="phone" type="tel" autocomplete="tel" inputmode="tel" maxlength="40"></div></div>
    <fieldset id="p_track">
      <legend>What do you want? (required)</legend>
      <label class="choice"><input type="radio" name="track" value="borrower" required> Get my deals funded</label>
      <label class="choice"><input type="radio" name="track" value="funder"> Earn by funding or referring deals</label>
    </fieldset>
    <label class="dealbox"><input type="checkbox" name="deal_call" value="1"> <span>I have a deal that needs escrow protected or transactional funding, or know someone who does. Set up a call to discuss the deal.</span></label>
    <div class="hp" aria-hidden="true"><label>Company website <input name="company_website" tabindex="-1" autocomplete="off"></label></div>
    <input type="hidden" name="lead_source" value="pace-call-2026-12-01">
    <input type="hidden" name="page_url" value="">
    <input type="hidden" name="utm_source" value=""><input type="hidden" name="utm_medium" value=""><input type="hidden" name="utm_campaign" value=""><input type="hidden" name="utm_term" value=""><input type="hidden" name="utm_content" value="">
    <button class="btn" type="submit" id="p_submit">Get the playbook + call invite</button>
    <p class="consent">By submitting, you agree to our <a href="../privacy/">Privacy Policy</a> and <a href="../terms/">Terms of Use</a>.<span id="p_phone_consent" hidden> Because you shared your phone number, you agree RealQuick Funds may contact you at that number about your request.</span></p>
  </form>
</div></div></header>
<div class="content"><div class="wrap">
<!-- TODO-LILA: body copy below is placeholder until Lila's page.md lands -->
<h2>What's inside the playbook</h2>
<ul><li>When to use a double close vs. an assignment, and how to keep your spread private</li><li>How EMD funding lets you lock up deals without tying up your cash</li><li>How the Stack Method and Echo Method fund Morby-style creative deals</li><li>What escrow protection looks like on a transactional funding deal</li><li>The checklist we use to say yes same day on most deals</li></ul>
<h2>More ways RealQuick Funds funds your deals</h2>
<p>Transactional funding is where most people meet us. When your deal needs a longer runway, RealQuick Funds also lends:</p>
<div class="offer">
  <div><b>Hard money (HML)</b><span>Asset-based loans for flips and value-add projects.</span></div>
  <div><b>DSCR loans</b><span>Long-term rental financing based on the property's income.</span></div>
  <div><b>Ground-up construction</b><span>Financing to build new from the dirt up.</span></div>
  <div><b>RV park lending</b><span>Loans to buy, expand or reposition RV parks.</span></div>
</div>
<h2>Earn by funding or referring deals</h2>
<p>Know investors with deals that need funding, or have capital you want working on short, escrow-protected deals? Pick "Earn by funding or referring deals" above and we'll walk you through how it works.</p>
<div class="ctaband"><h2>Grab both gifts. <span class="grad">Real quick.</span></h2>
<p>The playbook downloads on the next page, along with your link for tonight's call.</p>
<a class="btn" href="#form">Get the playbook</a></div>
<p style="margin-top:48px;font-size:16px;color:#9a978d;font-style:italic">Nothing on this website is legal advice. It reflects our opinions and our experience. For legal questions, consult your own counsel.</p>
</div></div>
''' + foot + '\n</main>\n' + '''<script>
(function(){
  var f=document.getElementById('form'),err=document.getElementById('ferr'),btn=document.getElementById('p_submit');
  var q=new URLSearchParams(location.search);
  f.page_url.value=location.href.split('#')[0];
  ['utm_source','utm_medium','utm_campaign','utm_term','utm_content'].forEach(function(k){if(q.get(k))f[k].value=q.get(k).slice(0,200)});
  var MSG={name:'Please enter your name.',email:'Please enter a valid email.',phone:'Please enter a valid phone number, or leave it blank.',track:'Please choose how you want to work with us.',form:'Something went wrong. Please try again.'};
  function show(m){err.textContent=m;err.classList.add('on');err.scrollIntoView({block:'center',behavior:'smooth'})}
  if(q.get('error'))show(MSG[q.get('error')]||MSG.form);
  var phone=f.phone,pc=document.getElementById('p_phone_consent');
  phone.addEventListener('input',function(){pc.hidden=!phone.value.trim()});
  f.addEventListener('submit',function(e){
    e.preventDefault();err.classList.remove('on');
    if(!f.name.value.trim())return show(MSG.name);
    if(!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(f.email.value.trim()))return show(MSG.email);
    var d=phone.value.replace(/\\D/g,'');if(phone.value.trim()&&(d.length<7||d.length>15))return show(MSG.phone);
    if(!f.querySelector('input[name=track]:checked'))return show(MSG.track);
    var data={};new FormData(f).forEach(function(v,k){data[k]=v});data.deal_call=f.deal_call.checked;
    btn.disabled=true;btn.textContent='Sending...';
    fetch('/api/pace',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)})
      .then(function(r){return r.json()})
      .then(function(j){
        if(j.ok){if(window.gtag)gtag('event','generate_lead',{lead_source:'pace-call-2026-12-01'});location.href=j.redirect||'/pace/thanks/';return}
        show(j.error||MSG.form);btn.disabled=false;btn.textContent='Get the playbook + call invite';
      })
      .catch(function(){show('We could not reach our server. Please check your connection and try again.');btn.disabled=false;btn.textContent='Get the playbook + call invite'});
  });
})();
</script>
''' + PLACEHOLDER_JS + tail

# ---------------------------------------------------------------- /pace/thanks/
nav, foot, tail = shell('../../')
thanks = head('You\'re in | RealQuick Funds', 'Your Transactional Funding Playbook and live call link.', '/pace/thanks/', '../../') + nav + '''
<header class="pagehero"><div class="wrap">
  <div class="k" style="color:var(--orange)">You're in</div>
  <h1>Your gifts are <span class="grad">ready.</span></h1>
  <p class="sub" style="max-width:640px">Download the playbook below and save the link for tonight's live Morby method call.</p>
</div></header>
<div class="content"><div class="wrap">
<div class="tybox"><h2>1. The Transactional Funding Playbook</h2><p>Your free PDF guide to funding creative deals with no money of your own.</p>
<a class="btn" href="../transactional-funding-playbook.pdf" download>Download the playbook (PDF)</a></div>
<div class="tybox"><h2>2. Tonight's live Morby method call</h2><p>Tonight at <span class="ph" data-placeholder="PACE_CALL_TIME">PACE_CALL_TIME</span>. Add it to your calendar and bring your deal questions.</p>
<a class="btn btn-dark" href="PACE_CALL_LINK" target="_blank" rel="noopener" data-placeholder="PACE_CALL_LINK">Join the live call</a></div>
<div class="tybox" id="dealcall" hidden><h2>3. Book your deal call</h2><p>You told us you have a deal that needs escrow protected or transactional funding. Pick a time and we'll go through it with you.</p>
<a class="btn" href="PACE_BOOKING_URL" target="_blank" rel="noopener" data-placeholder="PACE_BOOKING_URL">Book your deal call</a></div>
<h2>While you wait</h2>
<p>See how RealQuick Funds funds a <a href="../../double-close/" style="text-decoration:underline">double close</a>, <a href="../../emd/" style="text-decoration:underline">EMD</a>, the <a href="../../stack/" style="text-decoration:underline">Stack Method</a> and the <a href="../../echo/" style="text-decoration:underline">Echo Method</a>, or check numbers with our <a href="../../calculators/" style="text-decoration:underline">calculators</a>.</p>
</div></div>
''' + foot + '\n</main>\n' + '''<script>
if(new URLSearchParams(location.search).get('deal')==='1')document.getElementById('dealcall').hidden=false;
</script>
''' + PLACEHOLDER_JS + tail

import os
os.makedirs('pace/thanks', exist_ok=True)
open('pace/index.html', 'w').write(pace)
open('pace/thanks/index.html', 'w').write(thanks)
for name, html in (('pace', pace), ('thanks', thanks)):
    assert '—' not in html, f'em-dash in {name}'
print('built pace/index.html and pace/thanks/index.html')
