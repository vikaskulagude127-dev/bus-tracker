/* Firebase Cloud Messaging Service Worker for CampusRide */
importScripts('https://www.gstatic.com/firebasejs/11.0.2/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/11.0.2/firebase-messaging-compat.js');

self.addEventListener('push', (event) => {
  if (!event.data) return;
  try {
    const payload = event.data.json();
    const title = payload?.notification?.title || 'CampusRide Transit Alert';
    const options = {
      body: payload?.notification?.body || 'You have a new CampusRide bus update.',
      icon: '/favicon.ico',
      data: payload?.data || {},
    };
    event.waitUntil(self.registration.showNotification(title, options));
  } catch {
    // Ignore malformed push payload
  }
});
