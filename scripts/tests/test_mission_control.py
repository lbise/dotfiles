"""Exercise the real shard and inbox. Set DROVX_BIN to a drovx build for the UI test."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[2]
SHARDS = ROOT / 'dot/.config/drovx/shards'
CONTROL = ROOT / 'dot/.agents/skills/factory/control.py'
DROVX = os.environ.get('DROVX_BIN') or shutil.which('drovx')


class MissionControl(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)
        self.repo = self.home / 'gitrepo/drovx'
        self.repo.mkdir(parents=True)
        (self.home / '.scripts').symlink_to(ROOT / 'scripts')
        self.env = dict(os.environ, HOME=tmp.name, DROVX_HOME=tmp.name + '/app',
                        DROVX_SHARDS=str(SHARDS), DROVX_FACTORY_HOST='',
                        PI_CODING_AGENT_SESSION_DIR=tmp.name + '/sessions', PI_SESSION_ID='fixture')

    def cmd(self, *args, stdin=None):
        return subprocess.check_output(args, cwd=self.repo, env=self.env, input=stdin, text=True)

    def test_remote_reply_is_stdin_not_shell_text(self):
        ssh = self.home / 'ssh'
        ssh.write_text('#!/bin/bash\nset -eu\nprintf "%s\\n" "$@" > "$HOME/args"\nwhile IFS= read -r line; do printf "%s\\n" "$line"; done\n')
        ssh.chmod(0o700)
        self.env.update(PATH=str(self.home) + ':' + self.env['PATH'], DROVX_FACTORY_HOST='test-host')
        payload = json.dumps(dict(note="quote ' $() \n · test"))
        output = self.cmd('bash', SHARDS / 'mission-control/snapshot.sh', 'respond', payload)
        self.assertEqual(output, payload + '\n')
        args = (self.home / 'args').read_text().splitlines()
        self.assertNotIn('-n', args)
        self.assertNotIn(payload, args)
        self.assertEqual(args[-2:], ['test-host', 'cd "$HOME/gitrepo/drovx" && "$HOME/.scripts/factory-respond"'])

    @unittest.skipUnless(DROVX, 'Set DROVX_BIN to test the shard')
    def test_operator_path(self):
        def ctl(*args, **kwargs):
            return json.loads(self.cmd('python3', CONTROL, *args, **kwargs))

        def render(*keys):
            events = [dict(t=0.6 + 0.5 * i, **(dict(type='click', key=k) if isinstance(k, str) else k))
                      for i, k in enumerate(keys)]
            script = self.home / 'input.json'
            tree = self.home / 'tree.json'
            script.write_text(json.dumps(events))
            self.cmd(Path(DROVX).resolve(), 'check', 'mission-control', '--size', '900x640',
                     '--script', script, '--out', self.home / 'check.png', '--tree', tree)
            return tree.read_text()

        self.cmd('git', 'init', '-q', '-b', 'main')
        (self.repo / '.gitignore').write_text('/.factory/\n')
        hook = self.repo / 'scripts/factory-integration'
        hook.parent.mkdir()
        hook.write_text('#!/bin/sh\n[ "$1" = verify ]\n')
        hook.chmod(0o700)
        self.cmd('git', 'add', '.gitignore', 'scripts')
        self.cmd('git', '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'base')
        ctl('init', '1', '1', 'test', 'manual')
        ctl('reserve', '7', 'pilot-standard')
        ctl('pilot', '7', 'test')
        ctl('task', '7', 'child')
        self.cmd('git', '-C', '.factory/trees/7', '-c', 'user.name=Test', '-c',
                 'user.email=test@example.invalid', 'commit', '--allow-empty', '-qm', 'change')
        ctl('ready', '7', 'ready')
        ctl('review', '7', 'read only')
        ctl('task', '7', 'reviewer')
        ctl('reviewed', '7', 'passed', 'manual')
        tip = ctl('status')['tickets']['7']['tip']
        check = 'Check the hosted build when main is pushed.'
        ctl('followup', '7', tip, check)
        for question, answer in [
            (dict(kind='choice', instructions='Connect the test board.',
                  options=[dict(id='a', label='Connected'), dict(id='b', label='Not available')]), dict(option='b')),
            (dict(kind='choice', options=[dict(id='a', label='Plan A'), dict(id='b', label='Plan B')],
                  recommended='a'), dict(option='b')),
            (dict(kind='evidence', instructions='Run the test'), dict(note='GPU 31 ms')),
            (dict(kind='confirmation'), dict(requestConfirmation=True)),
        ]:
            ctl('publish', '7', stdin=json.dumps(dict(reason='Test request', next='Recheck', **question)))
            request = ctl('status')['inbox']['7']['requestId']
            actions = []
            if 'option' in answer:
                actions = ['option:b']
            if 'note' in answer:
                actions = ['mission-control:' + request, dict(type='type', text=answer['note'])]
            if question['kind'] == 'choice' and 'instructions' in question:
                tree = render()
                self.assertIn('Connect the test board.', tree)
                self.assertIn('Send update', tree)
                self.assertIn('AFTER THE LOCAL MERGE', tree)
                self.assertIn(check, tree)
            tree = render(*actions, 'send:7')
            self.assertIn('Queued', tree)
            entry, = ctl('pending')
            self.assertEqual(entry['answer'], answer)
            self.assertEqual(entry['question']['requestId'], request)
            ctl('ack', request)
            ctl('finish', request, 'resolved', 'Checked the response')
        tree = render()
        self.assertIn('Checked the response', tree)
        self.assertIn('Reviewed', tree)
        self.assertIn('Branch commit ', tree)
        self.assertIn('REPLY · RESOLVED', tree)
        self.assertEqual(ctl('status')['tickets']['7']['stage'], 'reviewed')
        landed = ctl('integrate', '7', tip, 'manual', 'approved')['tickets']['7']['merged_sha']
        tree = render()
        self.assertIn('Merged locally', tree)
        self.assertIn('Checks pending', tree)
        self.assertIn('STILL TO VERIFY', tree)
        self.assertIn(check, tree)
        self.assertNotIn('send:7', tree)
        ctl('verified', '7', landed, 'Hosted build passed')
        tree = render()
        self.assertNotIn(check, tree)
        self.assertIn('0/1 slots', tree)


if __name__ == '__main__':
    unittest.main()
