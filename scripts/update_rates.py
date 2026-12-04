#!/usr/bin/env python3
"""Update assets/rates.json with the latest 5-year Treasury par yield.

Source: U.S. Treasury's official yearly par yield curve XML archive (free, no
API key). Treasury retired the old pages/xml?data=... endpoint in its Dec 2026
site rebuild; this is the file the new Daily Treasury Rates page links to.

Exits non-zero (and leaves rates.json untouched) if the feed is unreachable,
empty, malformed, stale, or the 5-year value is not a plausible rate.
Rewrites rates.json only when the as-of date or the rate changed.
"""
import datetime
import json
import math
import os
import sys
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET

URL = ('https://home.treasury.gov/resource-center/data-chart-center/'
       'interest-rates/daily-treasury-rate-archives/par-yield-curve-rates-%d.xml')
SOURCE = 'U.S. Treasury daily par yield curve (5-year)'
PATH = 'assets/rates.json'
NS = {'d': 'http://schemas.microsoft.com/ado/2007/08/dataservices',
      'm': 'http://schemas.microsoft.com/ado/2007/08/dataservices/metadata'}
MAX_AGE_DAYS = 10          # longest normal gap is a holiday weekend (~4 days)
MIN_RATE, MAX_RATE = 0.0, 25.0


class FeedError(Exception):
    pass


def fetch(year):
    url = URL % year
    req = urllib.request.Request(url, headers={'User-Agent': 'RQF-rates/1.0'})
    try:
        with urllib.request.urlopen(req, timeout=90) as r:
            print('GET %s -> HTTP %d' % (url, r.status))
            return r.read()
    except urllib.error.HTTPError as e:
        print('GET %s -> HTTP %d' % (url, e.code))
        if e.code == 404:
            return None
        raise FeedError('HTTP %d from %s' % (e.code, url))
    except (urllib.error.URLError, OSError) as e:
        raise FeedError('could not reach %s: %s' % (url, e))


def parse(raw):
    try:
        root = ET.fromstring(raw)
    except ET.ParseError as e:
        raise FeedError('feed is not valid XML: %s' % e)
    rows = []
    for p in root.iter('{%s}properties' % NS['m']):
        dt = p.find('d:NEW_DATE', NS)
        y5 = p.find('d:BC_5YEAR', NS)
        if dt is None or not (dt.text or '').strip():
            continue
        if y5 is None or not (y5.text or '').strip():
            continue  # e.g. a row with no 5-year value; skip, don't guess
        try:
            day = datetime.date.fromisoformat(dt.text.strip()[:10])
            val = float(y5.text.strip())
        except ValueError:
            raise FeedError('unreadable row: date=%r 5yr=%r' % (dt.text, y5.text))
        rows.append((day, val))
    return rows


def latest(today, get=fetch):
    raw = get(today.year)
    if raw is None and today.month != 1:
        raise FeedError('Treasury feed for %d not found (HTTP 404)' % today.year)
    rows = parse(raw) if raw is not None else []
    if not rows and today.month == 1:
        # New year's archive may not exist until the first January print.
        raw = get(today.year - 1)
        rows = parse(raw) if raw is not None else []
    if not rows:
        raise FeedError('no 5-year rows in Treasury feed for %d' % today.year)
    return max(rows)


def check(day, val, today, old):
    if not (math.isfinite(val) and MIN_RATE < val < MAX_RATE):
        raise FeedError('5-year value %r is not a plausible rate' % val)
    if day > today + datetime.timedelta(days=1):
        raise FeedError('as-of date %s is in the future' % day)
    if (today - day).days > MAX_AGE_DAYS:
        raise FeedError('latest Treasury row is %s, more than %d days old'
                        % (day, MAX_AGE_DAYS))
    if old.get('as_of') and day.isoformat() < old['as_of']:
        raise FeedError('feed as-of %s is older than committed %s'
                        % (day, old['as_of']))


def load(path):
    if not os.path.exists(path):
        return {}
    with open(path) as f:
        return json.load(f)


def main(path=PATH, get=fetch, now=None):
    now = now or datetime.datetime.now(datetime.timezone.utc)
    today = now.date()
    old = load(path)
    try:
        day, val = latest(today, get)
        check(day, val, today, old)
    except FeedError as e:
        print('ERROR: %s; rates.json left unchanged' % e, file=sys.stderr)
        return 1
    out = {'as_of': day.isoformat(), 'dgs5': round(val, 2), 'source': SOURCE,
           'fetched_at': now.strftime('%Y-%m-%dT%H:%M:%SZ')}
    if old.get('as_of') == out['as_of'] and old.get('dgs5') == out['dgs5']:
        print('unchanged: as_of=%s dgs5=%s' % (out['as_of'], out['dgs5']))
        return 0
    os.makedirs(os.path.dirname(path) or '.', exist_ok=True)
    tmp = path + '.tmp'
    with open(tmp, 'w') as f:
        f.write(json.dumps(out) + '\n')
    os.replace(tmp, path)
    print('updated:', json.dumps(out))
    return 0


if __name__ == '__main__':
    sys.exit(main())
