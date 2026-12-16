const pushService = require('../src/modules/push/push.service');

/**
 * المرحلة 8 (بند 58) — عناوين وروابط إشعارات Push للأحداث المجدولة.
 * البنية (VAPID + إرسال + dedupe) كانت جاهزة؛ هذا يغطي الأحداث التي
 * كانت تسقط على العنوان العام والرابط الافتراضي الخاطئ.
 */
describe('Push notification building for scheduled events', () => {
    test('device:missing -> missing title + device deep link', () => {
        const n = pushService.buildNotification('device:missing', { id: 42, name: 'AP-1', message: 'جهاز مفقود لم يُرَ منذ 7+ أيام' });
        expect(n.title).toContain('مفقود');
        expect(n.data.url).toBe('/devices?device=42');
        expect(n.body).toContain('مفقود');
    });

    test('ticket:stale -> stuck ticket title + ticket deep link (not device)', () => {
        const n = pushService.buildNotification('ticket:stale', { ticket_id: 7, id: 7, title: 'إنترنت ضعيف', message: 'بلاغ معلق' });
        expect(n.title).toContain('عالقة');
        expect(n.data.url).toBe('/tickets?ticket=7');
    });

    test('device:maintenance-stale -> maintenance title + device link', () => {
        const n = pushService.buildNotification('device:maintenance-stale', { id: 9, message: 'صيانة' });
        expect(n.title).toContain('صيانة');
        expect(n.data.url).toBe('/devices?device=9');
    });

    test('router health + signal degraded + morning report events', () => {
        expect(pushService.buildNotification('router:down', { id: 3 }).data.url).toBe('/devices?device=3');
        expect(pushService.buildNotification('router:overheat', { id: 3 }).title).toContain('حرارة');
        expect(pushService.buildNotification('router:overloaded', { id: 3 }).title).toContain('حمل');
        expect(pushService.buildNotification('signal:degraded', {}).data.url).toBe('/map-points');
        const morning = pushService.buildNotification('report:morning', { message: 'ملخص الصباح' });
        expect(morning.title).toContain('الصباح');
        expect(morning.data.url).toBe('/reports');
        expect(morning.body).toBe('ملخص الصباح');
    });

    test('existing device offline/online titles preserved', () => {
        expect(pushService.buildNotification('device:offline', { id: 1 }).title).toContain('طفي');
        expect(pushService.buildNotification('device:online', { id: 1 }).title).toContain('عاد');
    });

    test('ticket:created/updated with top-level id open the exact ticket (and never look like a device)', () => {
        for (const event of ['ticket:created', 'ticket:updated']) {
            const n = pushService.buildNotification(event, { id: 55, message: 'تحديث', data: { id: 55 } });
            expect(n.data.url).toBe('/tickets?ticket=55');
            expect(n.data.ticket_id).toBe(55);
            expect(n.data.device_id).toBeNull();
        }
        const deleted = pushService.buildNotification('ticket:deleted', { id: 55, message: 'حذف' });
        expect(deleted.data.url).toBe('/tickets');
        expect(deleted.data.device_id).toBeNull();
    });
});
