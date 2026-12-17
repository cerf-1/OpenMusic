"""Deployment regression tests without root, Docker or host mutations."""
import argparse
import importlib.util
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch, MagicMock

spec = importlib.util.spec_from_file_location('installer', Path(__file__).with_name('install.py'))
installer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(installer)


class DeploymentTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        (self.root / 'deploy').mkdir()
        (self.root / 'etc').mkdir()
        (self.root / 'units').mkdir()
        original = installer.ROOT
        for name in ('nginx-openmusic.conf', 'openmusic.service', 'openmusic-retention.service', 'openmusic-retention.timer'):
            (self.root / 'deploy' / name).write_text((original / 'deploy' / name).read_text())
        (self.root / '.env.example').write_text((original / '.env.example').read_text())
        for name, value in (('ROOT', self.root), ('CONFIG', self.root / 'etc'),
                            ('SYSTEMD_DIR', self.root / 'units'), ('NGINX_CONFIG', self.root / 'nginx.conf')):
            patcher = patch.object(installer, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        self.args = argparse.Namespace(domain='music.test', cert='/cert.pem', key='/key.pem',
                                       deno='/usr/local/bin/deno', ffmpeg='/usr/local/bin/ffmpeg')

    def install(self, run=None):
        with patch.object(installer, 'run', run or MagicMock()), \
             patch.object(installer.subprocess, 'run'), \
             patch.object(installer.urllib.request, 'urlopen') as request, \
             patch.object(installer, 'verify') as verify:
            request.return_value.__enter__.return_value.status = 200
            installer.install(self.args)
            return verify

    def test_install_separates_secrets_and_retry_preserves_passwords(self):
        self.install().assert_called_once_with('music.test')
        values = installer.read_env(self.root / '.env')
        self.assertEqual(len({values[key] for key in installer.PASSWORDS}), 4)
        self.assertTrue(all(len(values[key]) == 64 for key in installer.PASSWORDS))
        api_path = self.root / 'etc/api.env'
        api = installer.read_env(api_path)
        self.assertEqual(api['DB_PASSWORD'], values['DB_PASSWORD'])
        self.assertNotIn('DB_ROOT_PASSWORD', api)
        self.assertNotIn('DB_MIGRATION_PASSWORD', api)
        self.assertNotIn('DB_BACKUP_PASSWORD', api)
        self.assertEqual(api_path.stat().st_mode & 0o777, 0o600)
        self.assertEqual((self.root / '.env').stat().st_mode & 0o777, 0o600)
        api['TELEGRAM_CLIENT_SECRET'] = 'preserve-me'
        installer.write_env(api_path, api)
        self.install()
        self.assertEqual(installer.read_env(self.root / '.env'), values)
        self.assertEqual(installer.read_env(api_path)['TELEGRAM_CLIENT_SECRET'], 'preserve-me')
        config = (self.root / 'nginx.conf').read_text()
        self.assertIn('ssl_certificate /cert.pem;', config)
        self.assertIn('proxy_set_header Host music.test;', config)
        self.assertNotIn('music.example.com', config)
        self.assertIn('$remote_addr', config)

    def test_conflicting_existing_service_aborts_before_mutations(self):
        installer.write_env(self.root / 'etc/api.env', {'PUBLIC_ORIGIN': 'https://other.test'})
        with patch.object(installer, 'run') as run:
            with self.assertRaisesRegex(ValueError, 'Existing api.env differs'):
                installer.install(self.args)
            run.assert_not_called()
        self.assertFalse((self.root / '.env').exists())

    def test_invalid_nginx_restores_previous_config(self):
        target = self.root / 'nginx.conf'
        target.write_text('previous configuration')
        def run(*args, **kwargs):
            if args == ('nginx', '-t'):
                raise subprocess.CalledProcessError(1, args)
        with self.assertRaises(subprocess.CalledProcessError):
            self.install(run)
        self.assertEqual(target.read_text(), 'previous configuration')

    def test_environment_is_literal_and_roundtrips(self):
        path = self.root / '.env'
        installer.write_env(path, {'DB_PASSWORD': 'a # b " c'})
        self.assertEqual(installer.read_env(path), {'DB_PASSWORD': 'a # b " c'})
        path.write_text('DB_PASSWORD=$(touch /tmp/never-execute)\n')
        with self.assertRaises(ValueError):
            installer.read_env(path)

    def test_verify_requires_expected_http_statuses(self):
        with patch.object(installer.subprocess, 'check_output', side_effect=['200', '404', '503']), \
             patch.object(installer, 'run') as run:
            with self.assertRaisesRegex(ValueError, 'expected 401, got 503'):
                installer.verify('music.test')
            run.assert_not_called()


if __name__ == '__main__':
    unittest.main()
