import json
import os
import runpy
from pathlib import Path
import subprocess
import tempfile
import unittest


STATUS = Path(__file__).resolve().parents[1] / 'factory-status'


class FactoryStatusTest(unittest.TestCase):
    def test_only_recognized_build_activity_is_public(self):
        observe = runpy.run_path(str(STATUS))['build_activity']
        with tempfile.TemporaryDirectory() as tmp:
            proc = Path(tmp)
            for pid, exe, child in [('1', 'flock', '2'), ('2', 'cargo', '3'), ('3', 'check_chat-0123456789abcdef', '')]:
                path = proc / pid
                (path / 'task' / pid).mkdir(parents=True)
                (path / 'task' / pid / 'children').write_text(child)
                (path / 'exe').symlink_to('/bin/' + exe)
            cmd = proc / '2/cmdline'
            cmd.write_bytes(b'cargo\0test\0--workspace\0--\0private\0')
            self.assertEqual(observe(proc / '1'), dict(kind='testing', label='cargo test --workspace · check_chat'))
            cmd.write_bytes(b'cargo\0clippy\0--workspace\0--all-targets\0')
            self.assertEqual(observe(proc / '1')['label'], 'cargo clippy --workspace --all-targets')
            cmd.write_bytes(b'cargo\0private\0')
            self.assertIsNone(observe(proc / '1'))
            self.assertIsNone(observe(proc / 'gone'))

    def test_live_and_reported_metadata(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            env = dict(os.environ, PI_CODING_AGENT_SESSION_DIR=tmp)

            def snapshot():
                raw = subprocess.check_output([STATUS, '--json'], cwd=tmp, env=env, text=True)
                self.assertNotIn('private', raw)
                data = json.loads(raw)
                self.assertEqual(data['version'], 2)
                self.assertTrue(data['host'])
                self.assertIsNone(data['runId'])
                return data['tickets']

            self.assertEqual(snapshot(), [])
            self.assertFalse((root / '.factory').exists())
            state = root / '.factory/state.json'
            state.parent.mkdir()
            state.write_text(json.dumps(dict(owner='control', slots=1, total=1, tickets={
                '7': dict(stage='pilot', pilot_id='child', tree=tmp),
            })))
            log = root / 'session_control.jsonl'
            start = dict(taskId='child', phase='started', title='#7 Build', prompt='private')
            log.write_text(json.dumps(dict(customType='delegate-task', data=start)) + '\n')
            (root / 'session_child.jsonl').write_text(
                '{"message":{"role":"assistant","model":"example","content":"private"}}\n'
                '{"message":{"role":"toolResult","toolName":"read","content":"private"}}\n'
                '{"message":')
            live, = snapshot()
            self.assertEqual((live['title'], live['model'], live['tool']), ('Build', 'example', 'read'))
            self.assertEqual(live['activity']['kind'], 'working')
            self.assertIsNone(live['revision'])
            self.assertIsNone(live['attention'])
            end = dict(start, phase='ended', status='completed', tokens=123, cost=0.01, output='private')
            with log.open('a') as f:
                print(json.dumps(dict(customType='delegate-task', data=end)), file=f)
            done, = snapshot()
            self.assertEqual(done['activity']['kind'], 'reported')
            self.assertEqual((done['stage'], done['detail'], done['tokens']), ('pilot', 'completed', 123))
            with log.open('a') as f:
                print(json.dumps(dict(customType='delegate-task', data=start,
                                      timestamp='2026-01-01T00:00:00Z')), file=f)
            resumed, = snapshot()
            self.assertIsNone(resumed['tool'])
            self.assertIsNone(resumed['tokens'])
            self.assertIsNone(resumed['ended'])

            with (root / 'session_child.jsonl').open('a') as f:
                f.write('\n')
                print(json.dumps(dict(timestamp='2026-01-01T00:00:01Z',
                    message=dict(role='toolResult', toolName='edit', content='private'))), file=f)
            resumed, = snapshot()
            self.assertEqual([e['label'] for e in resumed['recent']], ['Edit completed', 'Pilot resumed'])

            lock = root / 'lslocks'
            lock.write_text('#!/bin/sh\necho "$PPID WRITE /.factory/build.lock"\n')
            lock.chmod(0o755)
            env['PATH'] = tmp + os.pathsep + env['PATH']
            held, = snapshot()
            self.assertEqual(held['detail'], 'holds build lock')
            self.assertEqual(held['activity'], dict(kind='unknown', label='holds build lock'))


if __name__ == '__main__':
    unittest.main()
