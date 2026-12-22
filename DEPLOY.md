# Развёртывание OpenMusic

Инструкция рассчитана на один Linux-сервер с systemd. Backend и MariaDB работают в Docker Compose. Nginx принимает HTTPS и передаёт запросы backend на `127.0.0.1:8000`. Backend обслуживает API и готовую статику из `dist/`. Плановая очистка данных запускается таймером systemd на хосте.

## Быстрый деплой

Автоматический путь — **первое развёртывание на подготовленном Linux-сервере**.
Скрипт создаёт пароли, собирает образы, поднимает MariaDB, запускает миграции
и выдаёт права, запускает контейнер backend, настраивает таймер очистки и nginx,
проверяет HTTPS и подключение backend к БД.
Node.js и сборка фронтенда не нужны: `dist/` включён в репозиторий.
Без Telegram credentials сайт работает в гостевом режиме.

Время первой установки зависит от доступа к PyPI и реестру Docker, а также
от времени холодной сборки образов.

### Что должно быть готово

- Linux с systemd, Python **3.12+** и `venv`, Docker Engine с Compose v2,
  nginx, Git, curl и OpenSSL. На Debian/Ubuntu с Python 3.12+
  установите `git python3-venv nginx curl openssl`.
  Docker Engine и Compose установите по инструкции своего дистрибутива;
  `sudo docker info` и `sudo docker compose version` должны завершаться успешно.
- Deno **2.9.9** и FFmpeg **8.1.4** с `libmp3lame` для архитектуры образа,
  обычно в `/usr/local/bin`. Compose подключает исполняемые файлы только
  для чтения. Используйте сборки, которым достаточно библиотек образа,
  например статический FFmpeg. Файлы должны быть исполняемы для UID 10001.
  Подходят готовые статические [сборки FFmpeg-Builds](https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases)
  на базе `n8.1.4`, в том числе со строкой версии вида `n8.1.4-43-gfc652537fd-20261220`.
  Распакуйте `bin/ffmpeg` и передайте его абсолютный путь через `--ffmpeg`.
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
Для другой подсети задайте согласованно `DB_NETWORK_SUBNET`, адрес шлюза
`DB_CLIENT_HOST` и отдельные адреса `DB_BACKEND_HOST`, `DB_SERVER_HOST`.
Лимит backend по умолчанию составляет 1 vCPU. Для более мощного сервера
можно задать `OPENMUSIC_BACKEND_CPUS` в `.env` в пределах числа CPU Docker-хоста.

Успех — последняя строка `Deployed: https://ваш-домен`. Скрипт проверяет HTTPS
через локальный nginx с настоящей проверкой сертификата: `/` → 200,
`/docs` → 404, `/api/v1/auth/me` → 401. Также проверяются таймер, здоровье
MariaDB и запрос к таблице `users` из backend-контейнера.
Затем откройте домен с другого компьютера, выполните поиск и воспроизведение:
сетевая доступность YouTube и публичный DNS не проверяются локальным smoke test.

Для повторной диагностики без установки:

```bash
sudo python3 deploy/install.py verify --domain music.example.com
sudo docker compose -f compose.yml -f deploy/compose.production.yml logs --tail 100 backend mariadb
```

При прерывании первой установки устраните указанную причину и повторите `install`
с теми же параметрами: пароли сохраняются, применённые миграции пропускаются,
том сохраняется. При сбое запуска контейнера установщик выводит последние строки
его журнала. После ошибки возможна частичная установка; автоматического
отката схемы нет. Не удаляйте `.env` после создания тома и не выполняйте
`docker compose down -v`: это удаляет данные.

Если здоровый контейнер MariaDB возвращает `1045 Access denied` для мигратора
на существующем томе, проверьте настройки базы в `/srv/openmusic/.env`. Сохраните действующий
root-пароль тома в `DB_ROOT_PASSWORD`. Если учётные записи отсутствуют или их
пароли расходятся с `.env`, проверьте резервную копию, остановите работающие API
и таймер очистки, затем повторите `install` с прежними параметрами и добавьте
`--bootstrap-db-roles`. Перед миграциями скрипт создаст недостающие учётные записи
API, мигратора и backup для адреса шлюза и установит их пароли из `.env`.
Том сохраняется. При запуске без этого параметра этот шаг пропускается.

Если файл `/srv/openmusic/.env` утерян, восстановите его из копии. При совпадении
домена установщик возьмёт отсутствующий пароль API из `/etc/openmusic/api.env`.
Для восстановления ролей без копии файла укажите в `/srv/openmusic/.env`
действующий `DB_ROOT_PASSWORD` и добавьте `--bootstrap-db-roles` к команде
установки. Установщик сгенерирует отсутствующие пароли мигратора и backup.
После смены пароля backup обновите клиентский файл задания резервного копирования.

Для Telegram после гостевого запуска заполните `TELEGRAM_CLIENT_ID` и
`TELEGRAM_CLIENT_SECRET` в `/etc/openmusic/api.env`, зарегистрируйте origin и
callback по разделу ниже и пересоздайте backend, чтобы он прочитал новый файл.

```bash
sudo docker compose -f compose.yml -f deploy/compose.production.yml up -d --wait --no-deps --force-recreate backend
sudo python3 deploy/install.py verify --domain music.example.com
```

Для обновления действующего сайта используйте раздел «Обновление и откат»,
для ежедневных копий — «Резервное копирование».

## Ручная установка и эксплуатация

Пошаговая установка без вызова `install` описана в [MANUALLY_DEPLOY.md](MANUALLY_DEPLOY.md).
Разделы 1–3 ниже описывают подготовку конфигурации и базы для установщика.

## 1. Подготовить сервер и релиз

- Подготовьте Linux-сервер по требованиям выше. Для резервного копирования понадобятся клиент MariaDB с `mariadb-dump` и `age`.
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

В production окружение из `api.env` получают backend и таймер очистки. Compose заменяет адрес БД и пути медиабинарников на значения внутри контейнера. Храните пароли root, мигратора и backup отдельно от `api.env`. Для входа через Telegram заполните Client ID и Client Secret, зарегистрируйте публичный origin и точный callback в BotFather и выберите RS256. С пустыми Telegram credentials доступен гостевой режим. [Настройка Telegram в README](README.md#telegram-и-https)

## 3. Запустить MariaDB и применить миграции

Для нового тома выполните команды из `/srv/openmusic`. Перед использованием образа в production проверьте его принятым в вашей инфраструктуре сканером.

```bash
docker compose build mariadb
docker compose up -d --wait --no-build mariadb
.venv/bin/python backend/migrate.py
docker compose exec -T mariadb sh /docker-entrypoint-initdb.d/10-openmusic-roles.sh grant
docker compose exec -T mariadb sh /docker-entrypoint-initdb.d/10-openmusic-roles.sh grant-backend
```

На новом томе MariaDB создаёт учётные записи из `.env` при инициализации. Мигратор читает `.env` при обычном запуске из оболочки. Оставьте для него `APP_ENV=development` из шаблона и учитывайте, что экспортированные переменные `DB_*` перекрывают значения файла. Команда `grant` выдаёт права API и backup на таблицы, созданные миграциями. Команда `grant-backend` создаёт учётную запись API с теми же правами для IP контейнера.

На существующем томе инициализация автоматически не повторяется. Если на томе ещё нет раздельных ролей или вы меняете их пароли, остановите API и таймер очистки, проверьте резервную копию и выполните `bootstrap` перед миграциями. Для него нужен действующий root-пароль этого тома. Затем примените миграции и `grant`, сверив права действующих ролей.

```bash
docker compose exec -T mariadb sh /docker-entrypoint-initdb.d/10-openmusic-roles.sh bootstrap
```

## 4. Включить приложение и HTTPS

Выполните `sudo python3 deploy/install.py install --domain music.example.com`
из корня релиза. Скрипт запускает один worker backend с отдельным tmpfs на
768 МиБ, включает таймер очистки и устанавливает конфигурацию nginx. Если
контейнер завершился при старте, проверьте его логи, версии и права на запуск
медиабинарников.

## 5. Проверить развёртывание

```bash
origin=https://music.example.com
curl -sS -D - -o /dev/null http://music.example.com/
curl -fsS -D - -o /dev/null "$origin/"
curl -sS -o /dev/null -w '%{http_code}\n' "$origin/docs"
curl -sS -o /dev/null -w '%{http_code}\n' "$origin/api/v1/auth/me"
sudo docker compose -f compose.yml -f deploy/compose.production.yml ps
sudo ss -ltn
```

- HTTP перенаправляет на HTTPS с кодом `308`. Главная по HTTPS отвечает `200` и отдаёт CSP, HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` и `Referrer-Policy: no-referrer`. `/docs` возвращает `404`, а `/api/v1/auth/me` без сессии — `401`.
- MariaDB находится в статусе `healthy`. Порты Uvicorn и MariaDB слушают только loopback. Проверьте с другого хоста, что доступны публичные порты nginx.
- В браузере проверьте поиск, воспроизведение, перемотку с ответом `206` на частичный запрос, загрузку MP3 и ZIP. Если включён Telegram, выполните вход, добавьте трек в избранное и убедитесь после перезагрузки, что изменения сохранились. В Network запросы к API должны идти на тот же HTTPS origin.
- После первого срабатывания таймера проверьте результат через `sudo journalctl -u openmusic-retention.service -n 50 --no-pager`.

## Обновление и откат

1. Запишите текущий коммит и идентификатор образа MariaDB. Сделайте зашифрованную резервную копию и проверьте её восстановление на отдельной базе. Если обновляется образ MariaDB, сначала проверьте его с отдельным томом.
2. Остановите `openmusic-retention.timer`, `openmusic-retention.service` и контейнер backend. При переходе со старого systemd-сервиса установщик сам остановит его перед переключением порта.
3. Переключите рабочую копию на новый коммит, сохраните имя проекта Compose и том с данными. Повторите `install`. Применённые миграции записываются в `schema_migrations` и пропускаются при повторном запуске.
4. Проверьте HTTPS, воспроизведение и вход.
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
