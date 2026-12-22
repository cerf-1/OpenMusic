#!/usr/bin/env python3
"""Install OpenMusic on the documented single-host Linux layout."""
import argparse
from datetime import datetime, timezone
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
CONFIG = Path('/etc/openmusic')
SYSTEMD_DIR = Path('/etc/systemd/system')
NGINX_CONFIG = Path('/etc/nginx/conf.d/openmusic.conf')
PASSWORDS = ('DB_PASSWORD', 'DB_MIGRATION_PASSWORD', 'DB_BACKUP_PASSWORD', 'DB_ROOT_PASSWORD')
DB_ROLES = '/docker-entrypoint-initdb.d/10-openmusic-roles.sh'
LEGACY_API = 'openmusic.service'


def run(*args, **kwargs):
    return subprocess.run(args, check=True, **kwargs)


def read_env(path):
    """Accept literal dotenv values; never execute configuration as shell code."""
    values = {}
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        key, sep, value = line.partition('=')
        if not sep or not re.fullmatch(r'[A-Z][A-Z0-9_]*', key):
            raise ValueError(f'Invalid environment entry in {path}')
        if value[:1] in ('"', "'"):
            if len(value) < 2 or value[-1] != value[0]:
                raise ValueError(f'Invalid quoted value for {key}')
            value = value[1:-1]
        if any(c in value for c in '\\$\r\n\x00'):
            raise ValueError(f'{key}: use a literal value without escapes or interpolation')
        values[key] = value
    return values


def write_env(path, values):
    # Both python-dotenv and systemd accept single-quoted literal values.
    if any("'" in value or '\n' in value or '\r' in value for value in values.values()):
        raise ValueError('Environment values must not contain single quotes or newlines')
    content = ''.join(f"{key}='{value}'\n" for key, value in values.items())
    atomic_write(path, content, 0o600)


def atomic_write(path, content, mode=0o644):
    with tempfile.NamedTemporaryFile(mode='w', dir=path.parent, delete=False) as file:
        temporary = Path(file.name)
        try:
            os.chmod(temporary, mode)
            file.write(content)
            file.close()
            temporary.replace(path)
        finally:
            temporary.unlink(missing_ok=True)


def nginx_config(domain, cert, key):
    return ((ROOT / 'deploy/nginx-openmusic.conf').read_text()
            .replace('music.example.com', domain)
            .replace('/etc/openmusic/tls/fullchain.pem', cert)
            .replace('/etc/openmusic/tls/privkey.pem', key))


def compose_command():
    return ['docker', 'compose', '-f', 'compose.yml', '-f', 'deploy/compose.production.yml']


def deployment_env(values):
    env = {key: value for key, value in os.environ.items()
           if not key.startswith(('DB_', 'TELEGRAM_', 'OPENMUSIC_')) and key != 'APP_ENV'}
    env.update(values, OPENMUSIC_API_ENV_FILE=str(CONFIG / 'api.env'))
    return env


def start_service(compose, env, service, *, no_dependencies=False):
    flags = ['--no-deps'] if no_dependencies else []
    started_at = datetime.now(timezone.utc).isoformat(timespec='milliseconds')
    try:
        run(*compose, 'up', '-d', '--wait', '--wait-timeout', '120', '--no-build', *flags, service, env=env)
    except subprocess.CalledProcessError:
        subprocess.run([*compose, 'logs', '--since', started_at, '--tail', '60', service], env=env, check=False)
        raise


def check(args):
    if not re.fullmatch(r'(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}', args.domain):
        raise ValueError('--domain must be a DNS hostname, e.g. music.example.com')
    if sys.version_info < (3, 12):
        raise ValueError('Python 3.12+ is required')
    if ROOT != Path('/srv/openmusic'):
        raise ValueError('Place the checkout at /srv/openmusic (systemd uses this path)')
    if not Path('/run/systemd/system').is_dir():
        raise ValueError('Linux with systemd is required')
    for command in ('docker', 'nginx', 'systemctl', 'curl', 'openssl', 'useradd'):
        if not shutil.which(command):
            raise ValueError(f'Missing prerequisite: {command}; see DEPLOY.md')
    for name, version, option in (('deno', '2.9.9', '--version'), ('ffmpeg', '8.1.4', '-version')):
        binary = getattr(args, name)
        output = subprocess.check_output([binary, option], text=True, stderr=subprocess.DEVNULL)
        version_pattern = re.escape(version)
        if name == 'ffmpeg':
            # Prebuilt release-branch binaries can include the Git revision and build date.
            version_pattern = rf'n?{version_pattern}(?:-[0-9]+-g[0-9a-f]+)?(?:-[0-9]{{8}})?'
        if not re.match(rf'^{name}(?: version)? {version_pattern}(?:\s|$)', output):
            raise ValueError(f'{name} {version} is required')
    encoders = subprocess.check_output([args.ffmpeg, '-hide_banner', '-encoders'], text=True, stderr=subprocess.DEVNULL)
    if 'libmp3lame' not in encoders:
        raise ValueError('FFmpeg must include libmp3lame')
    for path in (args.cert, args.key):
        if not re.fullmatch(r'/[A-Za-z0-9_./-]+', path) or not Path(path).is_file():
            raise ValueError('TLS paths must be existing absolute paths without spaces or nginx syntax')
    run('openssl', 'x509', '-in', args.cert, '-noout', '-checkend', '0')
    host_check = subprocess.check_output(['openssl', 'x509', '-in', args.cert, '-noout', '-checkhost', args.domain], text=True)
    if 'does match certificate' not in host_check:
        raise ValueError('TLS certificate does not cover the domain')
    cert_pub = subprocess.check_output(['openssl', 'x509', '-in', args.cert, '-pubkey', '-noout'])
    key_pub = subprocess.check_output(['openssl', 'pkey', '-in', args.key, '-passin', 'pass:', '-pubout'], stderr=subprocess.DEVNULL)
    if cert_pub != key_pub:
        raise ValueError('TLS certificate and key do not match')
    run('docker', 'compose', 'version')
    run('docker', 'info', stdout=subprocess.DEVNULL)
    run('python3', '-m', 'venv', '--help', stdout=subprocess.DEVNULL)
    run('python3', 'deploy/release-manifest.py', 'HEAD', '--verify-dist', 'dist', stdout=subprocess.DEVNULL)
    print('Prerequisites OK', flush=True)


def verify(domain):
    compose = compose_command()
    env = deployment_env(read_env(ROOT / '.env'))
    # Exercise local nginx with the public hostname and normal TLS verification,
    # even on hosts without hairpin routing to their public IP.
    base = ['curl', '--silent', '--show-error', '--max-time', '10', '--noproxy', '*',
            '--resolve', f'{domain}:443:127.0.0.1']
    for path, expected in (('/', '200'), ('/docs', '404'), ('/api/v1/auth/me', '401')):
        code = subprocess.check_output(base + ['-o', '/dev/null', '-w', '%{http_code}', f'https://{domain}{path}'], text=True)
        if code != expected:
            raise ValueError(f'HTTPS {path}: expected {expected}, got {code}')
    run('systemctl', 'is-active', '--quiet', 'openmusic-retention.timer')
    run(*compose, 'exec', '-T', 'mariadb', 'healthcheck.sh', '--connect', '--innodb_initialized', env=env)
    run(*compose, 'exec', '-T', '-w', '/app/backend', 'backend', 'python', '-c',
        'from database import database\n'
        'with database() as cursor:\n'
        '    cursor.execute("SELECT id FROM users LIMIT 1")', env=env)
    print(f'Deployed: https://{domain}', flush=True)


def install(args):
    env_path = ROOT / '.env'
    saved = read_env(env_path) if env_path.exists() else {}
    values = read_env(ROOT / '.env.example')
    values.update(saved)
    origin = f'https://{args.domain}'
    api_path = CONFIG / 'api.env'
    previous = read_env(api_path) if api_path.exists() else None
    if previous is not None:
        if previous.get('PUBLIC_ORIGIN') != origin:
            raise ValueError(f'PUBLIC_ORIGIN in {api_path} does not match --domain ({origin}). '
                             'See MANUALLY_DEPLOY.md for a domain change.')
        api_password = previous.get('DB_PASSWORD')
        if not api_password or values.get('DB_PASSWORD') not in ('', api_password):
            raise ValueError(f'DB_PASSWORD differs between {env_path} and {api_path}. '
                             'Restore the current API password before retrying.')
        values['DB_PASSWORD'] = api_password
        for key in ('DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER'):
            if not saved.get(key) and previous.get(key):
                values[key] = previous[key]
        required = ('DB_ROOT_PASSWORD',) if args.bootstrap_db_roles else PASSWORDS
        missing = [key for key in required if not values.get(key)]
        if missing:
            raise ValueError(f'Missing existing MariaDB credentials in {env_path}: {", ".join(missing)}. '
                             'Restore the previous file or use --bootstrap-db-roles with the current root password.')
    for key in PASSWORDS:
        values[key] = values.get(key) or secrets.token_hex(32)
    if len({values[key] for key in PASSWORDS}) != 4:
        raise ValueError('The four database passwords must differ')
    values['APP_ENV'] = 'development'
    values.update(OPENMUSIC_DENO_HOST=Path(args.deno).resolve().as_posix(),
                  OPENMUSIC_FFMPEG_HOST=Path(args.ffmpeg).resolve().as_posix())
    write_env(env_path, values)
    CONFIG.mkdir(mode=0o750, parents=True, exist_ok=True)
    api = {key: value for key, value in values.items() if key in (
        'DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER', 'DB_PASSWORD', 'TELEGRAM_CLIENT_ID', 'TELEGRAM_CLIENT_SECRET')}
    api.update(APP_ENV='production', PUBLIC_ORIGIN=origin, FRONTEND_URL=origin,
               ALLOWED_ORIGINS=origin, TELEGRAM_CALLBACK_URL=origin + '/api/v1/auth/telegram/callback',
               OPENMUSIC_DENO=values['OPENMUSIC_DENO_HOST'], OPENMUSIC_FFMPEG=values['OPENMUSIC_FFMPEG_HOST'])
    # Preserve credentials configured directly in the service environment on retry.
    if previous is not None:
        for key in ('TELEGRAM_CLIENT_ID', 'TELEGRAM_CLIENT_SECRET'):
            api[key] = previous.get(key, api.get(key, ''))
    write_env(api_path, api)
    if subprocess.run(['id', 'openmusic'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode:
        run('useradd', '--system', '--user-group', '--home-dir', '/nonexistent', '--shell', '/usr/sbin/nologin', 'openmusic')
    run('python3', '-m', 'venv', '.venv')
    python = str(ROOT / '.venv/bin/python')
    run(python, '-m', 'pip', 'install', '-r', 'backend/requirements.txt')
    compose = compose_command()
    env = deployment_env(values)
    run(*compose, 'config', '--quiet', env=env)
    run(*compose, 'build', 'mariadb', 'backend', env=env)
    start_service(compose, env, 'mariadb')
    if args.bootstrap_db_roles:
        try:
            run(*compose, 'exec', '-T', 'mariadb', 'sh', DB_ROLES, 'bootstrap', env=env)
        except subprocess.CalledProcessError as error:
            raise ValueError('Database role bootstrap failed. Check the MariaDB error above and ensure '
                             'DB_ROOT_PASSWORD in .env matches the existing volume.') from error
    try:
        run(python, 'backend/migrate.py', env=env)
    except subprocess.CalledProcessError as error:
        # migrate.py reserves exit status 3 for MariaDB access denial.
        if error.returncode == 3:
            hint = ('Check DB_HOST, DB_PORT and DB_CLIENT_HOST in .env.' if args.bootstrap_db_roles else
                    'Restore the current migration credentials in .env, or retry with --bootstrap-db-roles '
                    'and the current DB_ROOT_PASSWORD for this volume.')
            raise ValueError(f'MariaDB denied the migration login (1045). {hint}') from error
        raise
    run(*compose, 'exec', '-T', 'mariadb', 'sh', DB_ROLES, 'grant', env=env)
    run(*compose, 'exec', '-T', 'mariadb', 'sh', DB_ROLES, 'grant-backend', env=env)
    for name in ('openmusic-retention.service', 'openmusic-retention.timer'):
        shutil.copyfile(ROOT / 'deploy' / name, SYSTEMD_DIR / name)
    run('systemctl', 'daemon-reload')
    legacy_active = subprocess.run(['systemctl', 'is-active', '--quiet', LEGACY_API]).returncode == 0
    if legacy_active:
        run('systemctl', 'stop', LEGACY_API)
    try:
        start_service(compose, env, 'backend', no_dependencies=True)
        configure_nginx(args)
        run('systemctl', 'enable', '--now', 'openmusic-retention.timer')
        verify(args.domain)
    except (OSError, ValueError, subprocess.CalledProcessError):
        if legacy_active:
            run(*compose, 'stop', 'backend', env=env)
            run('systemctl', 'start', LEGACY_API)
        raise
    if legacy_active or (SYSTEMD_DIR / LEGACY_API).is_file():
        run('systemctl', 'disable', LEGACY_API)


def configure_nginx(args):
    target = NGINX_CONFIG
    previous_nginx = target.read_text() if target.exists() else None
    atomic_write(target, nginx_config(args.domain, args.cert, args.key))
    try:
        run('nginx', '-t')
        run('systemctl', 'enable', '--now', 'nginx')
        run('systemctl', 'reload', 'nginx')
    except (OSError, subprocess.CalledProcessError):
        if previous_nginx is None:
            target.unlink()
        else:
            atomic_write(target, previous_nginx)
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=('check', 'install', 'verify'))
    parser.add_argument('--domain', required=True)
    parser.add_argument('--cert', default='/etc/openmusic/tls/fullchain.pem')
    parser.add_argument('--key', default='/etc/openmusic/tls/privkey.pem')
    parser.add_argument('--deno', default=shutil.which('deno') or '/usr/local/bin/deno')
    parser.add_argument('--ffmpeg', default=shutil.which('ffmpeg') or '/usr/local/bin/ffmpeg')
    parser.add_argument('--bootstrap-db-roles', action='store_true',
                        help='For install, reconcile host-side MariaDB roles and passwords with .env before migration')
    args = parser.parse_args()
    if args.bootstrap_db_roles and args.action != 'install':
        parser.error('--bootstrap-db-roles requires install')
    os.chdir(ROOT)
    if os.geteuid() != 0:
        parser.error('Run with sudo (reads TLS keys and manages system services)')
    try:
        if args.action == 'verify':
            verify(args.domain)
        else:
            check(args)
            if args.action == 'install':
                install(args)
    except (ValueError, OSError, subprocess.CalledProcessError) as error:
        print(f'Deployment failed: {error}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
