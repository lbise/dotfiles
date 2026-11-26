"""The buildbot line parser: python3 -m unittest gitea_test (in this folder)."""

import unittest

from gitea import runs

# Raw description end of andromeda/rom PR 5968, plus lines from other PRs.
BODY = '''- [ ] History refactored\n\n<!-- buildbot-builds -->
**Builds from `bb` comments**

- ✅ 2026-11-25 18:30 · to4-dmtx_reg_ub3 · success · [#145](https://buildbot.corp.ads/buildbot/#/builders/1330/builds/145)
<!-- /buildbot-builds -->
'''


class Runs(unittest.TestCase):
    def test_pr_5968(self):
        self.assertEqual(runs(BODY), [{'ok': True, 'at': '2026-11-25 18:30', 'builder': 'to4-dmtx_reg_ub3', 'result': 'success',
                                       'build': 145, 'url': 'https://buildbot.corp.ads/buildbot/#/builders/1330/builds/145'}])

    def test_failure_cancelled_commit_and_plain(self):
        text = '\n'.join([
            '- ❌ 2026-10-06 14:12 · to5-pm_reg_pevb · failure · `bcff0186` · [#4](https://b/builds/4) not related',
            '- ⏹️ 2026-11-25 15:41 · to5-pm_reg_fpga · cancelled · [#19](https://b/builds/19)',
            '✅ 2026-11-25 18:30 · to4-dmtx_reg_ub3 · success · #145',
            'bb to4 dmtx_reg_ub3',
        ])
        self.assertEqual([(r['ok'], r['builder'], r['result'], r['build'], r.get('url')) for r in runs(text)], [
            (False, 'to5-pm_reg_pevb', 'failure', 4, 'https://b/builds/4'),
            (None, 'to5-pm_reg_fpga', 'cancelled', 19, 'https://b/builds/19'),
            (True, 'to4-dmtx_reg_ub3', 'success', 145, None),
        ])

    def test_last_line_per_builder_and_build_wins(self):
        text = ('- ❌ 2026-11-25 18:00 · b · failure · #1\n'
                '- ✅ 2026-11-25 18:30 · b · success · #1\n'
                '- ✅ 2026-11-25 19:00 · b · success · #2')
        self.assertEqual([(r['build'], r['result']) for r in runs(text)], [(1, 'success'), (2, 'success')])

    def test_no_text(self):
        self.assertEqual(runs(None), [])


if __name__ == '__main__':
    unittest.main()
