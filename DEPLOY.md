# Развёртывание OpenMusic

Инструкция рассчитана на один Linux-сервер с systemd. Nginx принимает HTTPS и передаёт запросы Uvicorn на `127.0.0.1:8000`. Uvicorn обслуживает API и готовую статику из `dist/`. MariaDB работает в Docker Compose и публикует порт только на loopback.

## Быстрый деплой: две команды, около 5 минут

Автоматический путь — **первое развёртывание на подготовленном Linux-сервере**.
Скрипт создаёт пароли, устанавливает Python-зависимости, поднимает MariaDB,
применяет миграции и права, настраивает systemd, retention и nginx, проверяет HTTPS.
Node.js и сборка фронтенда не нужны: `dist/` включён в репозиторий.
Без Telegram credentials сайт работает в гостевом режиме.

Пять минут — ориентир после подготовки сервера, при быстром доступе к PyPI и
registry. Установка системных пакетов, DNS, выпуск сертификата и холодная сборка
MariaDB могут занять больше времени; жёсткий предел времени не гарантируется.

### Что должно быть готово

- Linux с systemd, Python **3.12+** и `venv`, Docker Engine с Compose v2,
  nginx, Git, curl, OpenSSL, Bubblewrap (`/usr/bin/bwrap`). На Debian/Ubuntu
  с Python 3.12+ базовые пакеты: `sudo apt-get update && sudo apt-get install -y git python3-venv nginx bubblewrap curl openssl`.
  Docker Engine и Compose установите по инструкции своего дистрибутива;
  `sudo docker info` и `sudo docker compose version` должны завершаться успешно.
- Deno **2.9.9** и FFmpeg **8.1.4** с `libmp3lame`, доступные сервисному
  пользователю. Обычно `/usr/local/bin/deno` и `/usr/local/bin/ffmpeg`.
  Обычный FFmpeg из репозитория ОС может иметь другую версию и не подойдёт.
  Используйте доверенные сборки своей инфраструктуры. Скрипт проверяет версии,
  но не скачивает и не подменяет системные медиабинарники.
- Домен с DNS A на сервер (шаблон nginx слушает IPv4; удалите AAAA
  либо самостоятельно добавьте и проверьте IPv6 listeners),
  открытые входящие TCP 80/443, исходящий HTTPS. Порты 8000 и 3306 не открывайте.
- Действующие полная цепочка TLS и приватный ключ для домена. По умолчанию:
  `/etc/openmusic/tls/fullchain.pem` и `/etc/openmusic/tls/privkey.pem`.
  Организуйте продление сертификата с перезагрузкой nginx.
- Проверенный коммит в **`/srv/openmusic`**. Каталоги и код доступны сервису
  для чтения/исполнения; checkout и `.venv` принадлежат администратору,
  а не `openmusic`. Не используйте домашний каталог: unit включает `ProtectHome`.
  Существующие сайты nginx не должны использовать тот же `server_name`.
  Для первой установки используйте новый том БД, без старого `.env`.

Например, разместите checkout (подставьте URL своего репозитория и коммит):

```bash
sudo git clone <URL-репозитория> /srv/openmusic
cd /srv/openmusic
sudo git checkout <коммит-релиза>
```

### Запуск

Замените `music.example.com` на свой домен **в обеих командах**:

```bash
cd /srv/openmusic
sudo python3 deploy/install.py check --domain music.example.com
sudo python3 deploy/install.py install --domain music.example.com
```

Если пути отличаются, добавьте к обеим командам параметры:

```text
--cert /etc/letsencrypt/live/music.example.com/fullchain.pem
--key /etc/letsencrypt/live/music.example.com/privkey.pem
--deno /usr/local/bin/deno
--ffmpeg /usr/local/bin/ffmpeg
```

`check` ничего не устанавливает и не меняет конфигурацию: проверяет зависимости,
Docker, сертификат/ключ и соответствие `dist/` коммиту. `install` сначала повторяет
проверки. Для MariaDB используются настройки из `.env.example`; четыре разных
пароля генерируются автоматически, сохраняются в `.env` с правами `0600`.
Существующие непустые пароли сохраняются. Автоматический путь принимает
буквальные значения `KEY=value` или `KEY='value'` без shell-подстановок,
обратных слешей и комментариев в конце строки. Пароли root, мигратора и backup
не попадают в `/etc/openmusic/api.env`. При конфликте подсети или порта
до установки создайте `.env` по инструкции ниже и измените соответствующие поля.

Успех — последняя строка `Deployed: https://ваш-домен`. Скрипт проверяет HTTPS
через локальный nginx с настоящей проверкой сертификата: `/` → 200,
`/docs` → 404, `/api/v1/auth/me` → 401, а также сервис, таймер и здоровье MariaDB.
Затем откройте домен с другого компьютера, выполните поиск и воспроизведение:
сетевая доступность YouTube и публичный DNS не проверяются локальным smoke test.

Для повторной диагностики без установки:

```bash
sudo python3 deploy/install.py verify --domain music.example.com
sudo journalctl -u openmusic.service -n 100 --no-pager
sudo docker compose logs --tail 100 mariadb
```

При прерывании первой установки устраните указанную причину и повторите `install`
с теми же параметрами: пароли сохраняются, применённые миграции пропускаются,
том не удаляется. После ошибки возможна частичная установка; автоматического
отката схемы нет. Не удаляйте `.env` после создания тома и не выполняйте
`docker compose down -v`: это удаляет данные. Скрипт не выполняет `bootstrap`
на существующем томе и не меняет его пароли.

Для Telegram после гостевого запуска заполните `TELEGRAM_CLIENT_ID` и
`TELEGRAM_CLIENT_SECRET` в `/etc/openmusic/api.env`, зарегистрируйте origin и
callback по разделу ниже и выполните `sudo systemctl restart openmusic`.
Для обновления действующего сайта используйте раздел «Обновление и откат»,
для ежедневных копий — «Резервное копирование».

## Ручная установка и эксплуатация

Ниже — тот же путь по шагам для нестандартного окружения, обновлений и диагностики.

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

## Проверка скрипта установки

Регрессионные проверки не требуют root и не изменяют настройки хоста:

```bash
python3 -m unittest discover -s deploy -p 'test_*.py' -v
```

Они проверяют генерацию и сохранение секретов, отделение роли API, отказ при
конфликте конфигурации, восстановление nginx-конфига при ошибке и HTTP-проверки.
Полную проверку установки выполняйте на отдельном подготовленном сервере
командами `check`, `install` и `verify` из быстрого сценария.
