"""Prune expired account data in bounded transactions."""
from datetime import datetime, timezone
import json

from database import database
from library import DAY_MS, trim_history

PAGE_SIZE = 25
AUTH_BATCH = 500


def prune():
    today = int(datetime.now(timezone.utc).timestamp() * 1000) // DAY_MS
    for sql in ('DELETE FROM sessions WHERE expires_at<=UTC_TIMESTAMP(6) LIMIT %s',
                'DELETE FROM oauth_states WHERE expires_at<=UTC_TIMESTAMP(6) LIMIT %s'):
        for _ in range(32):
            with database() as cursor:
                if cursor.execute(sql, (AUTH_BATCH,)) < AUTH_BATCH:
                    break
    after = 0
    while True:
        with database() as cursor:
            cursor.execute('SELECT user_id,history FROM listening_profiles WHERE user_id>%s '
                           'ORDER BY user_id LIMIT %s FOR UPDATE', (after, PAGE_SIZE))
            profiles = cursor.fetchall()
            if not profiles:
                return
            for row in profiles:
                after = row['user_id']
                history = json.loads(row['history'])
                recent = trim_history(history, today)
                if not recent:
                    cursor.execute('DELETE FROM listening_profiles WHERE user_id=%s', (after,))
                elif recent != history:
                    cursor.execute('UPDATE listening_profiles SET history=%s WHERE user_id=%s',
                                   (json.dumps(recent, ensure_ascii=False), after))


if __name__ == '__main__':
    prune()
