# OpenMusic

Музыкальный интерфейс с оригинальными демотреками, поиском YouTube и потоковым
воспроизведением. Гости могут искать и слушать музыку. Вход через Telegram
сохраняет любимые треки, альбомы, плейлисты и историю прослушиваний в MariaDB.
Лайк альбома независим от лайков его треков.

## Возобновление после паузы

Если Android выгрузит PWA, при следующем запуске плеер покажет последний
трек на паузе. Нажмите Play, чтобы продолжить с сохранённой позиции.
Видимость карточки на экране блокировки определяют браузер и Android.

В `localStorage` браузера под ключом `openmusic:playback:v1` хранится одна
запись с ID аккаунта (для гостя — `null`), метаданными трека и позицией.
Очередь и временные ссылки на аудио в запись не входят. Плеер восстанавливает
трек после проверки сессии и удаляет запись при выходе или смене аккаунта.

## Деплой на сервер

[DEPLOY.md](DEPLOY.md) — требования, проверка сервера и установка одной командой,
настройка HTTPS, обновление, откат и резервные копии. На подготовленном сервере
пароли и конфигурацию создаёт `deploy/install.py`.

## Карточки артистов

Артисты доступны на главной и в библиотеке, по имени в строке трека,
в подборке, в нижнем плеере и через меню трека. На странице артиста есть
баннер, треки, воспроизведение, shuffle и добавление треков в очередь;
на ПК также показан блок с подборкой. Кнопка возврата восстанавливает
поиск и прокрутку. Following, Events и Merch не добавлены.

Шапка артиста YouTube загружается отдельно через `POST /api/v1/artist`: используется
изображение из профиля YouTube Music. ID профиля берётся из результатов поиска;
для ранее сохранённых треков профиль ищется по полному имени. При недоступности
профиля остаётся нейтральный фон с повтором загрузки, обложка трека не подставляется.
Баннер начинается ниже верхней панели, занимает всю ширину контента и плавно
затемняется к трекам на ПК и мобильных. У демоартистов остаются локальные
иллюстрации. Статистика слушателей и биографии не выдумываются.
Для артистов из YouTube используется существующий поиск с постраничной
загрузкой и повтором при ошибке; в профиль попадают только треки с полным
совпадением имени артиста без учёта регистра и лишних пробелов. Артисты с
разным написанием имени и отдельные совместные релизы не объединяются.

Проверки: `npm run check`, `npm test`. Браузерная регрессия с подменённым API:
после запуска `npm start` выполните
`PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node tests/artists-ui.mjs`.

## Локальный запуск

Нужны Python 3.12+, Docker Compose и Deno для yt-dlp. Для MP3 и ZIP нужен
FFmpeg 8.1.4 с `libmp3lame`. Если бинарник находится вне PATH, задайте
`OPENMUSIC_FFMPEG=/абсолютный/путь/ffmpeg` в окружении backend.
Кнопка MP3 находится справа в плеере и в меню трека на телефоне. Кнопка ZIP
доступна в альбомах и в Liked Songs. Архив содержит MP3 в порядке списка.

```bash
test -e .env || install -m 600 .env.example .env
# Задайте отдельные случайные DB_PASSWORD, DB_MIGRATION_PASSWORD,
# DB_BACKUP_PASSWORD и DB_ROOT_PASSWORD.
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements-test.txt
docker compose up -d --build --wait mariadb
python backend/migrate.py
docker compose exec -T mariadb sh /docker-entrypoint-initdb.d/10-openmusic-roles.sh grant
uvicorn --app-dir backend app:app --host 127.0.0.1 --port 8000 --no-access-log
```

На Windows запустите Docker Desktop и выполните в PowerShell из корня проекта:

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
# Задайте отдельные случайные пароли DB_PASSWORD, DB_MIGRATION_PASSWORD,
# DB_BACKUP_PASSWORD и DB_ROOT_PASSWORD в .env.
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements-test.txt
docker compose up -d --build --wait mariadb
.\.venv\Scripts\python.exe backend/migrate.py
docker compose exec -T mariadb sh /docker-entrypoint-initdb.d/10-openmusic-roles.sh grant
.\.venv\Scripts\python.exe -m uvicorn --app-dir backend app:app --host 127.0.0.1 --port 8000 --no-access-log
```

Откройте [OpenMusic](http://127.0.0.1:8000). Backend раздаёт `dist/` и `/api`
с одного origin. Поиск, resolver и рекомендации для очереди доступны без БД.
YouTube Music Radio пополняет Up next и показывает рекомендации на Home. До первого запуска трека Home может подобрать радио по последнему лайку. [ТЗ](docs/youtube-music-radio-spec.md)
Если БД недоступна,
операции с аккаунтом отвечают `503`; интерфейс показывает ошибку и не
подтверждает сохранение. Без Telegram credentials гостевой режим работает,
`/auth/telegram/start` отвечает контролируемым `503`.
Backend и команда миграций читают `.env` из корня проекта при запуске. После
изменения файла перезапустите backend. Переменные, уже заданные в окружении
процесса, имеют приоритет над `.env`.

Миграции запускаются явно, до запуска приложения. Версии записываются в
`schema_migrations`, повторный запуск безопасен; DDL первого этапа допускает
повторение после прерывания. Advisory lock исключает одновременную миграцию.
Не меняйте уже применённые SQL-файлы — добавляйте следующую версию.

Для отдельного локального статического сервера можно запустить `npm start`,
задать `API_BASE = 'http://127.0.0.1:8000'` в `dist/config.js` и включить
`http://127.0.0.1:4173` в `ALLOWED_ORIGINS`. Используйте одинаковый hostname
для frontend/backend: `localhost` и `127.0.0.1` относятся к разным сайтам для
SameSite cookies. CORS допускает credentials только для явно заданных origins.
В production оставляйте `API_BASE = ''`.

## Telegram и HTTPS

По [документации Telegram Login](https://core.telegram.org/bots/telegram-login)
создайте бота и откройте BotFather → Login Widget. Зарегистрируйте origin
сайта и точный callback, например
`https://music.example.com/api/v1/auth/telegram/callback`.
Документация Telegram не гарантирует поддержку `http://127.0.0.1` или
`http://localhost` как Trusted Origin и OIDC Redirect URI для веб-сайта.
Локальный HTTP подходит для разработки приложения и тестов с подменённым
Telegram, но для реального входа используйте публичный HTTPS адрес или HTTPS
туннель к локальному backend. В production сам backend требует единый HTTPS
origin для сайта и API.
Скопируйте Client ID и Client Secret в окружение backend:

```dotenv
APP_ENV=production
PUBLIC_ORIGIN=https://music.example.com
FRONTEND_URL=https://music.example.com
ALLOWED_ORIGINS=https://music.example.com
TELEGRAM_CALLBACK_URL=https://music.example.com/api/v1/auth/telegram/callback
TELEGRAM_CLIENT_ID=...
TELEGRAM_CLIENT_SECRET=...
```

В BotFather оставьте алгоритм подписи **RS256**. Используются Code Flow,
PKCE S256 и scopes `openid profile`, серверная проверка JWKS, `iss`, `aud`,
`exp`, `iat` и одноразового state, привязанного к cookie браузера.
Пользователь определяется парой `iss` + `sub`, username может меняться.
Отдельный UserInfo endpoint не нужен. Callback требует завершить вход в том
же браузере; после ошибки начните вход заново.

В production backend запускается в Docker Compose за nginx на едином HTTPS origin.
Установите Deno 2.9.9 и FFmpeg 8.1.4 с `libmp3lame` на хосте. Передайте
абсолютные пути к этим сборкам установщику. [Инструкция по деплою](DEPLOY.md)
Номера версий проверяются при старте. Медиаобработка выполняется в отдельных процессах с очищенным окружением. HTTPS-подключения к поддерживаемым upstream
проходят через прокси с проверкой фактического IP. Сервису нужен собственный
приватный ограниченный том для временных медиафайлов. Production Compose монтирует
tmpfs на 768 МиБ. Используйте один worker, поскольку квоты и временные аудио
handles находятся в памяти процесса.

Разместите runtime secrets в `/etc/openmusic/api.env` с режимом `0600` либо
через secret manager. Для API передайте только пароль роли API и Telegram
credentials. Мигратор и backup получают свои пароли отдельно. MariaDB в Compose
слушает loopback на хосте. Роли для команд с хоста привязаны к IP шлюза
Compose, роль внутри контейнера API — к его IP. При смене подсети задайте
согласованные `DB_NETWORK_SUBNET`, `DB_CLIENT_HOST`, `DB_BACKEND_HOST` и `DB_SERVER_HOST`.

Сессия действует 30 дней. Cookie сессии использует HttpOnly, SameSite=Lax
и Secure в production. Мутации проверяют Origin и CSRF. Для чтения библиотеки
браузер передаёт маркер текущей сессии, чтобы параллельное чтение с прежним
маркером не получило данные нового аккаунта. При смене сессии личные коллекции
и рекомендации удаляются из памяти вкладок.

Не записывайте query callback и путь с audio handle в access log nginx, CDN,
APM или load balancer. Пример nginx отключает журнал запросов для этого vhost.
Проверьте CSP, HSTS, запрет framing, nosniff, no-referrer и отсутствие
production-документации со стороны публичного HTTPS. Для обратного прокси
проверьте отдельно ошибки, которые он формирует сам.

## Избранное и импорт

API под `/api/v1`: `GET /auth/telegram/start`, `GET /auth/telegram/callback`,
`GET /auth/me`, `POST /auth/logout`, `GET /likes?type=track|album&limit=50&offset=0`,
`PUT /likes/{type}/{source}/{source_id}`, `DELETE` по тому же пути.
PUT принимает `title`, `artist`, `cover`, `duration_seconds` (последние два nullable).
`user_id`, аудиоссылки и неизвестные поля запрещены в теле.
Приложение использует `track/youtube` с регистрозависимым 11-символьным
`video_id`. Списки возвращают `{items, has_more}`, новые сверху (дата, затем ID).
Повторный PUT обновляет метаданные без изменения даты. DELETE идемпотентен.

## Плейлисты и история прослушиваний

Для вошедших пользователей плейлисты и On Repeat доступны на разных устройствах.
MariaDB хранит последние 30 дней истории по UTC. Гости могут искать и слушать
музыку. Гостевые прослушивания используются для рекомендаций в открытой вкладке.

История с ключом текущего аккаунта переносится порциями при входе. Для
старых плейлистов без ID владельца пользователь в **Settings** подтверждает
аккаунт назначения или очищает локальную копию. После начала переноса
повтор доступен тому же аккаунту. Порции и ID плейлистов идемпотентны,
копия удаляется после переноса. Исходный порядок плейлистов и YouTube-треков
сохраняется, старые числовые ссылки на демотреки пропускаются.

API принимает JSON до 1 МиБ, импорт до 8 записей за запрос. Лимиты на аккаунт
составляют 100 плейлистов, 500 треков в плейлисте, 5000 треков суммарно,
2000 лайков каждого типа и 1000 подписок. Существующие коллекции читаются
страницами и доступны при превышении квоты. `GET /playlists` возвращает
страницу с `limit` и `offset` с превью. Для остального содержимого используйте
`GET /playlists/{id}/tracks`. `POST /playlists/{id}/tracks` добавляет до 8
треков одной транзакцией. Повторы не создают дубликаты.

Включите [таймер retention](deploy/openmusic-retention.timer) и связанный
с ним [сервис](deploy/openmusic-retention.service). Он каждые 30 минут удаляет
просроченные OAuth state, сессии и историю старше 30 дней UTC, включая
неактивные аккаунты. Контролируйте результат последних запусков таймера.

## Резервная копия и восстановление

Запускайте [deploy/backup.sh](deploy/backup.sh) ежедневно от отдельного
системного пользователя с MariaDB-ролью backup. Укажите
`OPENMUSIC_BACKUP_CNF` (внешний клиентский файл с правами `0600`),
`OPENMUSIC_BACKUP_DIR` (каталог вне репозитория и web-root, `0700`),
`OPENMUSIC_BACKUP_RECIPIENTS` (публичные ключи age) и при необходимости
`OPENMUSIC_BACKUP_DB`. Скрипт шифрует дамп без промежуточного SQL-файла.
Сессии и OAuth state исключены. Скрипт хранит копии семь дней и
удаляет старые после успешной записи новой. У удалённого хранилища включите
тот же срок удаления, ACL для роли восстановления и журнал доступа.
Ключ расшифрования храните отдельно. Прослушивания могут оставаться в
зашифрованной копии до семи дней после удаления из рабочей БД.

1. В изолированной MariaDB создайте пустую схему и примените миграции из
   проверяемого релиза. Держите приложение отключённым от этой схемы.
2. Расшифруйте копию командой `age --decrypt -i "$RESTORE_KEY" "$BACKUP"`
   и передайте вывод через pipe в `mariadb --defaults-extra-file="$RESTORE_CNF" "$RESTORE_DB"`
   с включённым `set -o pipefail`. Роли восстановления нужны права вставки
   данных в пустую схему.
3. Под администратором выполните в восстановленной схеме
   `DELETE FROM sessions` и `DELETE FROM oauth_states`. Проверьте, что обе
   таблицы пусты. Старые cookie после восстановления должны получать 401.
4. Запустите очистку retention и проверьте число пользователей, плейлисты,
   лайки и историю на согласованной тестовой записи. После успешной
   сверки переключите приложение на восстановленную схему.

## Проверки

```bash
npm run check
npm test
python -m pytest -q backend
```

Без `TEST_DB_NAME` интеграционные тесты MariaDB пропускаются. Для полной проверки
создайте **отдельную одноразовую** БД, имя которой заканчивается на `_test`, выдайте
`DB_USER` права на неё и задайте `TEST_DB_NAME` и параметры подключения. Тесты
удаляют данные из users/sessions/likes/oauth_states этой БД!

Для тестовой схемы используйте отдельный экземпляр Compose, порт и
`TEST_DB_NAME=openmusic_test`. Примените production GRANT для роли API.
Тестовой роли мигратора дополнительно нужны UPDATE и DELETE только в
одноразовой схеме для подготовки сценариев и удаления фикстур.

JWT-тесты используют локальные RSA-ключи, а SQL выполняется в настоящей MariaDB.
Они проверяют PKCE, state/replay, подпись и claims, сессии, изоляцию,
CSRF, конкуренцию, пагинацию, регистр ID и отказ БД. Они не заменяют реальный
Telegram-вход. Статус приёмки и оставшиеся ручные сценарии:
[docs/mariadb-likes-telegram-acceptance.md](docs/mariadb-likes-telegram-acceptance.md).
Подробности поиска, аудиопрокси и yt-dlp: [backend/README.md](backend/README.md).

Дополнительная проверка интерфейса в Chrome (с тестовыми ответами API, без
реального Telegram) запускается отдельно от `npm test`:

```bash
# Сначала запустите npm start в другом терминале.
npm install --prefix /tmp/openmusic-ui-test playwright@1.58.2
PLAYWRIGHT_MODULE=/tmp/openmusic-ui-test/node_modules/playwright/index.mjs node tests/recommendations-ui.mjs
PLAYWRIGHT_MODULE=/tmp/openmusic-ui-test/node_modules/playwright/index.mjs node tests/playback-ui.mjs
```

По умолчанию тест использует `/usr/bin/google-chrome` и порт 4173.
Их можно переопределить через `CHROME_PATH` и `UI_TEST_ORIGIN`.
