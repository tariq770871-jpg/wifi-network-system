/* Service Worker - WiFi Network Management System
 * ------------------------------------------------
 * استراتيجية (محدثة):
 * - التنقل (HTML): Network First — يضمن حصول المستخدم على آخر نسخة دائماً
 * - /assets/* (ملفات مُ hashes): Cache First — محتواها غير متغير
 * - بلاطات الخرائط: Cache First في كاش مستقل — تعمل الخريطة دون إنترنت
 * - API: Network First (مع fallback عند انقطاع الشبكة)
 * - لا نكاشي أبداً: /api/auth (أمان)
 */
// BUMP: مع كل نشر جديد — v13 (إصلاح نص الخطأ + دوال الفروع + 500 التقارير)
const CACHE_NAME = 'wifi-dashboard-v25';
const TILE_CACHE_NAME = 'wifi-map-tiles-v1';
const APP_SHELL = ['/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/logo.svg'];

// PERFORMANCE: سقف كاش البلاطات — بلا حد كان يكبر بلا نهاية في متصفح الفني.
// cache.keys() يعيد الطلبات بترتيب إدخالها (الأقدم أولاً) فحذف المقدمة يحذف الأقدم.
const MAX_TILE_ENTRIES = 600;

async function trimTileCache(cache) {
    try {
        const keys = await cache.keys();
        if (!keys || keys.length <= MAX_TILE_ENTRIES) return;
        const excess = keys.slice(0, keys.length - MAX_TILE_ENTRIES);
        await Promise.all(excess.map((k) => cache.delete(k)));
    } catch { /* التنظيف لا يجب أن يكسر تحميل البلاطات أبداً */ }
}

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        const keys = await caches.keys();
        await Promise.all(keys.filter((k) => k !== CACHE_NAME && k !== TILE_CACHE_NAME).map((k) => caches.delete(k)));
        // تقليم كاش بلاطات متراكم من قبل التفعيل أيضاً (نفس الاسم — لا تبديل نسخة)
        const tileCache = await caches.open(TILE_CACHE_NAME);
        await trimTileCache(tileCache);
        await self.clients.claim();
    })());
});

self.addEventListener('fetch', (event) => {
    const { request } = event;
    const url = new URL(request.url);

    // نفس المصدر فقط
    if (url.origin !== self.location.origin) return;

    // بلاطات الخرائط: Cache First — الكاش المستقل لا يُحذف عند تحديث نسخة التطبيق
    if (url.pathname.startsWith('/api/map-tiles/') || url.pathname.startsWith('/map-tiles/')) {
        event.respondWith(
            caches.open(TILE_CACHE_NAME).then(async (cache) => {
                const cached = await cache.match(request);
                if (cached) return cached;
                try {
                    const response = await fetch(request);
                    if (response.ok && response.type === 'basic') {
                        // فشل الحفظ (امتلاء الحصة مثلاً) لا يجب أن يحوّل رداً ناجحاً إلى خطأ
                        try {
                            await cache.put(request, response.clone());
                            await trimTileCache(cache);
                        } catch { /* تجاهل — الرد الشبكي يُعاد كما هو */ }
                    }
                    return response;
                } catch (err) {
                    const fallback = await cache.match(request);
                    return fallback || Response.error();
                }
            })
        );
        return;
    }

    // API: لا تُخزَّن أبداً — الطلبات المتكررة (قائمة الأجهزة كل ثوانٍ) كانت تُكبّر
    // مساحة التخزين في المتصفح وتُعيد بيانات قديمة. الشبكة فقط، والباقي في الواجهة.
    if (url.pathname.startsWith('/api/')) return;

    // ملفات الـ assets المُ hashes: Cache First (اسم الملف يتغير مع كل بناء)
    if (url.pathname.startsWith('/assets/')) {
        event.respondWith(
            caches.match(request).then((cached) => {
                if (cached) return cached;
                return fetch(request).then((response) => {
                    if (response.ok) {
                        const clone = response.clone();
                        caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
                    }
                    return response;
                });
            })
        );
        return;
    }

    // التنقل والبقية: Network First — يمنع تشغيل نسخة قديمة بعد النشر
    event.respondWith(
        fetch(request)
            .then((response) => {
                if (response.ok) {
                    const clone = response.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
                }
                return response;
            })
            .catch(() => caches.match(request).then((cached) => cached || caches.match('/index.html')))
    );
});

/* ─── FEATURE: إشعارات Web Push الحقيقية ───
 * تصل حتى والتطبيق مغلق؛ الضغط على الإشعار يفتح التطبيق وينتقل إلى الجهاز مباشرة.
 */
self.addEventListener('push', (event) => {
    let payload = {};
    try {
        payload = event.data ? event.data.json() : {};
    } catch (err) {
        payload = { body: event.data ? event.data.text() : '' };
    }
    const options = {
        body: payload.body || '',
        icon: payload.icon || '/icon-192.png',
        badge: payload.badge || '/icon-192.png',
        tag: payload.tag,
        renotify: payload.renotify !== false,
        data: payload.data || {},
        actions: payload.actions || [{ action: 'open', title: 'عرض التفاصيل' }],
    };
    event.waitUntil(self.registration.showNotification(payload.title || 'تنبيه من نظام الشبكة', options));
});

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const target = event.notification.data?.url || '/devices';
    const url = new URL(target, self.location.origin).href;
    event.waitUntil(
        (async () => {
            const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
            for (const client of windows) {
                if ('focus' in client) {
                    if (client.url !== url && 'navigate' in client) {
                        client.navigate(url);
                    }
                    return client.focus();
                }
            }
            if (self.clients.openWindow) return self.clients.openWindow(url);
        })()
    );
});
