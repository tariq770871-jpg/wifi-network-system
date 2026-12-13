const { query, pool } = require('../../shared/db');
const { parsePagination, buildMeta } = require('../../shared/utils/pagination');
const { scheduleCoordinateCache } = require('../map-tiles/map-tiles.service');

const POINT_SELECT = `
    SELECT mp.*, creator.full_name as creator_name, reviewer.full_name as reviewer_name,
           d.name as device_name, d.site_id as device_site_id, s.name as site_name
    FROM map_points mp
    LEFT JOIN users creator ON mp.created_by = creator.id
    LEFT JOIN users reviewer ON mp.reviewed_by = reviewer.id
    LEFT JOIN devices d ON mp.device_id = d.id
    LEFT JOIN sites s ON COALESCE(mp.site_id, d.site_id) = s.id
`;

class MapPointsService {
    static async getAll(queryParams = {}) {
        const status = queryParams.status;
        const { page, limit, offset } = parsePagination(queryParams);
        let sql = POINT_SELECT;
        let where = ' WHERE 1=1';
        const params = [];

        if (status) {
            params.push(status);
            where += ` AND mp.status = $${params.length}`;
        }
        if (queryParams.device_id) {
            params.push(Number(queryParams.device_id));
            where += ` AND mp.device_id = $${params.length}`;
        }
        if (queryParams.site_id) {
            params.push(Number(queryParams.site_id));
            where += ` AND COALESCE(mp.site_id, d.site_id) = $${params.length}`;
        }

        sql += where + ` ORDER BY mp.created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;

        const countSql = `SELECT COUNT(*)::int AS total FROM map_points mp
            LEFT JOIN devices d ON mp.device_id = d.id${where}`;
        const countResult = await query(countSql, params);
        const result = await query(sql, [...params, limit, offset]);
        return { items: result.rows, pagination: buildMeta(page, limit, countResult.rows[0].total) };
    }

    static async getById(id) {
        const result = await query(`${POINT_SELECT} WHERE mp.id = $1`, [id]);
        if (result.rows.length === 0) {
            throw { statusCode: 404, message: 'النقطة غير موجودة' };
        }
        return result.rows[0];
    }

    /**
     * اقتراح إحداثية — من أي مستخدم (فني/مدير/دعم).
     * كل المقترحات تُحفظ pending؛ لا تُثبّت على الجهاز قبل موافقة جهة مخوّلة.
     */
    static async create({ name, note, location_lat, location_lng, device_id, site_id }, createdBy) {
        let pointName = name && String(name).trim();
        let inheritedSite = site_id || null;

        if (device_id) {
            const dev = await query(
                'SELECT id, name, site_id FROM devices WHERE id = $1',
                [device_id]
            );
            if (dev.rows.length === 0) {
                throw { statusCode: 404, message: 'الجهاز المطلوب غير موجود' };
            }
            if (!pointName) pointName = dev.rows[0].name;
            if (!inheritedSite) inheritedSite = dev.rows[0].site_id;
        }

        if (!pointName) {
            throw { statusCode: 400, message: 'اسم النقطة أو الجهاز مطلوب' };
        }

        const result = await query(
            `INSERT INTO map_points
                (name, note, location_lat, location_lng, device_id, site_id, created_by, status)
             VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending') RETURNING *`,
            [pointName, note || null, location_lat, location_lng, device_id || null, inheritedSite, createdBy]
        );

        return result.rows[0];
    }

    /**
     * مراجعة مقترح. عند الموافقة على مقترح مرتبط بجهاز تُثبّت الإحداثية رسمياً على الجهاز
     * داخل نفس المعاملة — لا يوجد مسار يُثبّت الإحداثية بدون موافقة.
     */
    static async review(id, status, reviewedBy) {
        if (!['approved', 'rejected'].includes(status)) {
            throw { statusCode: 400, message: 'الحالة يجب أن تكون approved أو rejected' };
        }

        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            const found = await client.query(
                'SELECT id, status, location_lat, location_lng, device_id, site_id FROM map_points WHERE id = $1 FOR UPDATE',
                [id]
            );
            if (found.rows.length === 0) {
                await client.query('ROLLBACK');
                throw { statusCode: 404, message: 'النقطة غير موجودة' };
            }
            const point = found.rows[0];
            if (point.status !== 'pending') {
                await client.query('ROLLBACK');
                throw { statusCode: 409, message: 'تمت مراجعة هذا المقترح مسبقاً' };
            }

            const updated = await client.query(
                'UPDATE map_points SET status = $1, reviewed_by = $2, reviewed_at = NOW() WHERE id = $3 RETURNING *',
                [status, reviewedBy, id]
            );

            if (status === 'approved' && point.device_id) {
                await client.query(
                    `UPDATE devices
                        SET location_lat = $1, location_lng = $2,
                            coordinate_source = 'suggestion', gps_accuracy = NULL,
                            site_id = COALESCE($3::int, site_id),
                            updated_at = NOW()
                      WHERE id = $4`,
                    [point.location_lat, point.location_lng, point.site_id, point.device_id]
                );
            }

            await client.query('COMMIT');
            if (status === 'approved' && point.device_id) {
                scheduleCoordinateCache({ lat: point.location_lat, lng: point.location_lng });
            }
            return updated.rows[0];
        } catch (err) {
            // ROLLBACK already done for the 404 path; harmless if called again
            await client.query('ROLLBACK').catch(() => {});
            throw err;
        } finally {
            client.release();
        }
    }

    static async getMyRequests(userId) {
        const result = await query(
            `${POINT_SELECT} WHERE mp.created_by = $1 ORDER BY mp.created_at DESC`,
            [userId]
        );
        return result.rows;
    }

    /** صلاحية التعديل/الحذف: المراجعون أي نقطة، وصاحب المقترح نقاطه المعلّقة فقط */
    static assertCanModify(point, user) {
        const isReviewer = ['admin', 'support'].includes(user?.role);
        const isOwnerPending = Number(point.created_by) === Number(user?.id) && point.status === 'pending';
        if (!isReviewer && !isOwnerPending) {
            throw { statusCode: 403, message: 'يمكنك تعديل أو حذف مقترحاتك المعلّقة فقط' };
        }
    }

    /** تعديل إحداثية/بيانات نقطة — مقترح الجهاز يبقى معلّقاً حتى يُعتمد من جديد */
    static async update(id, { name, note, location_lat, location_lng, site_id }, user) {
        const found = await query(
            'SELECT id, status, created_by, device_id, location_lat, location_lng, site_id FROM map_points WHERE id = $1',
            [id]
        );
        if (found.rows.length === 0) {
            throw { statusCode: 404, message: 'النقطة غير موجودة' };
        }
        MapPointsService.assertCanModify(found.rows[0], user);

        const existing = found.rows[0];
        const coordChanged = (location_lat !== undefined && Number(location_lat) !== Number(existing.location_lat))
            || (location_lng !== undefined && Number(location_lng) !== Number(existing.location_lng))
            || (site_id !== undefined && Number(site_id || 0) !== Number(existing.site_id || 0));

        const sets = [];
        const params = [];
        for (const [column, value] of Object.entries({ name, note, location_lat, location_lng, site_id })) {
            if (value !== undefined) {
                params.push(value);
                sets.push(`${column} = $${params.length}`);
            }
        }
        // FEATURE: تعديل إحداثية نقطة معتمدة يعيدها إلى المعلّقة حتى يوافق المدير قبل تثبيتها مجدداً
        if (coordChanged && existing.status === 'approved') {
            sets.push(`status = $${params.length + 1}`, 'reviewed_by = NULL', 'reviewed_at = NULL');
            params.push('pending');
        }
        if (sets.length === 0) return found.rows[0];
        params.push(id);
        const result = await query(
            `UPDATE map_points SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`,
            params
        );
        return result.rows[0];
    }

    static async delete(id, user) {
        const found = await query(
            'SELECT id, status, created_by FROM map_points WHERE id = $1',
            [id]
        );
        if (found.rows.length === 0) {
            throw { statusCode: 404, message: 'النقطة غير موجودة' };
        }
        MapPointsService.assertCanModify(found.rows[0], user);
        await query('DELETE FROM map_points WHERE id = $1', [id]);
    }
}

module.exports = MapPointsService;
