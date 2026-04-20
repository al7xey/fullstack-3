const STORAGE_KEY = 'todo-notes:notes:v1';
const HASH_TO_PAGE = {
  '#home': 'home',
  '#about': 'about'
};

let swRegistration = null;
let socket = null;

document.addEventListener('DOMContentLoaded', () => {
  void initApp();
});

async function initApp() {
  setupRouting();
  setupNotificationButtons();
  await registerServiceWorker();
  initSocket();

  if (!window.location.hash || !HASH_TO_PAGE[window.location.hash]) {
    window.location.hash = '#home';
  } else {
    await renderCurrentRoute();
  }

  window.addEventListener('online', () => showToast('Сеть восстановлена.', 'success'));
  window.addEventListener('offline', () => showToast('Вы офлайн. Приложение продолжит работать из кэша.', 'warning'));

  await refreshPushButtons();
}

function setupRouting() {
  const tabButtons = document.querySelectorAll('.tab-btn');
  tabButtons.forEach((button) => {
    button.addEventListener('click', () => {
      const page = button.dataset.page === 'about' ? 'about' : 'home';
      const targetHash = '#' + page;
      if (window.location.hash === targetHash) {
        void renderCurrentRoute();
        return;
      }
      window.location.hash = targetHash;
    });
  });

  window.addEventListener('hashchange', () => {
    void renderCurrentRoute();
  });
}

async function renderCurrentRoute() {
  const page = HASH_TO_PAGE[window.location.hash] || 'home';
  setActiveTab(page);
  await loadContentPage(page);
}

async function loadContentPage(page) {
  const container = document.getElementById('content-container');
  if (!container) {
    return;
  }

  try {
    const response = await fetch('/content/' + page + '.html', { cache: 'no-store' });
    if (!response.ok) {
      throw new Error('Failed to load page ' + page + ': ' + response.status);
    }

    const html = await response.text();
    container.innerHTML = html;

    if (page === 'home') {
      initHomeView();
    }
  } catch (error) {
    console.error(error);
    container.innerHTML = '<p class="note-empty">Не удалось загрузить страницу. Проверьте подключение.</p>';
    showToast('Ошибка загрузки контента.', 'error');
  }
}

function setActiveTab(page) {
  const tabButtons = document.querySelectorAll('.tab-btn');
  tabButtons.forEach((button) => {
    const isActive = button.dataset.page === page;
    button.classList.toggle('active', isActive);
    button.setAttribute('aria-current', isActive ? 'page' : 'false');
  });
}

function initHomeView() {
  const noteForm = document.getElementById('note-form');
  const reminderForm = document.getElementById('reminder-form');

  if (noteForm) {
    noteForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const input = document.getElementById('note-text');
      const text = input ? input.value.trim() : '';

      if (!text) {
        showToast('Введите текст заметки.', 'warning');
        return;
      }

      const note = createNote(text, null);
      saveNote(note);
      initNotes();
      noteForm.reset();

      if (socket) {
        socket.emit('newTask', note);
      }

      showToast('Заметка добавлена.', 'success');
    });
  }

  if (reminderForm) {
    reminderForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const textInput = document.getElementById('reminder-text');
      const datetimeInput = document.getElementById('reminder-datetime');

      const text = textInput ? textInput.value.trim() : '';
      const datetimeValue = datetimeInput ? datetimeInput.value : '';

      if (!text) {
        showToast('Введите текст заметки с напоминанием.', 'warning');
        return;
      }

      if (!datetimeValue) {
        showToast('Укажите дату и время напоминания.', 'warning');
        return;
      }

      const parsedReminder = new Date(datetimeValue).getTime();
      if (!Number.isFinite(parsedReminder)) {
        showToast('Некорректная дата напоминания.', 'error');
        return;
      }

      const reminder = Math.max(parsedReminder, Date.now() + 1000);
      const note = createNote(text, reminder);
      saveNote(note);
      initNotes();
      reminderForm.reset();

      if (socket) {
        socket.emit('newReminder', {
          id: note.id,
          text: note.text,
          reminder: note.reminder
        });
      }

      showToast('Заметка с напоминанием создана.', 'success');
    });
  }

  initNotes();
}

function createNote(text, reminder) {
  return {
    id: createId(),
    text,
    reminder,
    createdAt: Date.now()
  };
}

function saveNote(note) {
  const notes = getStoredNotes();
  notes.unshift(note);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(notes));
}

function getStoredNotes() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return [];
    }

    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed;
  } catch (error) {
    console.error(error);
    return [];
  }
}

function renderNotes() {
  const list = document.getElementById('notes-list');
  if (!list) {
    return;
  }

  const notes = getStoredNotes();
  if (!notes.length) {
    list.innerHTML = '<li class="note-empty">Пока нет заметок.</li>';
    return;
  }

  const fragment = document.createDocumentFragment();
  notes.forEach((note) => {
    const item = document.createElement('li');
    item.className = 'note-item';

    const text = document.createElement('p');
    text.textContent = note.text;

    const created = document.createElement('p');
    created.className = 'note-meta';
    created.textContent = 'Создано: ' + formatDate(note.createdAt);

    item.append(text, created);

    if (Number.isFinite(note.reminder)) {
      const reminderText = document.createElement('p');
      reminderText.className = 'note-reminder';
      reminderText.textContent = 'Напоминание: ' + formatDate(note.reminder);
      item.append(reminderText);
    }

    fragment.append(item);
  });

  list.innerHTML = '';
  list.append(fragment);
}

function initNotes() {
  renderNotes();
}

function formatDate(timestamp) {
  if (!Number.isFinite(timestamp)) {
    return '-';
  }

  return new Date(timestamp).toLocaleString();
}

function createId() {
  if (window.crypto && typeof window.crypto.randomUUID === 'function') {
    return window.crypto.randomUUID();
  }

  return String(Date.now()) + '-' + Math.random().toString(16).slice(2);
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) {
    showToast('Service Worker не поддерживается браузером.', 'error');
    return;
  }

  try {
    swRegistration = await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
  } catch (error) {
    console.error(error);
    showToast('Не удалось зарегистрировать Service Worker.', 'error');
  }
}

function initSocket() {
  if (typeof io !== 'function') {
    showToast('Socket.IO клиент не загружен.', 'error');
    return;
  }

  socket = io();

  socket.on('connect', () => {
    showToast('WebSocket подключен.', 'info');
  });

  socket.on('disconnect', () => {
    showToast('WebSocket отключен, работа продолжается локально.', 'warning');
  });

  socket.on('taskAdded', (task) => {
    if (!task || typeof task.text !== 'string') {
      return;
    }

    showToast('Новая заметка от другого клиента: ' + truncate(task.text, 80), 'info');
  });

  socket.on('reminderAdded', (reminder) => {
    if (!reminder || typeof reminder.text !== 'string') {
      return;
    }

    showToast('Другой клиент добавил напоминание: ' + truncate(reminder.text, 80), 'info');
  });

  socket.on('reminderSnoozed', (payload) => {
    if (!payload || !payload.reminderId) {
      return;
    }

    showToast('Напоминание отложено на 5 минут: ' + payload.reminderId, 'info');
  });
}

function setupNotificationButtons() {
  const enableButton = document.getElementById('enable-notifications');
  const disableButton = document.getElementById('disable-notifications');

  if (enableButton) {
    enableButton.addEventListener('click', () => {
      void subscribeToPush();
    });
  }

  if (disableButton) {
    disableButton.addEventListener('click', () => {
      void unsubscribeFromPush();
    });
  }
}

async function subscribeToPush() {
  if (!swRegistration || !('PushManager' in window) || !('Notification' in window)) {
    showToast('Push API не поддерживается браузером.', 'error');
    return;
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    showToast('Разрешение на уведомления не выдано.', 'warning');
    await refreshPushButtons();
    return;
  }

  try {
    let subscription = await swRegistration.pushManager.getSubscription();

    if (!subscription) {
      const response = await fetch('/vapid-public-key');
      if (!response.ok) {
        throw new Error('Не удалось получить VAPID public key.');
      }

      const data = await response.json();
      if (!data.publicKey) {
        throw new Error('VAPID public key отсутствует.');
      }

      subscription = await swRegistration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(data.publicKey)
      });
    }

    const subscribeResponse = await fetch('/subscribe', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ subscription: subscription.toJSON() })
    });

    if (!subscribeResponse.ok) {
      throw new Error('Server rejected push subscription.');
    }

    showToast('Push-уведомления включены.', 'success');
  } catch (error) {
    console.error(error);
    showToast('Ошибка при включении push-уведомлений.', 'error');
  }

  await refreshPushButtons();
}

async function unsubscribeFromPush() {
  if (!swRegistration || !('PushManager' in window) || !('Notification' in window)) {
    showToast('Push API не поддерживается браузером.', 'error');
    return;
  }

  try {
    const subscription = await swRegistration.pushManager.getSubscription();

    if (!subscription) {
      showToast('Подписка уже отключена.', 'info');
      await refreshPushButtons();
      return;
    }

    const unsubscribeResponse = await fetch('/unsubscribe', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        endpoint: subscription.endpoint,
        subscription: subscription.toJSON()
      })
    });

    if (!unsubscribeResponse.ok) {
      throw new Error('Server rejected push unsubscribe request.');
    }

    await subscription.unsubscribe();
    showToast('Push-уведомления отключены.', 'success');
  } catch (error) {
    console.error(error);
    showToast('Ошибка при отключении push-уведомлений.', 'error');
  }

  await refreshPushButtons();
}

async function refreshPushButtons() {
  const enableButton = document.getElementById('enable-notifications');
  const disableButton = document.getElementById('disable-notifications');

  if (!enableButton || !disableButton) {
    return;
  }

  const isPushSupported = 'PushManager' in window && 'Notification' in window;
  if (!isPushSupported) {
    enableButton.disabled = true;
    disableButton.disabled = true;
    return;
  }

  if (Notification.permission === 'denied') {
    enableButton.disabled = true;
    disableButton.disabled = true;
    return;
  }

  if (!swRegistration) {
    enableButton.disabled = false;
    disableButton.disabled = true;
    return;
  }

  const subscription = await swRegistration.pushManager.getSubscription();
  enableButton.disabled = Boolean(subscription);
  disableButton.disabled = !subscription;
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const normalized = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(normalized);
  const outputArray = new Uint8Array(rawData.length);

  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }

  return outputArray;
}

function truncate(value, maxLength) {
  if (value.length <= maxLength) {
    return value;
  }

  return value.slice(0, maxLength - 3) + '...';
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) {
    return;
  }

  const toast = document.createElement('div');
  toast.className = 'toast ' + type;
  toast.textContent = message;

  container.append(toast);

  window.setTimeout(() => {
    toast.remove();
  }, 4200);
}
