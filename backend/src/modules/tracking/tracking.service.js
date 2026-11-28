const { query } = require('../../shared/db');
const { scheduleCoordinateCache } = require('../map-tiles/map-tiles.service');

class TrackingService {
    /**
     * حالة التتبع لمستخدم (للواجهة قبل بدء البث)
     * تُرجع السبب الدقيق عند المنع: غير مفعّل أم موقوف بحق الاعتراض
     */
    static async getTrackingStatus(userId) {
        const userResult = await query(
            `SELECT u.tracking_enabled, u.tracking_veto,
                    (SELECT MAX(created_at) FROM tracking_logs WHERE user_id = u.id) AS last_log_at
             FROM users u WHERE u.id = $1`,
            [userId]
        );

        if (userResult.rows.length === 0) {
            throw { statusCode: 404, message: 'المستخدم غير موجود' };
        }

        const user = userResult.rows[0];
        const vetoed = !!user.tracking_veto;
        const disabled = !user.tracking_enabled;

        return {
            tracking_enabled: !!user.tracking_enabled,
            tracking_veto: vetoed,
            can_track: !vetoed && !disabled,
            last_log_at: user.last_log_at,
            // السبب الدقيق للمنع — الواجهة تعرضه مباشرة للمستخدم
            reason: vetoed
                ? 'التتبع موقوف بحق الاعتراض من الإدارة'
                : disabled
                    ? 'التتبع غير مفعّل لحسابك — تواصل مع المدير لتفعيله'
                    : null,
        };
    }

    /**
     * Log a technician's location
     */
    static async logLocation(userId, { lat, lng, heading, speed, battery, signal_dbm, ticket_id }) {
        // Verify tracking is enabled and not vetoed
        const userResult = await query(
            'SELECT tracking_enabled, tracking_veto FROM users WHERE id = $1',
            [userId]
        );

        if (userResult.rows.length === 0) {
            throw { statusCode: 404, message: 'المستخدم غير موجود' };
        }

        const user = userResult.rows[0];

        // رسائل مفصّلة تميّز بين (غير مفعّل) و (موقوف بحق الاعتراض)
        if (user.tracking_veto) {
            throw { statusCode: 403, code: 'TRACKING_VETOED', message: 'التتبع موقوف بحق الاعتراض من الإدارة — لا يمكن حفظ الموقع' };
        }
        if (!user.tracking_enabled) {
            throw { statusCode: 403, code: 'TRACKING_DISABLED', message: 'التتبع غير مفعّل لحسابك — تواصل مع المدير لتفعيله ثم أعد المحاولة' };
        }

        const result = await query(
            'INSERT INTO tracking_logs (user_id, lat, lng, heading, speed, battery, signal_dbm, ticket_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *',
            [userId, lat, lng, heading, speed, battery, signal_dbm, ticket_id]
        );

        const log = result.rows[0];
        // كل إحداثية يرسلها الفني تُحفظ بلاطاتها حول الموقع للعمل دون إنترنت لاحقاً
        scheduleCoordinateCache({ lat: log.lat, lng: log.lng });
        return log;
    }

    /**
     * Get last known location of all technicians
     */
    static async getLiveLocations(siteId = null) {
        const params = [];
        let siteFilter = '';
        if (siteId) {
            params.push(Number(siteId));
            // الموقع المرتبط ببلاغ في الشبكة المختارة فقط — بلا إرجاع كل الفنيين
            siteFilter = ` AND t.site_id = $${params.length}`;
        }
        const result = await query(`
            SELECT DISTINCT ON (tl.user_id)
                tl.user_id,
                tl.lat,
                tl.lng,
                tl.heading,
                tl.speed,
                tl.battery,
                tl.signal_dbm,
                tl.ticket_id,
                t.site_id,
                tl.created_at as last_update,
                tl.created_at as updated_at,
                u.full_name,
                u.username,
                u.tracking_enabled,
                u.tracking_veto
            FROM tracking_logs tl
            JOIN users u ON tl.user_id = u.id
            LEFT JOIN tickets t ON t.id = tl.ticket_id
            WHERE u.role = 'technician'${siteFilter}
            ORDER BY tl.user_id, tl.created_at DESC
        `, params);

        return result.rows;
    }

    /**
     * Get technician path history
     */
    static async getTechnicianPath(userId, { from, to } = {}) {
        let sql = `
            SELECT lat, lng, heading, speed, battery, signal_dbm, created_at
            FROM tracking_logs
            WHERE user_id = $1
        `;
        const params = [userId];

        if (from && to) {
            sql += ' AND created_at BETWEEN $2 AND $3';
            params.push(from, to);
        }

        sql += ' ORDER BY created_at ASC';

        const result = await query(sql, params);
        return result.rows;
    }

    /**
     * Log a signal reading (for heatmap)
     */
    static async logSignal(userId, { lat, lng, signal_dbm, ssid, ticket_id }) {
        const result = await query(
            'INSERT INTO signal_readings (user_id, ticket_id, lat, lng, signal_dbm, ssid) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
            [userId, ticket_id, lat, lng, signal_dbm, ssid]
        );

        return result.rows[0];
    }

    /**
     * Get signal readings with optional filters
     */
    static async getSignalReadings({ ticket_id, from, to } = {}) {
        let sql = `
            SELECT sr.*, u.full_name as technician_name
            FROM signal_readings sr
            JOIN users u ON sr.user_id = u.id
            WHERE 1=1
        `;
        const params = [];
        let paramIndex = 1;

        if (ticket_id) {
            sql += ` AND sr.ticket_id = $${paramIndex}`;
            params.push(ticket_id);
            paramIndex++;
        }
        if (from && to) {
            sql += ` AND sr.timestamp BETWEEN $${paramIndex} AND $${paramIndex + 1}`;
            params.push(from, to);
        }

        sql += ' ORDER BY sr.timestamp DESC';

        const result = await query(sql, params);
        return result.rows;
    }
}

module.exports = TrackingService;
