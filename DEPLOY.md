# Развёртывание OpenMusic

Инструкция рассчитана на один Linux-сервер с systemd. Nginx принимает HTTPS и передаёт запросы Uvicorn на `127.0.0.1:8000`. Uvicorn обслуживает API и готовую статику из `dist/`. MariaDB работает в Docker Compose и публикует порт только на loopback.

## 1. Подготовить сервер и релиз

- Установите Git, Python 3.12+ с модулем `venv`, Docker с плагином Compose, nginx и Bubblewrap (`/usr/bin/bwrap`). Ядро и политики хоста должны разрешать пользовательские пространства имён для сервиса. Для резервного копирования понадобятся клиент MariaDB с `mariadb-dump` и `age`.
- Установите Deno **2.9.9** и FFmpeg **8.1.4** с энкодером `libmp3lame` в доступное сервису место, например `/usr/local/bin`. Backend проверяет точные версии при запуске. Проверьте энкодер командой `/usr/local/bin/ffmpeg -hide_banner -encoders | grep libmp3lame`.
- Направьте DNS домена на сервер и подготовьте действующий TLS-сертификат и ключ. Для внешнего трафика откройте TCP 80 и 443. Сервису нужен исходящий HTTPS для Telegram и музыкальных источников.
- Создайте системного пользователя и группу `openmusic` без входа в систему. Разместите рабочую копию Git в `/srv/openmusic`. Код, статика и виртуальное окружение должны быть доступны пользователю сервиса для чтения и запуска. Команды подготовки выполняйте от администратора развёртывания с доступом к Docker.

В корне рабочей копии переключитесь на выбранный коммит релиза. Backend и `dist/` должны быть из этого коммита.

```bash
cd /srv/openmusic
python3 deploy/release-manifest.py HEAD --verify-dist dist
python3 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.txt
```

Фронтенд уже лежит в `dist/` и готов к раздаче. В релизе `API_BASE = ''` в `dist/config.js`, поэтому браузер обращается к API того же домена.

## 2. Задать окружение

Создайте локальный `.env` для Compose и мигратора. На действующем сервере используйте его текущую конфигурацию.

```bash
cd /srv/openmusic
test -e .env || install -m 600 .env.example .env
```

Задайте четыре разных случайных пароля в `DB_PASSWORD`, `DB_MIGRATION_PASSWORD`, `DB_BACKUP_PASSWORD` и `DB_ROOT_PASSWORD`. Для новой базы можно сгенерировать каждый пароль отдельным вызовом `openssl rand -hex 32`. При стандартной схеме `DB_HOST=127.0.0.1`, `DB_PORT=3306`, `DB_NAME=openmusic`. Если подсеть Docker пересекается с сетями сервера, измените `DB_NETWORK_SUBNET` и `DB_CLIENT_HOST` согласованно. Последний должен быть IP шлюза сети Compose.

Создайте каталог и отдельный файл окружения systemd от имени root.

```bash
sudo install -d -m 0750 /etc/openmusic
sudoedit /etc/openmusic/api.env
sudo chown root:root /etc/openmusic/api.env
sudo chmod 0600 /etc/openmusic/api.env
```

Пример содержимого `/etc/openmusic/api.env` для домена `music.example.com`. Подставьте свой домен, пароль API из `.env` и пути к установленным бинарникам.

```dotenv
APP_ENV=production
PUBLIC_ORIGIN=https://music.example.com
FRONTEND_URL=https://music.example.com
ALLOWED_ORIGINS=https://music.example.com
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=openmusic
DB_USER=openmusic
DB_PASSWORD=<пароль роли API>
OPENMUSIC_DENO=/usr/local/bin/deno
OPENMUSIC_FFMPEG=/usr/local/bin/ffmpeg
TELEGRAM_CALLBACK_URL=https://music.example.com/api/v1/auth/telegram/callback
TELEGRAM_CLIENT_ID=
TELEGRAM_CLIENT_SECRET=
```

В production приложение получает окружение из systemd. Храните пароли root, мигратора и backup отдельно от `api.env`. Для входа через Telegram заполните Client ID и Client Secret, зарегистрируйте публичный origin и точный callback в BotFather и выберите RS256. С пустыми Telegram credentials доступен гостевой режим. [Настройка Telegram в README](README.md#telegram-и-https)

## 3. Запустить MariaDB и применить миграции

Для нового тома выполните команды из `/srv/openmusic`. Перед использованием образа в production проверьте его принятым в вашей инфраструктуре сканером.

```bash
docker compose build mariadb
docker compose up -d --wait --no-build mariadb
.venv/bin/python backend/migrate.py
docker compose exec -T mariadb sh /docker-entrypoint-initdb.d/10-openmusic-roles.sh grant
```

На новом томе MariaDB создаёт учётные записи из `.env` при инициализации. Мигратор читает `.env` при обычном запуске из оболочки. Оставьте для него `APP_ENV=development` из шаблона и учитывайте, что экспортированные переменные `DB_*` перекрывают значения файла. Команда `grant` выдаёт права API и backup на таблицы, созданные миграциями.

На существующем томе инициализация автоматически не повторяется. Если на томе ещё нет раздельных ролей или вы меняете их пароли, остановите API и таймер очистки, проверьте резервную копию и выполните `bootstrap` перед миграциями. Для него нужен действующий root-пароль этого тома. Затем примените миграции и `grant`, сверив права действующих ролей.

```bash
docker compose exec -T mariadb sh /docker-entrypoint-initdb.d/10-openmusic-roles.sh bootstrap
```

## 4. Включить приложение и HTTPS

Из корня релиза установите units и запустите приложение с таймером очистки.

```bash
sudo install -m 0644 deploy/openmusic.service deploy/openmusic-retention.service \
  deploy/openmusic-retention.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now openmusic.service openmusic-retention.timer
sudo systemctl status openmusic.service --no-pager
sudo systemctl list-timers openmusic-retention.timer
```

Unit запускает один worker и монтирует отдельный tmpfs на 768 МиБ в `/var/spool/openmusic`. Квоты медиаопераций и временные аудиоидентификаторы хранятся в памяти worker. Если сервис завершился при старте, проверьте `sudo journalctl -u openmusic.service -n 100 --no-pager`, точные версии медиабинарников и запуск Bubblewrap под политиками хоста.

Скопируйте шаблон [nginx](deploy/nginx-openmusic.conf) в файл, подключаемый внутри блока `http`, например `/etc/nginx/conf.d/openmusic.conf`. Замените все вхождения `music.example.com` и пути к сертификату и ключу. Сохраните отключённое журналирование запросов для этого виртуального хоста. Если перед nginx стоит ещё один прокси, исключите из его журналов query Telegram callback и пути с аудиоидентификаторами.

```bash
sudo nginx -t
sudo systemctl enable --now nginx
sudo systemctl reload nginx
```

## 5. Проверить развёртывание

```bash
origin=https://music.example.com
curl -sS -D - -o /dev/null http://music.example.com/
curl -fsS -D - -o /dev/null "$origin/"
curl -sS -o /dev/null -w '%{http_code}\n' "$origin/docs"
curl -sS -o /dev/null -w '%{http_code}\n' "$origin/api/v1/auth/me"
docker compose ps mariadb
sudo ss -ltn
```

- HTTP перенаправляет на HTTPS с кодом `308`. Главная по HTTPS отвечает `200` и отдаёт CSP, HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` и `Referrer-Policy: no-referrer`. `/docs` возвращает `404`, а `/api/v1/auth/me` без сессии — `401`.
- MariaDB находится в статусе `healthy`. Порты Uvicorn и MariaDB слушают только loopback. Проверьте с другого хоста, что доступны публичные порты nginx.
- В браузере проверьте поиск, воспроизведение, перемотку с ответом `206` на частичный запрос, загрузку MP3 и ZIP. Если включён Telegram, выполните вход, добавьте трек в избранное и убедитесь после перезагрузки, что изменения сохранились. В Network запросы к API должны идти на тот же HTTPS origin.
- После первого срабатывания таймера проверьте результат через `sudo journalctl -u openmusic-retention.service -n 50 --no-pager`.

## Обновление и откат

1. Запишите текущий коммит и идентификатор образа MariaDB. Сделайте зашифрованную резервную копию и проверьте её восстановление на отдельной базе. Если обновляется образ MariaDB, сначала проверьте его с отдельным томом.
2. Остановите `openmusic-retention.timer`, `openmusic-retention.service` и `openmusic.service`. Переключите рабочую копию на новый коммит, проверьте манифест `dist/` и переустановите зависимости. Для чистого окружения используйте `python3 -m venv --clear .venv` перед установкой `backend/requirements.txt`.
3. Сохраните имя проекта Compose и том с данными. Если менялся образ или настройки контейнера, обновите MariaDB и дождитесь её статуса `healthy`. Выполните `backend/migrate.py` и `grant` как при первом запуске. Применённые миграции записываются в `schema_migrations`. Повторный запуск пропускает их.
4. Переустановите изменившиеся units и конфигурацию nginx, затем запустите приложение и таймер. Повторите проверки HTTPS, воспроизведения и входа.
5. Для отката верните прежний коммит, его зависимости и совместимую конфигурацию. Если старая версия несовместима с уже применённой схемой, восстановите копию в отдельную базу со схемой прежнего релиза, проверьте данные и переключите приложение на восстановленную базу. При восстановлении из копии изменения после её создания теряются.

## Резервное копирование

Запланируйте ежедневный запуск [`deploy/backup.sh`](deploy/backup.sh) от отдельного системного пользователя с MariaDB-ролью backup. Для задания задайте следующие переменные.

| Переменная | Значение |
| --- | --- |
| `OPENMUSIC_BACKUP_CNF` | Путь к клиентскому файлу MariaDB с секцией `[client]` и параметрами `host`, `port`, `user`, `password`. Владелец — пользователь задания, права `0600`. |
| `OPENMUSIC_BACKUP_DIR` | Приватный каталог вне репозитория и web-root. Владелец — пользователь задания, права `0700`. |
| `OPENMUSIC_BACKUP_RECIPIENTS` | Файл с публичными ключами получателей `age`. |
| `OPENMUSIC_BACKUP_DB` | Имя схемы из `DB_NAME`. По умолчанию `openmusic`. |

Скрипт сохраняет зашифрованные дампы данных без сессий и OAuth state и удаляет копии старше семи дней после успешной записи новой. Ключ расшифрования храните отдельно. Порядок восстановления на чистой схеме описан в [README](README.md#резервная-копия-и-восстановление).
