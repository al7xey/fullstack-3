const fs = require('fs');
const http = require('http');
const https = require('https');
const path = require('path');

const dotenv = require('dotenv');
const express = require('express');
const { Server } = require('socket.io');
const webPush = require('web-push');

dotenv.config();

const ROOT_DIR = __dirname;
const USE_HTTPS = String(process.env.USE_HTTPS || 'false').toLowerCase() === 'true';
const PORT = Number(process.env.PORT || (USE_HTTPS ? 3443 : 3000));

const app = express();
app.use(express.json());

const subscriptions = new Map();
const reminders = new Map();

const vapidSubject = process.env.VAPID_SUBJECT || 'mailto:student@example.com';
const vapidPublicKey = process.env.VAPID_PUBLIC_KEY || '';
const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY || '';
const isVapidConfigured = Boolean(vapidPublicKey && vapidPrivateKey);

if (isVapidConfigured) {
  webPush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);
} else {
  console.warn('[push] VAPID keys are not configured. Push endpoints will return errors until .env is filled.');
}

app.get('/vapid-public-key', (req, res) => {
  if (!isVapidConfigured) {
    res.status(503).json({ error: 'VAPID keys are not configured on server.' });
    return;
  }

  res.json({ publicKey: vapidPublicKey });
});

app.post('/subscribe', (req, res) => {
  if (!isVapidConfigured) {
    res.status(503).json({ error: 'Push is disabled. Configure VAPID keys in .env.' });
    return;
  }

  const subscription = extractSubscription(req.body);
  if (!subscription) {
    res.status(400).json({ error: 'Invalid subscription payload.' });
    return;
  }

  subscriptions.set(subscription.endpoint, subscription);
  res.status(201).json({ success: true, subscriptions: subscriptions.size });
});

app.post('/unsubscribe', (req, res) => {
  const endpoint = extractEndpoint(req.body);
  if (!endpoint) {
    res.status(400).json({ error: 'Missing endpoint in request body.' });
    return;
  }

  const removed = subscriptions.delete(endpoint);
  res.json({ success: removed, subscriptions: subscriptions.size });
});

app.post('/snooze', (req, res) => {
  const reminderId = String(req.query.reminderId || '').trim();
  if (!reminderId) {
    res.status(400).json({ error: 'reminderId query parameter is required.' });
    return;
  }

  const existing = reminders.get(reminderId);
  if (!existing) {
    res.status(404).json({ error: 'Reminder not found or already completed.' });
    return;
  }

  if (existing.timeoutId) {
    clearTimeout(existing.timeoutId);
  }
  if (existing.cleanupTimeoutId) {
    clearTimeout(existing.cleanupTimeoutId);
  }

  const nextReminderAt = Date.now() + 5 * 60 * 1000;
  scheduleReminder(reminderId, existing.text, nextReminderAt);
  io.emit('reminderSnoozed', { reminderId, reminderAt: nextReminderAt });

  res.json({
    success: true,
    reminderId,
    reminderAt: nextReminderAt
  });
});

app.use(express.static(ROOT_DIR));

const server = createHttpServer(app, USE_HTTPS);
const io = new Server(server);

io.on('connection', (socket) => {
  socket.on('newTask', (task) => {
    if (!task || typeof task.text !== 'string') {
      return;
    }

    const text = task.text.trim();
    if (!text) {
      return;
    }

    const payload = {
      id: String(task.id || Date.now()),
      text,
      createdAt: Number(task.createdAt || Date.now())
    };

    socket.broadcast.emit('taskAdded', payload);
  });

  socket.on('newReminder', (reminder) => {
    if (!reminder || typeof reminder.text !== 'string') {
      return;
    }

    const reminderId = String(reminder.id || Date.now()).trim();
    const text = reminder.text.trim();
    const reminderAt = Number(reminder.reminder);

    if (!reminderId || !text || !Number.isFinite(reminderAt)) {
      return;
    }

    scheduleReminder(reminderId, text, reminderAt);

    socket.emit('reminderScheduled', { reminderId, reminderAt });
    socket.broadcast.emit('reminderAdded', {
      reminderId,
      text,
      reminderAt
    });
  });
});

server.listen(PORT, () => {
  const protocol = USE_HTTPS ? 'https' : 'http';
  console.log(`[server] Running on ${protocol}://localhost:${PORT}`);
  if (USE_HTTPS) {
    console.log('[server] HTTPS enabled with local certificates.');
  }
});

function scheduleReminder(reminderId, text, reminderAt) {
  const existing = reminders.get(reminderId);
  if (existing) {
    if (existing.timeoutId) {
      clearTimeout(existing.timeoutId);
    }
    if (existing.cleanupTimeoutId) {
      clearTimeout(existing.cleanupTimeoutId);
    }
  }

  const delay = Math.max(0, reminderAt - Date.now());

  const timeoutId = setTimeout(async () => {
    await sendPushToAll({
      title: 'Напоминание о заметке',
      body: text,
      reminderId,
      url: '/#home'
    });

    io.emit('reminderTriggered', {
      reminderId,
      text,
      reminderAt: Date.now()
    });

    const triggeredReminder = reminders.get(reminderId);
    if (!triggeredReminder) {
      return;
    }

    const cleanupTimeoutId = setTimeout(() => {
      reminders.delete(reminderId);
    }, 60 * 60 * 1000);

    reminders.set(reminderId, {
      ...triggeredReminder,
      timeoutId: null,
      reminderAt: Date.now(),
      cleanupTimeoutId
    });
  }, delay);

  reminders.set(reminderId, {
    timeoutId,
    text,
    reminderAt,
    cleanupTimeoutId: null
  });
}

async function sendPushToAll(payload) {
  if (!isVapidConfigured || subscriptions.size === 0) {
    return;
  }

  const message = JSON.stringify(payload);
  const tasks = [];

  for (const [endpoint, subscription] of subscriptions.entries()) {
    tasks.push(
      webPush.sendNotification(subscription, message).catch((error) => {
        if (error.statusCode === 404 || error.statusCode === 410) {
          subscriptions.delete(endpoint);
        }
      })
    );
  }

  await Promise.allSettled(tasks);
}

function extractSubscription(body) {
  if (!body || typeof body !== 'object') {
    return null;
  }

  if (body.subscription && body.subscription.endpoint) {
    return body.subscription;
  }

  if (body.endpoint) {
    return body;
  }

  return null;
}

function extractEndpoint(body) {
  if (!body || typeof body !== 'object') {
    return null;
  }

  if (typeof body.endpoint === 'string' && body.endpoint) {
    return body.endpoint;
  }

  if (body.subscription && typeof body.subscription.endpoint === 'string') {
    return body.subscription.endpoint;
  }

  return null;
}

function createHttpServer(expressApp, useHttps) {
  if (!useHttps) {
    return http.createServer(expressApp);
  }

  const keyPath = path.resolve(ROOT_DIR, process.env.SSL_KEY_PATH || 'certs/localhost-key.pem');
  const certPath = path.resolve(ROOT_DIR, process.env.SSL_CERT_PATH || 'certs/localhost.pem');

  if (!fs.existsSync(keyPath) || !fs.existsSync(certPath)) {
    throw new Error(
      `HTTPS certificates not found. Expected files:\n- ${keyPath}\n- ${certPath}\nGenerate them with mkcert and update .env.`
    );
  }

  const key = fs.readFileSync(keyPath);
  const cert = fs.readFileSync(certPath);

  return https.createServer({ key, cert }, expressApp);
}
