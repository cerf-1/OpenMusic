# Передача исправлений аудита OpenMusic

Ветка `codex/security-audit-remediation` создана от `main` на `4d074fb`.
Отчёт проверял `9f8115e`. Исправления учитывают и последующие изменения поиска
и страниц артистов. Исходный отчёт остался историей проверки. [Отчёт аудита](docs/security-audit-report.md)

## 2026-11-08 — Preserve player metadata alignment

- Removed the new title button's default browser padding. Its 6 px side padding had shifted the title right and widened the metadata block, pushing the Like button right as well.
- Preserved the leading space before the album separator inside the new flex byline, restoring the original metadata width for demo tracks too. Updated the artist stylesheet cache version.
- Added a browser regression check against the original player markup. It compares text positions and metadata/Like/artwork/player/transport/timeline geometry with three title/byline lengths at 3424×1264, 1440×900, 1024×768, 768×1024, 390×844 and 320×568, in both normal and fullscreen mode. Clickable artists remain available.

## 2026-11-07 — Artist cards

- Artist names open a minimal dialog from tracks, album cards/headers, quick search, the bottom player and fullscreen. Title/play and artist actions are separate buttons. The existing dark palette and lavender accent are reused.
- Cards show available albums and tracks. Albums are grouped from the artist's actual tracks rather than the mixed editorial playlists. Opening an album shows only its own tracks; Play and individual tracks use the displayed artist/album as the queue.
- Nested dialogs have Back navigation that restores the previous card or playlist, scroll and focus. Fullscreen is recreated on return so its artwork wave and layout observers remain active. Escape and Close return focus to the original entry point.
- YouTube artists use the existing search endpoint/cache with pagination, cancellation and retry. Matching is by normalized artist name (including the `- Topic` channel suffix), excluding unrelated search results. The current backend provides no album metadata for these tracks, so cards explicitly show that album information is unavailable instead of inventing releases. This is not a complete external discography.
- Added `dist/artists.js`, `dist/artists.css`, catalog unit tests and a browser regression script. `npm run check`, `npm test` (21 tests), and `git diff --check` pass. Browser tests cover 1440×900 and 320×568, artist/album/back navigation, playback/pause and queue wrapping, player/fullscreen entry points, keyboard focus/Escape, quick search, pagination, unrelated-artist filtering and service failure/retry. No JavaScript errors. Online responses were mocked.
- Browser verification: with a local static server running, `python tests/artists.browser.py http://127.0.0.1:4173` (requires Python Playwright and Chromium). An optional second argument saves desktop/mobile screenshots. Preview images are in the current Codex visualization directory as `artist-desktop.png` and `artist-mobile.png`.


## Статус пунктов аудита

| Пункт | Результат |
| --- | --- |
| OM-01 · Общая квота | Четыре одновременные операции поиска, resolve, артистов, рекомендаций, discovery и текстов на процесс. Одинаковый поиск разделяет работу. Новая задача при заполнении получает 503, превышение глобальной или клиентской частоты даёт 429. У OAuth start и callback отдельные квоты. Лимиты соединений и backlog заданы для production-прокси и Uvicorn. |
| OM-02 · Потоки и загрузки | Аудиореле проверяет MIME, Content-Range, размер и каждый редирект. Предел 64 МиБ и 180 секунд с передачей клиенту. MP3 до 48 МиБ, ZIP до 24 треков, 192 МиБ и 120 секунд подготовки. Место удерживается до завершения выдачи. При обрыве, тайм-ауте и после перезапуска временные файлы очищаются. |
| OM-03 · Компоненты | MariaDB обновлена до 11.4.14 на официальной основе с закреплённым digest. Производный образ обновляет Ubuntu и использует системный `setpriv` вместо Go-бинарника `gosu`. PyJWT закреплён на 2.15.1, python-dotenv на 1.2.2. FFmpeg 8.1.4 и Deno 2.9.9 проверяются при старте production. Устаревший fallback FFmpeg удалён. |
| OM-04 · Объём запросов и коллекций | Приложение считает до 1 МиБ реально полученных байтов до разбора JSON. У плейлистов и треков есть пагинация, у записей есть квоты и блокировка на владельце. Пакеты импорта содержат до 8 записей, повтор не дублирует данные. Предел времени SQL настроен отдельно для API и миграций. |
| OM-05 · Исходящий доступ | В production обработчики yt-dlp, Deno, FFmpeg и метаданных выполняются в Bubblewrap с отдельными namespace, очищенным окружением и ограниченным доступом к файлам. Медиапроцесс передаёт CONNECT через Unix-сокет, прокси разрешает заданные хосты и соединяется с проверенным публичным IP. FFmpeg видит рабочий каталог конвертации, принимает локальный файл и использует протокол `file`. У Telegram и аудиореле отключён прокси из окружения. |
| OM-06 · Роли БД | Мигратор, API и backup используют отдельные учётные записи. API получает операции по нужным таблицам, backup получает чтение постоянных данных. Шлюз Compose привязан к адресу источника в GRANT. На существующей базе широкие старые записи администратор проверяет и отключает при переключении. |
| OM-07 · Браузер | Семена рекомендаций аккаунта остаются в памяти вкладки. Старый локальный кэш удаляется. При смене сессии очищаются коллекции, личные треки, очередь, окно трека и выполняющиеся чтения. Вкладки получают сигнал о входе и выходе. Сервер сверяет маркер чтения с текущей сессией. |
| OM-08 · Импорт | Пользователь подтверждает конкретный аккаунт назначения или очищает копию. После начала переноса следующий аккаунт может очистить копию, а продолжить перенос может выбранный аккаунт. Локальные данные старого формата изначально не содержат владельца, поэтому интерфейс явно просит подтверждение принадлежности. |
| OM-09 · Заголовки | Приложение ставит CSP, запрет framing, nosniff, no-referrer и HSTS в production. Swagger, ReDoc и OpenAPI в production закрыты. Для обложек и аватаров действует список хостов. Пример nginx задаёт заголовки и для собственных ошибок. |
| OM-10 · Backup и секреты | Скрипт шифрует дамп age, исключает сессии и OAuth state, пишет в закрытый каталог и удаляет копии старше семи дней после успешного дампа. Для восстановления описана обязательная очистка авторизации. Режим локального `.env` установлен в `0600`. |
| OM-11 · Физическое удаление | Таймер раз в 30 минут удаляет истёкшие сессии и OAuth state и чистит 30-дневное окно истории, включая профили неактивных аккаунтов. |
| OM-12 · Sites | Frontend релиза использует API того же origin. `deploy/release-manifest.py` сверяет дерево статики с коммитом и формирует SHA-256 по файлам. Публичная публикация версии 21 остаётся внешним пунктом до переключения единого HTTPS origin и проверки скачанного артефакта. |

## Проверки на стенде

- **Backend.** 69 тестов прошли на собранной MariaDB 11.4.14 с отдельными
  ролями API и мигратора. Проверены JWT с тестовыми ключами, повтор callback,
  изоляция аккаунтов, отказ при устаревшем маркере сессии, лимиты запросов,
  повтор импорта и удаление истории неактивного аккаунта. Миграции применены
  к пустой схеме и повторно запущены. [Тесты API](backend/test_accounts.py)
- **Браузер.** `npm run check`, все 5 файлов `npm test` и сценарии Chromium
  для аккаунта, библиотеки и рекомендаций прошли. Тест библиотеки проверяет,
  что при смене аккаунта в другой вкладке и ответах 503 старая библиотека
  исчезает. [Сценарий библиотеки](tests/library-ui.mjs)
- **HTTPS и медиа.** На локальном nginx с тестовым сертификатом проверены
  заголовки для HTML, API и ответа прокси 413, закрытие `/docs`, реальный
  YouTube resolve 200 и Range 206 с 4096 байтами. FFmpeg 8.1.4 закодировал
  синтетическое аудио в production-профиле Bubblewrap. ZIP с публичным треком
  вернул 200 и прошёл проверку целостности. Первый прямой запрос MP3 вернул 502
  при загрузке трека, повтор вернул 200 с валидным MP3. После выдачи временные
  каталоги удалены. [Пример nginx](deploy/nginx-openmusic.conf)
- **Восстановление.** Копия age из одноразовой базы успешно прочитана в
  отдельную пустую схему. Синтетический пользователь восстановлен, обе
  таблицы авторизации пусты. Роль backup получила отказ при чтении sessions.
  [Сценарий резервного копирования](deploy/backup.sh)
- **Компоненты.** Trivy 0.77.0 от 15 декабря проверил `linux/amd64`.
  Официальный 11.4.14 показал 2 HIGH в Ubuntu и 1 CRITICAL плюс 25 HIGH в
  `gosu`. Производный образ показал **0 CRITICAL, 0 HIGH, 55 MEDIUM и 8 LOW**.
  Просканированный локальный manifest digest
  `sha256:b695f702ab82ac05acf37ed91d122a9a06d0173f0b509f4f84c070d8fe155d14`.
  Пакеты Ubuntu обновляются при сборке, поэтому для выпуска проверяйте
  итоговый digest. [MariaDB 11.4.14](https://mariadb.org/mariadb/all-releases/)
  [FFmpeg Security](https://ffmpeg.org/security.html) [PyJWT](https://github.com/jpadilla/pyjwt/releases)

## Развёртывание

1. Соберите образ MariaDB из `deploy/mariadb.Dockerfile`, просканируйте
   его и закрепите digest в реестре развёртывания. Проверьте копию на отдельном
   томе до обновления действующей базы. [Dockerfile](deploy/mariadb.Dockerfile)
2. Создайте раздельные пароли. На текущем томе после остановки API выполните
   `docker compose exec -T mariadb sh /docker-entrypoint-initdb.d/10-openmusic-roles.sh bootstrap`.
   Затем выполните `python backend/migrate.py` с учётной записью мигратора и
   `docker compose exec -T mariadb sh /docker-entrypoint-initdb.d/10-openmusic-roles.sh grant`.
   Сверьте `SHOW GRANTS` трёх ролей и отключите прежнего пользователя с правом
   `ALL` и широким источником после успешной проверки новой роли. Проверьте
   и доступность MariaDB снаружи хоста. [Настройка ролей](deploy/db-roles.sh)
3. Разместите backend и `dist/` одного коммита за единым HTTPS origin.
   Установите systemd unit и таймер, проверьте наличие ограниченного tmpfs,
   разрешённого Bubblewrap и двух закреплённых медиабинарников. Настройте
   nginx на действующий сертификат и домен. Включите backup под отдельной
   ролью, проверьте шифрование, ACL, удаление и восстановление. [Инструкция](README.md)
4. Сформируйте манифест публикации командой
   `python deploy/release-manifest.py HEAD --verify-dist dist`. После публикации
   сопоставьте выгрузку статики с манифестом и проверьте Network в авторизованном
   браузере. Вход и библиотека должны обращаться к API того же origin.
   Старую публикацию Sites снимите либо переключите после готовности нового origin.

Для production-приёмки нужны фактический HTTPS origin, настройки прокси,
действующие GRANT, данные о хранилище копий и выгрузка Sites. Сквозной вход
нужно проверить с тестовым ботом и двумя Telegram-аккаунтами. Перед
переключением трафика проверьте поиск, resolve, поток 206, MP3 и ZIP на этом
origin. Проверка манифеста отклонила старый коммит Sites с loopback API.
