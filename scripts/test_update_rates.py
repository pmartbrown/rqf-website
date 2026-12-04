"""Offline tests for update_rates.py.  Run: python3 scripts/test_update_rates.py"""
import datetime
import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import update_rates as ur  # noqa: E402

NOW = datetime.datetime(2026, 12, 3, 22, 20, tzinfo=datetime.timezone.utc)
OLD = {'as_of': '2026-11-30', 'dgs5': 4.76, 'source': ur.SOURCE,
       'fetched_at': '2026-12-01T10:56:29Z'}


def feed(*rows):
    entries = ''.join(
        '<entry><content type="application/xml"><m:properties>'
        '<d:NEW_DATE m:type="Edm.DateTime">%sT00:00:00</d:NEW_DATE>'
        '<d:BC_5YEAR m:type="Edm.Double">%s</d:BC_5YEAR>'
        '</m:properties></content></entry>' % r for r in rows)
    return ('<?xml version="1.0" encoding="utf-8"?>'
            '<feed xmlns:d="%s" xmlns:m="%s" xmlns="http://www.w3.org/2005/Atom">'
            '%s</feed>' % (ur.NS['d'], ur.NS['m'], entries)).encode()


class T(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.path = os.path.join(self.dir, 'rates.json')
        self.write(OLD)

    def write(self, obj):
        with open(self.path, 'w') as f:
            f.write(json.dumps(obj) + '\n')

    def raw(self):
        return open(self.path).read()

    def run_with(self, body, now=NOW):
        return ur.main(self.path, get=lambda year: body(year) if callable(body) else body, now=now)

    def test_updates_to_latest_row(self):
        rc = self.run_with(feed(('2026-12-01', '4.89'), ('2026-12-03', '4.92'),
                                ('2026-12-02', '4.91')))
        self.assertEqual(rc, 0)
        out = json.loads(self.raw())
        self.assertEqual(list(out), ['as_of', 'dgs5', 'source', 'fetched_at'])
        self.assertEqual((out['as_of'], out['dgs5']), ('2026-12-03', 4.92))
        self.assertEqual(out['fetched_at'], '2026-12-03T22:20:00Z')

    def test_no_change_leaves_file_byte_identical(self):
        before = self.raw()
        self.assertEqual(self.run_with(feed(('2026-11-30', '4.76')),
                                       now=NOW.replace(day=2)), 0)
        self.assertEqual(self.raw(), before)

    def assertFailsUntouched(self, body, now=NOW):
        before = self.raw()
        self.assertEqual(self.run_with(body, now), 1)
        self.assertEqual(self.raw(), before)
        self.assertFalse(os.path.exists(self.path + '.tmp'))

    def test_404_fails(self):
        self.assertFailsUntouched(None)

    def test_http_error_fails(self):
        def boom(year):
            raise ur.FeedError('HTTP 503')
        self.assertFailsUntouched(boom)

    def test_html_instead_of_xml_fails(self):
        self.assertFailsUntouched(b'<!doctype html><html><p>404 Page not found')

    def test_empty_feed_fails(self):
        self.assertFailsUntouched(feed())

    def test_non_numeric_fails(self):
        self.assertFailsUntouched(feed(('2026-12-03', 'N/A')))

    def test_implausible_values_fail(self):
        for v in ('0', '-1.2', '99', 'nan', 'inf'):
            self.assertFailsUntouched(feed(('2026-12-03', v)))

    def test_stale_feed_fails(self):
        self.assertFailsUntouched(feed(('2026-11-20', '4.70')))

    def test_older_than_committed_fails(self):
        self.write({**OLD, 'as_of': '2026-12-02'})
        self.assertFailsUntouched(feed(('2026-12-01', '4.89')))

    def test_future_date_fails(self):
        self.assertFailsUntouched(feed(('2026-12-09', '4.90')))

    def test_january_falls_back_to_prior_year(self):
        self.write({**OLD, 'as_of': '2026-12-31'})
        jan = datetime.datetime(2027, 1, 2, 22, 20, tzinfo=datetime.timezone.utc)
        rc = self.run_with(lambda y: None if y == 2027 else feed(('2026-12-31', '4.80')), jan)
        self.assertEqual(rc, 0)

    def test_no_fallback_outside_january(self):
        self.assertFailsUntouched(lambda y: None if y == 2026 else feed(('2025-12-31', '4.0')))


if __name__ == '__main__':
    unittest.main()
