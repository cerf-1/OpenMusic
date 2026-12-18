"""Short, bounded MariaDB transactions, independent of the music resolver."""
import os
from contextlib import contextmanager
import pymysql
import settings  # Load the project .env for direct migration runs.


@contextmanager
def database(*, migrator=False):
    role = 'DB_MIGRATION' if migrator else 'DB'
    if migrator and (not os.getenv(role + '_USER') or not os.getenv(role + '_PASSWORD')):
        raise RuntimeError('Set DB_MIGRATION_USER and DB_MIGRATION_PASSWORD')
    statement_timeout = 300 if migrator else 4
    connection = pymysql.connect(
        host=os.getenv('DB_HOST', '127.0.0.1'), port=int(os.getenv('DB_PORT', '3306')),
        user=os.getenv(role + '_USER', 'openmusic'), password=os.getenv(role + '_PASSWORD', ''),
        database=os.getenv('DB_NAME', 'openmusic'), charset='utf8mb4',
        cursorclass=pymysql.cursors.DictCursor, connect_timeout=3, read_timeout=statement_timeout + 2,
        write_timeout=5, init_command=(f"SET time_zone = '+00:00', max_statement_time = {statement_timeout}, "
                                       "innodb_lock_wait_timeout = 4"),
    )
    try:
        with connection.cursor() as cursor:
            yield cursor
        connection.commit()
    except BaseException:
        connection.rollback()
        raise
    finally:
        connection.close()


def lock_library(cursor, user_id):
    # All quota-increasing transactions serialize on their owner, even across processes.
    cursor.execute('SELECT id FROM users WHERE id=%s FOR UPDATE', (user_id,))
