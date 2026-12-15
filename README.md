# Dictionary

Особистий сайт для вивчення англійських слів, фраз та ідіом. Контекст, рішення і план — у [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md).

## Структура
```
server/          C++20 API: Crow + libpqxx + libsodium (порт 8090)
db/migrations/   SQL-міграції, застосовуються сервером при старті
web/             React + Vite + TypeScript (порт 5190, /api проксі на сервер)
docker/          Dockerfile сервера і клієнта
```

## Запуск через Docker
```bash
docker compose up --build        # → http://localhost:5190
```
Перший зареєстрований користувач стає власником; далі реєстрацію закрито (`DICT_ALLOW_SIGNUP=1`, щоб відкрити).

## Запуск без Docker
Потрібно: CMake ≥ 3.20, компілятор C++20, `libpq-dev libsodium-dev libasio-dev libcurl4-openssl-dev libssl-dev`, Node 22, PostgreSQL 16.

```bash
docker compose up -d db                      # або свій PostgreSQL на localhost:5434 (dict/dict)
cmake -S server -B server/build -G Ninja && cmake --build server/build
(cd server/build && DICT_MIGRATIONS_DIR=../../db/migrations ./dict_server)
cd web && npm install && npm run dev         # → http://localhost:5190
```
Змінні середовища — у [server/.env.example](server/.env.example).

## Вхід через Google
1. Google Cloud Console → APIs & Services → Credentials → OAuth client ID → Web application.
2. Authorized JavaScript origins: адреса сайту (наприклад, `http://localhost:5190`).
3. Client ID → `DICT_GOOGLE_CLIENT_ID`. Кнопка Google зʼявиться на сторінці входу.

## Офлайн і PWA
Service worker працює лише у продакшн-збірці. Перевірити локально: `cd web && npm run build && npx vite preview` (порт 4190, /api проксіюється так само).
На сервері `sw.js` треба віддавати з `Cache-Control: no-cache`, щоб оновлення доходили одразу.

## Нагадування (push)
Ключі VAPID сервер створює сам при першому старті і зберігає в базі — налаштовувати нічого не треба. Опційно:
`DICT_VAPID_SUBJECT` — контакт для push-сервісів (`mailto:…` або `https://…`; за замовчуванням `DICT_PUBLIC_URL`, якщо він https),
`DICT_REMINDER_INTERVAL` — як часто перевіряти нагадування, секунд (30; `0` — вимкнути).
Push працює лише з service worker, тобто в продакшн-збірці, і лише на https (або localhost).

## Демо
`cd web && npm run build:demo` — одна HTML-сторінка без сервера (`dist-demo/index.html`) з прикладами слів і історією тренувань; зміни живуть лише у вкладці.

## Дизайн
Макет і правила інтерфейсу — `UI_KIT.md`.

## Перевірки
```bash
bash server/tests/api_smoke.sh      # вхід і акаунт; проти запущеного сервера з ПОРОЖНЬОЮ базою
bash server/tests/entries_smoke.sh  # словник; теж на порожній базі
bash server/tests/practice_smoke.sh # тренування (картки, відповіді, статуси, режими); теж на порожній базі
bash server/tests/sync_smoke.sh     # синхронізація пристроїв; теж на порожній базі
bash server/tests/push_smoke.sh     # нагадування: шифрування, VAPID, розклад; сервер з DICT_REMINDER_INTERVAL=2, порожня база
cd web && npm run build          # типи + збірка
```
