/**
 * Telemetry Controller — قياسات أداء الواجهة الحقيقية (Web Vitals)
 * ---------------------------------------------------------------
 * POST /api/telemetry/vitals : استقبال قياس واحد من متصفح مستخدم مسجل دخوله.
 *   - نفس metric_id يُحدَّث (upsert) لأن web-vitals يعيد تقرير نفس المقياس
 *     بقيمة أدق لاحقاً (LCP/CLS/INP) — الصف يبقى واحداً لكل قياس.
 *   - CLS يصل مضروباً ×1000 من الواجهة (عدد صحيح) ويُحفظ كما هو.
 * GET  /api/telemetry/vitals : تجميع للمشرف فقط (محمي في المسارات) —
 *   ملخص لكل مقياس (عدد/متوسط/p50/p95) + حسب الصفحة + آخر القياسات.
 */
const { query } = require('../../shared/db');
const { success, respondError } = require('../../shared/utils/response');

const num = (v) => (v === null || v === undefined ? null : Number(v));

/** POST /api/telemetry/vitals — أي دور مسجل دخوله (فني/دعم/مدير) */
const recordVital = async (req, res) => {
    try {
        const { name, value, id, page } = req.body;
        const result = await query(
            `INSERT INTO web_vitals (user_id, metric_name, value, metric_id, page)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (metric_id) DO UPDATE SET
                 user_id = EXCLUDED.user_id,
                 metric_name = EXCLUDED.metric_name,
                 value = EXCLUDED.value,
                 page = EXCLUDED.page,
                 updated_at = NOW()
             RETURNING id`,
            [req.user.id, name, Number(value), id, page]
        );
        success(res, { id: result.rows[0].id }, 'تم الاستلام', 202);
    } catch (err) {
        respondError(req, res, err);
    }
};

/** GET /api/telemetry/vitals?days=7&name=LCP — تجميع أداء (مدير فقط) */
const getVitals = async (req, res) => {
    try {
        const days = parseInt(req.query.days, 10) || 7;
        const name = req.query.name || null;

        const params = [days];
        let range = `created_at >= NOW() - ($1::int * INTERVAL '1 day')`;
        if (name) {
            params.push(name);
            range += ` AND metric_name = $${params.length}`;
        }

        const [totalsRes, summaryRes, byPageRes, recentRes] = await Promise.all([
            query(
                `SELECT COUNT(*)::int AS total,
                        COUNT(DISTINCT user_id)::int AS users,
                        COUNT(DISTINCT page)::int AS pages
                 FROM web_vitals WHERE ${range}`,
                params
            ),
            query(
                `SELECT metric_name,
                        COUNT(*)::int AS count,
                        ROUND(AVG(value)::numeric, 1)::float AS avg,
                        percentile_cont(0.5) WITHIN GROUP (ORDER BY value) AS p50,
                        percentile_cont(0.95) WITHIN GROUP (ORDER BY value) AS p95,
                        MAX(value) AS max
                 FROM web_vitals WHERE ${range}
                 GROUP BY metric_name
                 ORDER BY metric_name`,
                params
            ),
            query(
                `SELECT page, metric_name,
                        COUNT(*)::int AS count,
                        ROUND(AVG(value)::numeric, 1)::float AS avg,
                        percentile_cont(0.95) WITHIN GROUP (ORDER BY value) AS p95
                 FROM web_vitals WHERE ${range}
                 GROUP BY page, metric_name
                 ORDER BY metric_name, p95 DESC
                 LIMIT 30`,
                params
            ),
            query(
                `SELECT v.id, v.metric_name, v.value, v.metric_id, v.page, v.created_at, u.username
                 FROM web_vitals v
                 LEFT JOIN users u ON u.id = v.user_id
                 WHERE ${range.replace(/created_at/g, 'v.created_at').replace(/metric_name/g, 'v.metric_name')}
                 ORDER BY v.created_at DESC
                 LIMIT 50`,
                params
            ),
        ]);

        const normalize = (row) => ({
            ...row,
            count: row.count !== undefined ? Number(row.count) : undefined,
            avg: row.avg !== undefined ? num(row.avg) : undefined,
            p50: row.p50 !== undefined ? num(row.p50) : undefined,
            p95: row.p95 !== undefined ? num(row.p95) : undefined,
            max: row.max !== undefined ? num(row.max) : undefined,
        });

        success(res, {
            days,
            name,
            generatedAt: new Date().toISOString(),
            totals: {
                total: Number(totalsRes.rows[0]?.total || 0),
                users: Number(totalsRes.rows[0]?.users || 0),
                pages: Number(totalsRes.rows[0]?.pages || 0),
            },
            summary: summaryRes.rows.map(normalize),
            byPage: byPageRes.rows.map(normalize),
            recent: recentRes.rows.map((r) => ({ ...r, value: num(r.value) })),
        });
    } catch (err) {
        respondError(req, res, err);
    }
};

module.exports = { recordVital, getVitals };
