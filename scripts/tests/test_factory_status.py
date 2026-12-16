import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest


STATUS = Path(__file__).resolve().parents[1] / 'factory-status'


class FactoryStatusTest(unittest.TestCase):
    def test_live_and_reported_metadata(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            env = dict(os.environ, PI_CODING_AGENT_SESSION_DIR=tmp)

            def snapshot():
                raw = subprocess.check_output([STATUS, '--json'], cwd=tmp, env=env, text=True)
                self.assertNotIn('private', raw)
                return json.loads(raw)['tickets']

            self.assertEqual(snapshot(), [])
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
            end = dict(start, phase='ended', status='completed', tokens=123, cost=0.01, output='private')
            with log.open('a') as f:
                print(json.dumps(dict(customType='delegate-task', data=end)), file=f)
            done, = snapshot()
            self.assertEqual((done['stage'], done['detail'], done['tokens']), ('pilot', 'completed', 123))


if __name__ == '__main__':
    unittest.main()
