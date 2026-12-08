"""Run with python3 -m unittest discover -s dot/.config/herdr-app/mods/machines."""
import importlib.util
import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('machine_probe', Path(__file__).with_name('probe.py'))
probe = importlib.util.module_from_spec(spec)
spec.loader.exec_module(probe)


class PiProbeTests(unittest.TestCase):
    def test_managed_pi_includes_laptop_and_only_flags_newer_version(self):
        with tempfile.TemporaryDirectory() as root:
            home = Path(root)
            current = home / '.pi/agent/install/current-version'
            current.parent.mkdir(parents=True)
            current.write_text('1.8.0\n')
            with patch.object(probe, 'HOME', home), patch.object(probe, 'PI_RUNTIME', home / 'runtime'):
                for latest, behind in [('1.7.0', False), ('1.8.0', False), ('1.9.0', True)]:
                    with patch.object(probe.urllib.request, 'urlopen', return_value=io.BytesIO(('{"version":"' + latest + '"}').encode())):
                        self.assertEqual(probe.pi()['behind'], behind)
                with patch.object(probe.urllib.request, 'urlopen', side_effect=OSError('offline')):
                    self.assertIsNone(probe.pi()['latest'])

    def test_offline_runtime_uses_archive_record(self):
        with tempfile.TemporaryDirectory() as root:
            runtime = Path(root)
            (runtime / 'manifest.env').write_text("PI_VERSION='1.8.0'\n")
            with patch.object(probe, 'PI_RUNTIME', runtime), patch.object(probe, 'newest_archive', return_value='pi-v1.8.0-node22-offline-20261208_095123.tar.gz'):
                (runtime / 'archive').write_text('pi-v1.8.0-node22-offline-20261208_095123.tar.gz\n')
                self.assertFalse(probe.pi()['behind'])
                (runtime / 'archive').write_text('older.tar.gz\n')
                self.assertTrue(probe.pi()['behind'])


if __name__ == '__main__':
    unittest.main()
