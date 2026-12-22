# Ручной деплой OpenMusic

Сценарий для первой установки на один Linux-сервер с systemd. С рабочего компьютера подключитесь по SSH и выполняйте команды в Bash на сервере. Ниже предполагается административная оболочка (`sudo -i`), стандартные пути бинарников и каталог релиза `/srv/openmusic`. Выполняйте блоки по очереди. При ненулевом коде команды остановитесь на этом шаге.

Если на сервере уже есть OpenMusic, сохраните его конфигурацию и сначала прочитайте раздел об обновлении в конце. Имя проекта Compose и том MariaDB определяют, какие данные увидит приложение.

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
  Распакуйте `bin/ffmpeg` и укажите его абсолютный путь в `OPENMUSIC_FFMPEG_HOST`, если он отличается от стандартного.
  Обычный FFmpeg из репозитория ОС может иметь другую версию и не подойдёт.
  Используйте доверенные сборки своей инфраструктуры. Backend проверяет версии при запуске.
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

## 1. Подготовить сервер и релиз

- Подготовьте Linux-сервер по требованиям выше. Для резервного копирования понадобятся клиент MariaDB с `mariadb-dump` и `age`.
- Установите Deno **2.9.9** и FFmpeg **8.1.4** с энкодером `libmp3lame` в доступное сервису место, например `/usr/local/bin`. Backend проверяет точные версии при запуске. Проверьте энкодер командой `/usr/local/bin/ffmpeg -hide_banner -encoders | grep libmp3lame`.
- Направьте DNS домена на сервер и подготовьте действующий TLS-сертификат и ключ. Для внешнего трафика откройте TCP 80 и 443. Сервису нужен исходящий HTTPS для Telegram и музыкальных источников.
- Создайте системного пользователя и группу `openmusic` без входа в систему. Разместите рабочую копию Git в `/srv/openmusic`. Код, статика и виртуальное окружение должны быть доступны пользователю сервиса для чтения и запуска. Команды подготовки выполняйте от администратора развёртывания с доступом к Docker.

В корне рабочей копии переключитесь на выбранный коммит релиза. Backend и `dist/` должны быть из этого коммита.

```bash
cd /srv/openmusic
id openmusic || useradd --system --user-group --home-dir /nonexistent --shell /usr/sbin/nologin openmusic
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

В production окружение из `api.env` получают backend и таймер очистки. Backend получает параметры `DB_*` из Compose, таймер — из `api.env`. При изменении имени базы, роли API или её пароля синхронизируйте оба файла. Compose также задаёт пути медиабинарников внутри контейнера. Храните пароли root, мигратора и backup отдельно от `api.env`. Для входа через Telegram заполните Client ID и Client Secret, зарегистрируйте публичный origin и точный callback в BotFather и выберите RS256. С пустыми Telegram credentials доступен гостевой режим. [Настройка Telegram в README](README.md#telegram-и-https)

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

## 4. Запустить backend

В той же оболочке определите функцию для production Compose. Используйте её также при диагностике и обновлении. Если бинарники установлены в другие каталоги, задайте их абсолютные пути в `.env` через `OPENMUSIC_DENO_HOST` и `OPENMUSIC_FFMPEG_HOST`.

```bash
cd /srv/openmusic
dc() {
  local files=(-f compose.yml -f deploy/compose.production.yml)
  docker compose "${files[@]}" "$@"
}
dc config --quiet
dc build backend
dc up -d --wait --no-build backend
dc ps
curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8000/
```

Ожидайте два здоровых контейнера и HTTP 200. Если запуск прервался, проверьте `dc logs --tail 100 backend mariadb` и таблицу ниже до настройки nginx.

## 5. Включить очистку и HTTPS

```bash
install -m 0644 deploy/openmusic-retention.{service,timer} /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now openmusic-retention.timer
systemctl list-timers --all openmusic-retention.timer
```

У таймера должно появиться следующее время запуска. API обслуживает контейнер. Unit `deploy/openmusic.service` относится к прежнему способу запуска.

Для nginx подставьте домен и пути к его сертификату и ключу. Пример рассчитан на nginx с включением `/etc/nginx/conf.d/*.conf` внутри блока `http`. Проверьте включение через `nginx -T`. Если файл `openmusic.conf` уже существует или домен обслуживает другой сайт, сначала сохраните текущую конфигурацию и согласуйте замену. Для новой установки:

```bash
domain=music.example.com
cert=/etc/openmusic/tls/fullchain.pem
key=/etc/openmusic/tls/privkey.pem
target=/etc/nginx/conf.d/openmusic.conf
if [[ ! -e "$target" && ! -L "$target" ]]; then
  sed -e "s/music\.example\.com/$domain/g" \
      -e "s|/etc/openmusic/tls/fullchain.pem|$cert|g" \
      -e "s|/etc/openmusic/tls/privkey.pem|$key|g" \
      deploy/nginx-openmusic.conf > "$target"
  nginx -t && systemctl enable --now nginx && systemctl reload nginx
else
  echo "Файл уже существует. Проверьте его перед изменением."
fi
```

Если проверка nginx завершилась ошибкой, исправьте строку, указанную в выводе, и повторите проверку перед перечитыванием конфигурации.

## Если шаг не прошёл

| Симптом | Как локализовать причину и продолжить |
| --- | --- |
| Не проходит проверка dist или установка Python-зависимостей | Проверьте выбранный коммит, `git status --short`, версию Python, наличие venv и доступ сервера к индексу пакетов. Повторите шаг 1 после исправления. |
| Docker сообщает об overlapping pool или занятом порте | Сверьте `ip route`, `docker network ls` и `ss -ltnp`. Для новой сети до создания БД задайте в .env свободную подсеть, шлюз DB_CLIENT_HOST и два разных адреса DB_BACKEND_HOST и DB_SERVER_HOST внутри неё. При смене DB_PORT исправьте порт и в api.env. |
| MariaDB не стала healthy | Посмотрите `docker compose logs --tail 100 mariadb`, свободное место через `df -h` и наличие прежнего тома через `docker volume ls`. Исправьте причину и повторите запуск MariaDB с тем же томом. |
| Мигратор или backend получает Access denied | Для мигратора сверьте учётные данные из .env и адрес шлюза. Для backend проверьте пароль API, IP контейнера и успешность grant-backend после миграций. При старом томе используйте его действующие секреты. Изменение .env само по себе пароль в базе не меняет. |
| Backend перезапускается | Проверьте версии и права на исполняемые файлы Deno и FFmpeg, наличие libmp3lame и совместимость бинарников с образом. После исправления повторите `dc up -d --wait backend`. |
| Снаружи тайм-аут, ошибка TLS или 502 | Проверьте сначала localhost:8000, затем HTTPS локально через `curl --resolve "$domain:443:127.0.0.1" "https://$domain/" -o /dev/null -v`. Ошибка только извне указывает на DNS, IPv6, firewall или проброс портов. При ошибке TLS проверьте домен, цепочку и срок сертификата. При 502 проверьте backend и адрес proxy_pass. |
| Главная открывается, но музыка не играет | В Network браузера найдите первый ошибочный запрос к API, сопоставьте время с логами backend. Проверьте исходящий HTTPS и DNS сервера для музыкальных источников. Успешная загрузка главной проверяет только статику. |
| Не проходит вход через Telegram | Проверьте точное совпадение публичного HTTPS origin и callback в api.env и BotFather. После изменения api.env пересоздайте backend командой `dc up -d --wait --force-recreate --no-deps backend`. |
| Завершилась ошибкой очистка | Посмотрите `journalctl -u openmusic-retention.service -n 50`. Таймер обращается к MariaDB с хоста. Проверьте DB_HOST, DB_PORT в api.env и доступ пользователя openmusic к .venv и каталогу релиза. |

## 6. Проверить развёртывание

```bash
origin="https://$domain"
curl -sS -D - -o /dev/null "http://$domain/"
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

## Обновление и восстановление

Перед обновлением запишите текущий коммит и версии образов, сохраните оба env-файла в защищённом месте и проверьте восстановление дампа на отдельной базе. Для создания зашифрованного дампа используйте [инструкцию резервного копирования](DEPLOY.md#резервное-копирование).

В окно обслуживания остановите таймер и выполняющуюся очистку командой `systemctl stop openmusic-retention.timer openmusic-retention.service`, затем выполните `dc stop backend`. Переключитесь на проверенный коммит. Повторите проверку dist, установку зависимостей, сборку, миграции, выдачу прав, запуск backend, установку unit-файлов и итоговые проверки. Сохраните прежние секреты, имя проекта Compose и том. Изменения шаблона nginx перенесите в действующий конфиг с проверкой `nginx -t`.

При неудаче верните прежний релиз и совместимые образы. Если миграции изменили схему несовместимым образом, восстановите проверенную копию в отдельную базу и проверьте её перед переключением. При таком откате изменения после создания копии потребуется восстанавливать отдельно. Команда `docker compose down -v` удаляет том с данными.

### Ошибка 1045 одновременно у мигратора и root

Остановитесь перед выдачей прав. Проверка `healthy` использует отдельную учётную запись. Сначала проверьте root с паролем из окружения контейнера:

```bash
docker compose exec -T mariadb sh -c 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" mariadb --protocol=socket -uroot -Nse "SELECT 1"'
```

Если ответ снова 1045, проверьте действующий пароль тома интерактивно:

```bash
docker compose exec mariadb mariadb --protocol=socket -uroot -p -Nse 'SELECT 1'
```

При ответе `1` приведите `DB_ROOT_PASSWORD` в `.env` к действующему паролю. Команда `compgen -e | grep -E '^(APP_ENV|DB_.*|COMPOSE_.*)$'` выводит только имена экспортированных переменных. Уберите конфликтующие значения из оболочки, сохранив имя проекта Compose. Затем в окно обслуживания выполните `docker compose up -d --wait --no-deps --force-recreate mariadb` и повторите первую проверку. Пересоздание контейнера сохраняет том и обновляет окружение.

Если после этого мигратор всё ещё получает 1045, проверьте его пароль и имя учётной записи в `.env`. Для плановой смены паролей используйте `bootstrap` из шага 3 после проверки копии и остановки потребителей базы. Он обновляет пароли трёх ролей. Синхронизируйте API и резервное копирование. Команды `grant` и `grant-backend` выполняйте после успешных миграций.

Если пароль тома неизвестен, сохраните том и выясните, какие данные он содержит. Для базы с данными потребуется восстановить административный доступ или поднять проверенную копию отдельно.
