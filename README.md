# Todo Notes PWA (Контрольная работа №3)

Полностью рабочее PWA-приложение заметок для практик 13-17:

- Service Worker
- Web App Manifest
- HTTPS + App Shell
- WebSocket (Socket.IO)
- Push-уведомления (web-push)
- Напоминания и `snooze` на 5 минут

## Технологии

- Frontend: HTML, CSS, JavaScript
- Backend: Node.js + Express
- Realtime: Socket.IO
- Push: web-push
- Хранение заметок: `localStorage`
- HTTPS для локальной разработки: `mkcert`

## Структура проекта

```text
.
├─ content/
│  ├─ home.html
│  └─ about.html
├─ icons/
│  ├─ favicon.ico
│  ├─ favicon-16x16.png
│  ├─ favicon-32x32.png
│  ├─ favicon-48x48.png
│  ├─ favicon-64x64.png
│  ├─ favicon-128x128.png
│  ├─ favicon-256x256.png
│  ├─ favicon-512x512.png
│  ├─ icon-152x152.png
│  ├─ icon-192x192.png
│  └─ icon-512x512.png
├─ scripts/
│  ├─ generate-vapid.js
│  └─ start-https.js
├─ certs/
│  └─ .gitkeep
├─ index.html
├─ styles.css
├─ app.js
├─ sw.js
├─ manifest.json
├─ server.js
├─ package.json
├─ .env.example
├─ .gitignore
└─ README.md
```

## Установка

```bash
npm install
```

## Настройка .env

1. Скопируйте шаблон:

```bash
cp .env.example .env
```

На Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

2. Сгенерируйте VAPID-ключи:

```bash
npm run generate:vapid
```

3. Вставьте значения в `.env`:

```env
VAPID_PUBLIC_KEY=...
VAPID_PRIVATE_KEY=...
```

## Настройка HTTPS через mkcert

1. Установите `mkcert` и локальный CA:

```bash
mkcert -install
```

2. Сгенерируйте сертификаты в папку `certs/`:

```bash
mkcert -key-file certs/localhost-key.pem -cert-file certs/localhost.pem localhost 127.0.0.1 ::1
```

Или через npm script:

```bash
npm run certs:mkcert
```

3. Проверьте `.env`:

```env
USE_HTTPS=false
SSL_KEY_PATH=certs/localhost-key.pem
SSL_CERT_PATH=certs/localhost.pem
```

`USE_HTTPS` можно оставить `false`, если вы запускаете `npm run start:https` (скрипт сам включает HTTPS).

## Запуск

### HTTP

```bash
npm run start
```

или

```bash
npm run dev
```

### HTTPS (для push и демонстрации PWA)

```bash
npm run start:https
```

По умолчанию HTTPS поднимется на `https://localhost:3443`.

## Как проверить требования

### 1) PWA и installable

1. Откройте `https://localhost:3443`.
2. В DevTools -> Application проверьте:
   - `Manifest` (валиден, иконки подхватились)
   - `Service Workers` (зарегистрирован и активен)
3. Нажмите Install (иконка установки в браузере).
4. Убедитесь, что приложение открывается как отдельное окно (`display: standalone`).

### 2) Offline и App Shell

1. Откройте приложение, перейдите на `Главная` и `О приложении`.
2. В DevTools -> Network включите `Offline`.
3. Обновите страницу.
4. Ожидаемое поведение:
   - shell (шапка + вкладки + кнопки) загружается из кэша
   - `content/home.html` и `content/about.html` открываются офлайн
   - можно добавлять заметки (они сохраняются в `localStorage`)

### 3) WebSocket

1. Откройте приложение в двух вкладках/окнах.
2. В первой добавьте обычную заметку.
3. Во второй появится toast о событии `taskAdded`.

### 4) Push

1. Нажмите `Включить уведомления`.
2. Разрешите системные уведомления в браузере.
3. Убедитесь, что подписка уходит на `POST /subscribe`.

### 5) Reminder

1. На главной создайте заметку с датой/временем через форму `Заметка с напоминанием`.
2. Клиент отправит `newReminder`, сервер запланирует таймер в `Map`.
3. В момент времени получите системное push-уведомление (даже при закрытой вкладке, если браузер разрешает фоновые push).

### 6) Snooze

1. В push-уведомлении напоминания нажмите `Отложить на 5 минут`.
2. Service Worker вызовет `POST /snooze?reminderId=...`.
3. Сервер отменит старый timeout и создаст новый на 5 минут.
4. Через 5 минут придет повторное уведомление.

## Карта файлов (что за что отвечает)

- `index.html` - App Shell: шапка, вкладки, контейнер динамического контента, кнопки push.
- `content/home.html` - формы обычной заметки и заметки с напоминанием + список заметок.
- `content/about.html` - страница «О приложении».
- `app.js` - маршрутизация shell, localStorage, формы, Socket.IO, push subscribe/unsubscribe.
- `sw.js` - кеширование (`Cache First`/`Network First`), offline fallback, push, `notificationclick`, snooze action.
- `manifest.json` - метаданные установки PWA.
- `server.js` - Express + HTTPS, Socket.IO, web-push, endpoints `/subscribe`, `/unsubscribe`, `/snooze`, таймеры напоминаний.
- `scripts/generate-vapid.js` - генератор VAPID-ключей.
- `scripts/start-https.js` - запуск сервера в HTTPS-режиме.

## NPM scripts

- `npm run dev` - запуск сервера (HTTP)
- `npm run start` - запуск сервера (HTTP)
- `npm run start:https` - запуск сервера в HTTPS
- `npm run generate:vapid` - генерация VAPID-ключей
- `npm run certs:mkcert` - генерация локальных HTTPS-сертификатов через mkcert

## Важно

- Для полноценной проверки push нужен HTTPS и заполненный `.env` с VAPID-ключами.
- Заметки хранятся только в `localStorage` текущего браузера.
- Активные таймеры напоминаний хранятся в памяти Node.js процесса (после рестарта сервера нужно создать их заново).
