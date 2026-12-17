"""Exercise the ledger and real Git worktrees, without an agent or tracker."""
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


CONTROL = Path(__file__).resolve().with_name('control.py')


SCRIPTS = CONTROL.parents[4] / 'scripts'


class Factory(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.git('init', '-q', '-b', 'main')
        self.git('config', 'user.email', 'factory@example.invalid')
        self.git('config', 'user.name', 'Test')
        self.git('config', 'commit.gpgsign', 'false')
        (self.root / '.gitignore').write_text('/.factory/\n')
        self.git('add', '.gitignore')
        self.git('commit', '-qm', 'base')

    def git(self, *args, cwd=None):
        subprocess.run(['git', *args], cwd=cwd or self.root, check=True)

    def ctl(self, *args, owner='control', fails=False, stdin=None):
        p = subprocess.run([sys.executable, CONTROL, *args], cwd=self.root, input=stdin,
                           env=dict(os.environ, PI_SESSION_ID=owner), capture_output=True, text=True)
        self.assertEqual(p.returncode != 0, fails, p.stderr or p.stdout)
        return p.stdout

    def snapshot(self):
        return json.loads(subprocess.check_output([SCRIPTS / 'factory-status', '--json'], cwd=self.root,
                          env=dict(os.environ, PI_CODING_AGENT_SESSION_DIR=str(self.root))))

    def publish(self, kind, **fields):
        data = dict(kind=kind, reason='Check results', next='Recheck before continuing', **fields)
        self.ctl('publish', '1', stdin=json.dumps(data))
        status = self.snapshot()
        attention = status['tickets'][0]['attention']
        self.assertEqual(attention['kind'], kind)
        return dict(runId=status['runId'], ticket='1', requestId=attention.get('requestId'))

    def respond(self, request, fails=False):
        raw = request if isinstance(request, bytes) else json.dumps(request).encode()
        p = subprocess.run([SCRIPTS / 'factory-respond'], input=raw, cwd=self.root, capture_output=True)
        self.assertEqual(p.returncode != 0, fails, p.stderr or p.stdout)
        if fails:
            self.assertFalse(p.stdout)
            self.assertNotIn(b'Traceback', p.stderr)
            return
        return json.loads(p.stdout)

    def test_queue_ack_outcome_and_retry(self):
        self.ctl('init', '1', '1', 'work')
        self.reviewed()
        request = self.publish('choice', options=[dict(id='a', label='A'), dict(id='b', label='B')],
                               recommended='a')
        rid = request['requestId']
        for fields in [dict(option='c'), dict(option='a', approve=True), dict(note='approved'),
                       dict(option='a', runId='other'), dict(option='a', ticket='2')]:
            self.respond({**request, **fields}, fails=True)
        self.assertEqual(json.loads(self.ctl('pending')), [])
        answer = dict(request, option='b')
        queued = dict(requestId=rid, state='queued')
        self.assertEqual(self.respond(answer), queued)
        self.assertEqual(self.respond(answer), queued)
        self.assertEqual(json.loads(self.ctl('wake')), dict(runId=request['runId'], queued=[rid]))
        self.ctl('wake', owner='other', fails=True)
        self.respond(dict(request, option='a'), fails=True)
        self.ctl('pending', owner='other', fails=True)
        self.ctl('ack', rid, owner='other', fails=True)
        self.ctl('finish', rid, 'resolved', 'too soon', fails=True)
        pending, = json.loads(self.ctl('pending'))
        self.assertEqual(pending['answer'], {'option': 'b'})
        self.assertEqual(pending['revision'], self.tip())
        self.assertEqual(json.loads(self.ctl('ack', rid))['reply']['state'], 'received')
        self.ctl('ack', rid, fails=True)
        self.assertEqual(self.respond(answer)['state'], 'received')
        self.assertEqual(json.loads(self.ctl('wake'))['queued'], [])
        self.ctl('finish', rid, 'rejected', 'Need independent evidence')
        self.assertEqual(json.loads(self.ctl('pending')), [])
        self.assertEqual(self.respond(answer)['state'], 'rejected')
        ticket, = self.snapshot()['tickets']
        self.assertEqual(ticket['attention']['reply'],
                         dict(state='rejected', option='b', message='Need independent evidence'))
        self.assertEqual((ticket['stage'], ticket['policy']), ('reviewed', 'manual'))
        self.publish('waiting')
        self.respond(answer, fails=True)

    def test_progress_and_dependencies_are_explicit(self):
        self.ctl('init', '1', '1', 'work')
        initial = self.snapshot()
        self.assertTrue(initial['runId'])
        self.assertEqual(initial['tickets'], [])
        tree = self.ready('1')
        self.ctl('blocked', '1', 'looks like a question?')
        self.ctl('progress', '1', 'waiting', 'Awaiting results')
        ticket, = self.snapshot()['tickets']
        self.assertIsNone(ticket['attention'])
        self.assertEqual(ticket['summary'], 'Awaiting results')
        self.assertEqual(ticket['activity']['kind'], 'waiting')
        self.assertTrue(ticket['activity']['observedAt'])
        self.assertEqual(ticket['revision'], self.tip())
        waiting = self.publish('waiting', relatedTicket='2')
        self.assertIsNone(waiting['requestId'])
        self.assertEqual(waiting['runId'], initial['runId'])
        self.ctl('pilot', '1', 'resume')
        self.ctl('task', '1', 'task-1')
        ticket, = self.snapshot()['tickets']
        self.assertIsNone(ticket['attention'])
        self.assertIsNone(ticket['revision'])
        self.assertIsNone(ticket['summary'])
        self.ctl('blocked', '1', 'stopped again')
        self.publish('evidence', instructions='Run checks')
        self.assertEqual(self.snapshot()['tickets'][0]['revision'],
                         subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=tree, text=True).strip())

    def test_evidence_is_bounded_private_data_and_revision_checked(self):
        self.ctl('init', '1', '1', 'work')
        tree = self.reviewed()
        request = self.publish('evidence', instructions='Report checks')
        for raw in [b'{}{}', b'\xff', b'[' * 2000, b' ' * 32769, b'{"note":"a","note":"b"}']:
            self.respond(raw, fails=True)
        for note in ['', '  ', 1, None, ['approved'], 'é' * 2049, '\ud800', '\x00']:
            self.respond(dict(request, note=note), fails=True)
        answer = dict(request, note='approved; touch surprise')
        self.respond(answer)
        self.assertFalse((self.root / 'surprise').exists())
        self.assertNotIn('surprise', json.dumps(self.snapshot()) + self.ctl('status'))
        self.assertEqual(json.loads(self.ctl('pending'))[0]['answer']['note'], answer['note'])
        (tree / 'dirty').touch()
        self.ctl('ack', request['requestId'], fails=True)
        (tree / 'dirty').unlink()
        self.git('commit', '--allow-empty', '-qm', 'changed', cwd=tree)
        self.respond(answer, fails=True)
        self.ctl('ack', request['requestId'], fails=True)
        self.assertEqual(json.loads(self.ctl('pending')), [])
        self.assertIsNone(self.snapshot()['tickets'][0]['attention'])

    def test_confirmation_cannot_authorize_integration(self):
        self.hook('auto')
        self.ctl('init', '1', '1', 'work')
        self.reviewed()
        confirmation = json.dumps(dict(kind='confirmation', reason='Ready?', next='Ask in chat'))
        self.ctl('publish', '1', stdin=confirmation, fails=True)
        self.ctl('manual', '1', 'operator required')
        request = self.publish('confirmation')
        for fields in [dict(requestConfirmation=1), dict(approved=True), dict(note='approved'),
                       dict(requestConfirmation=True, policy='auto')]:
            self.respond({**request, **fields}, fails=True)
        self.respond(dict(request, requestConfirmation=True))
        self.ctl('ack', request['requestId'])
        self.ctl('finish', request['requestId'], 'resolved', 'Asked in chat')
        self.ctl('integrate', '1', self.tip(), 'auto', 'approved', fails=True)
        ticket, = self.snapshot()['tickets']
        self.assertEqual((ticket['policy'], ticket['stage']), ('manual', 'reviewed'))
        self.assertFalse((self.root / '1').exists())

    def test_legacy_run_only_gets_identity_on_owner_write(self):
        self.respond({}, fails=True)
        self.assertFalse((self.root / '.factory').exists())
        self.ctl('init', '1', '1', 'work')
        path = self.root / '.factory/state.json'
        legacy = json.loads(path.read_text())
        del legacy['runId']
        path.write_text(json.dumps(legacy))
        self.assertIsNone(self.snapshot()['runId'])
        self.ctl('reserve', '1', 'pilot-fast', owner='other', fails=True)
        self.assertEqual(json.loads(path.read_text()), legacy)
        self.ctl('reserve', '1', 'pilot-fast')
        self.assertTrue(self.snapshot()['runId'])

    def test_races_takeover_and_next_run(self):
        self.ctl('init', '1', '1', 'work')
        self.reviewed()
        first = self.publish('evidence', instructions='Check')
        request = self.publish('evidence', instructions='Check')
        self.respond(dict(first, note='old'), fails=True)
        answer = dict(request, note='é' * 2048)
        with ThreadPoolExecutor(4) as pool:
            results = list(pool.map(self.respond, [answer] * 4))
            self.assertEqual([r['state'] for r in results], ['queued'] * 4)
            self.assertEqual(len(json.loads(self.ctl('pending'))), 1)
            request = self.publish('evidence', instructions='Again')
            self.ctl('ack', answer['requestId'], fails=True)
            race = pool.submit(subprocess.run, [SCRIPTS / 'factory-respond'], cwd=self.root,
                               input=json.dumps(dict(request, note='race')), capture_output=True, text=True)
            self.ctl('pilot', '1', 'new work')
            if race.result().returncode == 0:
                self.assertEqual(json.loads(race.result().stdout)['state'], 'queued')
        self.assertEqual(json.loads(self.ctl('pending')), [])
        self.ctl('blocked', '1', 'stopped')
        request = self.publish('evidence', instructions='Check')
        self.respond(dict(request, note='pending'))
        self.ctl('takeover', 'control', owner='next')
        self.assertEqual(json.loads(self.ctl('pending', owner='next')), [])
        self.respond(dict(request, note='pending'), fails=True)
        self.ctl('abandoned', '1', 'stopped', owner='next')
        self.ctl('init', '1', '1', 'next run', owner='next')
        self.assertNotEqual(self.snapshot()['runId'], request['runId'])

    def hook(self, policy='manual', verify='true'):
        script = self.root / 'scripts/factory-integration'
        script.parent.mkdir(exist_ok=True)
        script.write_text(f'''#!/bin/sh
case "$1" in
    policy) echo {policy} ;;
    verify) cd "$2" && {verify} ;;
    *) exit 1 ;;
esac
''')
        script.chmod(0o755)
        self.git('add', 'scripts/factory-integration')
        self.git('commit', '-qm', 'set project policy')

    def tip(self, key='1'):
        return json.loads(self.ctl('status'))['tickets'][key]['tip']

    def reviewed(self, key='1', disposition='auto'):
        tree = self.ready(key)
        self.ctl('review', key, 'ready')
        self.ctl('task', key, 'independent-' + key)
        self.ctl('reviewed', key, 'passed', disposition)
        return tree

    def ready(self, key):
        state = json.loads(self.ctl('reserve', key, 'pilot-standard'))
        tree = Path(state['tickets'][key]['tree'])
        self.ctl('pilot', key, 'change one file')
        self.ctl('task', key, 'task-' + key)
        (tree / key).write_text('change\n')
        self.git('add', key, cwd=tree)
        self.git('commit', '-qm', 'change', cwd=tree)
        self.ctl('ready', key, 'checks passed')
        return tree

    def test_holds_capacity_until_verified_merge(self):
        self.ctl('status')
        self.assertFalse((self.root / '.factory').exists())
        self.hook()
        self.ctl('init', '1', '2', 'P1')
        self.ctl('reserve', '../escape', 'pilot-fast', fails=True)
        self.ctl('reserve', '1', 'pilot-fast', owner='other', fails=True)
        self.ready('1')
        self.ctl('init', '2', '2', 'P1', fails=True)
        self.ctl('integrate', '1', self.tip(), 'manual', 'skip review', fails=True)
        state = json.loads(self.ctl('review', '1', 'ready'))
        self.assertIn('+change', Path(state['tickets']['1']['patch']).read_text())
        self.ctl('reviewed', '1', 'no reviewer', fails=True)
        self.ctl('task', '1', 'task-1', fails=True)
        self.ctl('task', '1', 'independent')
        self.ctl('reviewed', '1', 'ok')
        self.ctl('reserve', '2', 'pilot-fast', fails=True)
        self.ctl('integrate', '1', self.tip(), 'auto', 'not authorized', fails=True)
        self.ctl('integrate', '1', 'stale', 'manual', 'approved', fails=True)
        self.assertFalse((self.root / '1').exists())
        self.ctl('integrate', '1', self.tip(), 'manual', 'operator approved')
        self.assertTrue((self.root / '1').exists())
        self.ctl('reserve', '1', 'pilot-fast', fails=True)
        self.ctl('reserve', '2', 'pilot-fast')
        self.ctl('abandoned', '2', 'operator stopped')
        self.ctl('reserve', '3', 'pilot-fast', fails=True)

    def test_postmerge_check_is_manual_and_holds_slot_on_the_landed_revision(self):
        self.hook('auto')
        self.ctl('init', '1', '2', 'work')
        tree = self.reviewed()
        tip = self.tip()
        check = 'After main is pushed, Control will check the hosted build.'
        self.publish('waiting')
        self.ctl('followup', '1', tip, check, fails=True)
        self.ctl('integrate', '1', tip, 'auto', 'still waiting', fails=True)
        self.assertEqual(self.snapshot()['tickets'][0]['attention']['kind'], 'waiting')
        self.ctl('clear', '1')
        self.ctl('followup', '1', 'stale', check, fails=True)
        self.ctl('followup', '1', tip, ' ', fails=True)
        self.ctl('followup', '1', tip, check)
        ticket, = self.snapshot()['tickets']
        self.assertEqual((ticket['stage'], ticket['policy'], ticket['followup']), ('reviewed', 'manual', check))
        self.ctl('verified', '1', tip, 'premature', fails=True)
        self.ctl('integrate', '1', tip, 'auto', 'not allowed', fails=True)
        self.git('commit', '--allow-empty', '-qm', 'other ticket')
        state = json.loads(self.ctl('integrate', '1', tip, 'manual', 'approved with follow-up'))
        landed = state['tickets']['1']['merged_sha']
        self.assertNotEqual(landed, tip)
        self.assertEqual(state['merged'], ['1'])
        self.git('worktree', 'remove', str(tree))
        self.ctl('progress', '1', 'waiting', 'No main run yet')
        request = self.publish('choice', instructions='Push main from the main checkout.',
                               options=[dict(id='done', label='Pushed'), dict(id='later', label='Later')])
        ticket, = self.snapshot()['tickets']
        self.assertEqual((ticket['stage'], ticket['revision'], ticket['followup']), ('postmerge', landed, check))
        self.assertIn('Push main', ticket['attention']['instructions'])
        self.respond(dict(request, option='done'))
        self.ctl('verified', '1', landed, 'unchecked answer', fails=True)
        self.assertEqual(json.loads(self.ctl('pending'))[0]['revision'], landed)
        self.ctl('ack', request['requestId'])
        self.ctl('finish', request['requestId'], 'resolved', 'Checking the build')
        self.ctl('publish', '1', stdin=json.dumps(dict(kind='confirmation', reason='Again?', next='Merge')), fails=True)
        self.ctl('blocked', '1', 'cannot restart merged work', fails=True)
        self.ctl('verified', '1', tip, 'wrong revision', fails=True)
        self.ctl('verified', '1', landed, ' ', fails=True)
        self.ctl('reserve', '2', 'pilot-fast', fails=True)
        self.ctl('init', '1', '1', 'replacement', fails=True)
        self.ctl('verified', '1', landed, 'Hosted build passed')
        ticket, = self.snapshot()['tickets']
        self.assertEqual(ticket['stage'], 'merged')
        self.assertIsNone(ticket['followup'])
        self.ctl('reserve', '2', 'pilot-fast')

    def test_followup_does_not_bypass_checks_or_survive_new_work(self):
        self.hook('auto', 'false')
        self.ctl('init', '1', '1', 'work')
        self.reviewed()
        self.ctl('followup', '1', self.tip(), 'Verify after deployment')
        self.ctl('integrate', '1', self.tip(), 'manual', 'approved', fails=True)
        ticket, = self.snapshot()['tickets']
        self.assertEqual((ticket['stage'], ticket['followup']), ('reviewed', 'Verify after deployment'))
        self.ctl('pilot', '1', 'fix failure')
        ticket = json.loads(self.ctl('status'))['tickets']['1']
        self.assertNotIn('followup', ticket)
        self.assertEqual(ticket['policy'], 'manual')

    def test_auto_verifies_combined_tree_before_landing(self):
        self.hook('auto', 'test -f 1 && test -f newer')
        self.ctl('init', '1', '1', 'P1', 'auto-only')
        self.reviewed()
        (self.root / 'newer').touch()
        self.git('add', 'newer')
        self.git('commit', '-qm', 'other ticket')
        self.ctl('integrate', '1', self.tip(), 'auto', 'all criteria met')
        self.assertTrue((self.root / '1').exists())
        self.git('merge-base', '--is-ancestor', self.tip(), 'HEAD')
        self.assertEqual(json.loads(self.ctl('status'))['merged'], ['1'])

    def test_failed_verification_escalates_and_holds_slot(self):
        self.hook('auto', 'false')
        self.ctl('init', '1', '2', 'P1')
        self.reviewed()
        self.ctl('integrate', '1', self.tip(), 'auto', 'ok', fails=True)
        self.assertFalse((self.root / '1').exists())
        self.ctl('reserve', '2', 'pilot-fast', fails=True)
        self.hook('auto')
        self.ctl('integrate', '1', self.tip(), 'auto', 'retry', fails=True)
        self.ctl('integrate', '1', self.tip(), 'manual', 'operator approved')

    def test_policy_cannot_be_upgraded(self):
        self.hook('auto')
        self.ctl('init', '3', '3', 'all')
        self.reviewed('1', 'manual')
        self.ctl('integrate', '1', self.tip(), 'auto', 'pending desktop', fails=True)
        self.reviewed('2')
        self.hook('manual')
        self.ctl('integrate', '2', self.tip('2'), 'auto', 'revoked', fails=True)
        self.reviewed('3')
        self.hook('auto')
        for key in ('2', '3'):
            self.ctl('integrate', key, self.tip(key), 'auto', 'late opt-in', fails=True)
            self.assertFalse((self.root / key).exists())

    def test_recheck_before_landing(self):
        self.hook('auto', 'touch ../../.factory/revoked')
        hook = self.root / 'scripts/factory-integration'
        hook.write_text(hook.read_text().replace('echo auto', 'test ! -f .factory/revoked && echo auto'))
        self.git('commit', '-qam', 'revoke permission during verification')
        self.ctl('init', '1', '1', 'P1')
        self.reviewed()
        self.ctl('integrate', '1', self.tip(), 'auto', 'complete', fails=True)
        ticket = json.loads(self.ctl('status'))['tickets']['1']
        self.assertIn('policy changed', ticket['escalation'])
        self.assertEqual(ticket['policy'], 'manual')
        self.assertFalse((self.root / '1').exists())

    def test_run_restrictions(self):
        self.ctl('init', '1', '1', 'P1', 'auto-only')
        self.ctl('reserve', '1', 'pilot-fast', fails=True)
        self.hook('auto')
        self.ctl('init', '1', '1', 'P1', 'manual')
        self.reviewed()
        self.ctl('integrate', '1', self.tip(), 'auto', 'not allowed', fails=True)

    def test_review_is_exclusive_and_bound_to_commit(self):
        self.ctl('init', '2', '2', 'all')
        tree = self.ready('1')
        self.ready('2')
        self.ctl('review', '1', 'ready')
        self.ctl('review', '2', 'ready', fails=True)
        self.ctl('task', '1', 'independent')
        self.git('commit', '-qm', 'unexpected', '--allow-empty', cwd=tree)
        self.ctl('reviewed', '1', 'stale', fails=True)
        self.ctl('blocked', '1', 'changed')
        self.ctl('review', '2', 'ready')
        self.ctl('task', '2', 'reviewer-2')
        self.ctl('takeover', 'wrong', owner='next', fails=True)
        self.ctl('takeover', 'control', owner='next')
        self.ctl('reviewed', '2', 'wrong owner', fails=True)
        self.ctl('reviewed', '2', 'approved', owner='next')


if __name__ == '__main__':
    unittest.main()
