"""Deployment regression tests without root, Docker or host mutations."""
import argparse
import importlib.util
import os
from pathlib import Path
import subprocess
import tempfile
from contextlib import nullcontext
from types import SimpleNamespace
import unittest
from unittest.mock import patch, MagicMock

spec = importlib.util.spec_from_file_location('installer', Path(__file__).with_name('install.py'))
installer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(installer)

manifest_spec = importlib.util.spec_from_file_location('release_manifest', Path(__file__).with_name('release-manifest.py'))
release_manifest = importlib.util.module_from_spec(manifest_spec)
manifest_spec.loader.exec_module(release_manifest)


class ReleaseManifestTests(unittest.TestCase):
    def test_normalizes_text_line_endings_and_checks_binary_bytes(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            script = root / 'app.js'
            image = root / 'hero.png'
            files = {'app.js': release_manifest.file_digest(script, b'play();\n'),
                     'hero.png': release_manifest.file_digest(image, b'\x89PNG\r\n')}
            script.write_bytes(b'play();\r\n')
            image.write_bytes(b'\x89PNG\r\n')
            release_manifest.verify_dist(root, {'files': files})

            image.write_bytes(b'\x89PNG\n')
            with self.assertRaisesRegex(ValueError, 'hero.png'):
                release_manifest.verify_dist(root, {'files': files})


class DeploymentTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        (self.root / 'deploy').mkdir()
        (self.root / 'etc').mkdir()
        (self.root / 'units').mkdir()
        original = installer.ROOT
        for name in ('nginx-openmusic.conf', 'openmusic-retention.service', 'openmusic-retention.timer'):
            (self.root / 'deploy' / name).write_text((original / 'deploy' / name).read_text())
        (self.root / '.env.example').write_text((original / '.env.example').read_text())
        for name, value in (('ROOT', self.root), ('CONFIG', self.root / 'etc'),
                            ('SYSTEMD_DIR', self.root / 'units'), ('NGINX_CONFIG', self.root / 'nginx.conf')):
            patcher = patch.object(installer, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        self.args = argparse.Namespace(domain='music.test', cert='/cert.pem', key='/key.pem',
                                       deno='/usr/local/bin/deno', ffmpeg='/usr/local/bin/ffmpeg',
                                       bootstrap_db_roles=False)

    def install(self, run=None, legacy_active=False):
        with patch.object(installer, 'run', run or MagicMock()), \
             patch.object(installer.subprocess, 'run', return_value=MagicMock(returncode=0 if legacy_active else 1)), \
             patch.object(installer, 'verify') as verify:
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
        if os.name == 'posix':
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
            with self.assertRaisesRegex(ValueError, 'PUBLIC_ORIGIN.*does not match'):
                installer.install(self.args)
            run.assert_not_called()
        self.assertFalse((self.root / '.env').exists())

    def test_existing_install_without_dotenv_requires_mariadb_credentials(self):
        self.install()
        env = self.root / '.env'
        env.write_text('')
        with patch.object(installer, 'run') as run:
            with self.assertRaisesRegex(ValueError, 'Missing existing MariaDB credentials.*DB_ROOT_PASSWORD'):
                installer.install(self.args)
            run.assert_not_called()
        self.assertEqual(env.read_text(), '')

    def test_bootstrap_recovers_missing_api_settings_and_generates_role_passwords(self):
        self.install()
        api_path = self.root / 'etc/api.env'
        api = installer.read_env(api_path)
        api['DB_NAME'] = 'custom_database'
        installer.write_env(api_path, api)
        env = self.root / '.env'
        installer.write_env(env, {'DB_ROOT_PASSWORD': 'current-root'})
        self.args.bootstrap_db_roles = True
        self.install()
        values = installer.read_env(env)
        self.assertEqual(values['DB_ROOT_PASSWORD'], 'current-root')
        self.assertEqual(values['DB_PASSWORD'], api['DB_PASSWORD'])
        self.assertEqual(values['DB_NAME'], 'custom_database')
        self.assertTrue(values['DB_MIGRATION_PASSWORD'])
        self.assertTrue(values['DB_BACKUP_PASSWORD'])

    def test_migration_access_denial_suggests_bootstrap_and_stops_install(self):
        def fail_migration(*args, **kwargs):
            if args[-1] == 'backend/migrate.py':
                raise subprocess.CalledProcessError(3, args)

        run = MagicMock(side_effect=fail_migration)
        with self.assertRaisesRegex(ValueError, '1045.*--bootstrap-db-roles.*DB_ROOT_PASSWORD'):
            self.install(run)
        self.assertEqual(run.call_args.args[-1], 'backend/migrate.py')

    def test_invalid_nginx_restores_previous_config(self):
        target = self.root / 'nginx.conf'
        target.write_text('previous configuration')
        def run(*args, **kwargs):
            if args == ('nginx', '-t'):
                raise subprocess.CalledProcessError(1, args)
        with self.assertRaises(subprocess.CalledProcessError):
            self.install(run)
        self.assertEqual(target.read_text(), 'previous configuration')

    def test_failed_nginx_reload_restores_previous_config(self):
        target = self.root / 'nginx.conf'
        target.write_text('previous configuration')

        def fail_reload(*args, **kwargs):
            if args == ('systemctl', 'reload', 'nginx'):
                raise subprocess.CalledProcessError(1, args)

        with self.assertRaises(subprocess.CalledProcessError):
            self.install(fail_reload)
        self.assertEqual(target.read_text(), 'previous configuration')

    def test_environment_is_literal_and_roundtrips(self):
        path = self.root / '.env'
        installer.write_env(path, {'DB_PASSWORD': 'a # b " c'})
        self.assertEqual(installer.read_env(path), {'DB_PASSWORD': 'a # b " c'})
        path.write_text('DB_PASSWORD=$(touch /tmp/never-execute)\n')
        with self.assertRaises(ValueError):
            installer.read_env(path)

    def test_verify_requires_expected_http_statuses(self):
        installer.write_env(self.root / '.env', {})
        with patch.object(installer.subprocess, 'check_output', side_effect=['200', '404', '503']), \
             patch.object(installer, 'run') as run:
            with self.assertRaisesRegex(ValueError, 'expected 401, got 503'):
                installer.verify('music.test')
            run.assert_not_called()

    def test_verify_queries_with_database_cursor(self):
        installer.write_env(self.root / '.env', {})
        with patch.object(installer.subprocess, 'check_output', side_effect=['200', '404', '401']), \
             patch.object(installer, 'run') as run, patch('builtins.print'):
            installer.verify('music.test')
        cursor = MagicMock(spec=['execute'])
        database = SimpleNamespace(database=lambda: nullcontext(cursor))
        with patch.dict('sys.modules', {'database': database}):
            exec(run.call_args.args[-1], {})
        cursor.execute.assert_called_once_with('SELECT id FROM users LIMIT 1')

    def test_install_grants_container_access_before_switching_backend(self):
        run = MagicMock()
        self.install(run, legacy_active=True)
        commands = [call.args for call in run.call_args_list]
        compose = tuple(installer.compose_command())
        grant = commands.index((*compose, 'exec', '-T', 'mariadb', 'sh', installer.DB_ROLES, 'grant-backend'))
        stop = commands.index(('systemctl', 'stop', installer.LEGACY_API))
        start = commands.index((*compose, 'up', '-d', '--wait', '--wait-timeout', '120',
                                '--no-build', '--no-deps', 'backend'))
        disable = commands.index(('systemctl', 'disable', installer.LEGACY_API))
        self.assertLess(grant, stop)
        self.assertLess(stop, start)
        self.assertLess(start, disable)
        self.assertFalse((self.root / 'units' / installer.LEGACY_API).exists())

    def test_role_bootstrap_runs_only_when_requested_and_precedes_migration(self):
        compose = tuple(installer.compose_command())
        bootstrap = (*compose, 'exec', '-T', 'mariadb', 'sh', installer.DB_ROLES, 'bootstrap')
        migration = (str(self.root / '.venv/bin/python'), 'backend/migrate.py')
        run = MagicMock()
        self.install(run)
        self.assertNotIn(bootstrap, [call.args for call in run.call_args_list])

        self.args.bootstrap_db_roles = True
        run.reset_mock()
        self.install(run)
        commands = [call.args for call in run.call_args_list]
        start_db = (*compose, 'up', '-d', '--wait', '--wait-timeout', '120', '--no-build', 'mariadb')
        grant = (*compose, 'exec', '-T', 'mariadb', 'sh', installer.DB_ROLES, 'grant')
        self.assertLess(commands.index(start_db), commands.index(bootstrap))
        self.assertLess(commands.index(bootstrap), commands.index(migration))
        self.assertLess(commands.index(migration), commands.index(grant))

    def test_failed_role_bootstrap_stops_install(self):
        self.args.bootstrap_db_roles = True
        bootstrap = (*installer.compose_command(), 'exec', '-T', 'mariadb', 'sh', installer.DB_ROLES, 'bootstrap')

        def fail_on_bootstrap(*args, **kwargs):
            if args == bootstrap:
                raise subprocess.CalledProcessError(1, args)

        run = MagicMock(side_effect=fail_on_bootstrap)
        with self.assertRaisesRegex(ValueError, 'DB_ROOT_PASSWORD'):
            self.install(run)
        self.assertEqual(run.call_args.args, bootstrap)

    def test_failed_backend_start_restores_active_legacy_service(self):
        def fail_backend(*args, **kwargs):
            if '--no-deps' in args:
                raise subprocess.CalledProcessError(1, args)

        run = MagicMock(side_effect=fail_backend)
        with self.assertRaises(subprocess.CalledProcessError):
            self.install(run, legacy_active=True)
        self.assertEqual(run.call_args_list[-2].args, (*installer.compose_command(), 'stop', 'backend'))
        self.assertEqual(run.call_args.args, ('systemctl', 'start', installer.LEGACY_API))


if __name__ == '__main__':
    unittest.main()
