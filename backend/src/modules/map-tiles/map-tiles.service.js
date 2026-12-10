/**
 * خدمة بلاطات الخرائط — كاش محلي على القرص + وكيل للمزوّد.
 *
 * الهدف: تعمل الخريطة (عادية وقمر صناعي) دون إنترنت، وتُحفظ البلاطات حول كل
 * إحداثية حدّثها الفني/المستخدم عبر GPS أو يدوياً أو بعد اعتماد مقترح.
 *
 * لا تعتمد على مكتبات خارجية: تستخدم https المدمج في Node.
 */
const fsp = require('fs/promises');
const https = require('https');
const path = require('path');
const { URL } = require('url');
const { query } = require('../../shared/db');
const logger = require('../../shared/utils/logger');

// من backend/src/modules/map-tiles إلى backend/public/map-tiles (نفس المجلد الذي يخدمه app.js)
const CACHE_ROOT = path.resolve(__dirname, '..', '..', '..', 'public', 'map-tiles');
const MAX_TILE_BYTES = 3 * 1024 * 1024;
const MAX_AREA_TILES = 500;
const FAILURE_TTL_MS = 60 * 1000;
const CACHE_THROTTLE_MS = 10 * 60 * 1000;

const HEADERS = { 'User-Agent': 'WiFiNetworkSystem/1.0 (offline tile cache)' };

// ملاحظة: tile.openstreetmap.org غير قابل للوصول من هذه البيئة (تنتهي مهلة الاتصال)،
// لذا مصدر الشوارع هو Esri World Street Map على نفس المضيف الذي يعمل بنجاح.
// البلاطات تُحفظ محلياً بنفس المسار {layer}/{z}/{x}/{y}.png فلا يتأثر الوضع دون إنترنت.
const PROVIDERS = {
    street: {
        host: 'server.arcgisonline.com',
        path: (z, x, y) => `/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${z}/${y}/${x}`,
        headers: HEADERS,
    },
    satellite: {
        host: 'server.arcgisonline.com',
        path: (z, x, y) => `/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
        headers: HEADERS,
    },
};

// احتياط ثانٍ إن تعذّر الوصول إلى Esri يوماً ما — لا يؤثر على الكاش المحلي
const FALLBACK_PROVIDERS = {
    street: [{
        host: 'basemaps.cartocdn.com',
        path: (z, x, y) => `/rastertiles/voyager/${z}/${x}/${y}.png`,
        headers: HEADERS,
    }],
};

const VALID_LAYERS = [...Object.keys(PROVIDERS), 'offline'];

// منع إغراء المزوّد بإعادة طلب بلاطة فشلت للتو
const recentFailures = new Map();
// منع إعادة ملء نفس المنطقة مع كل إرسال GPS متتالي
const recentAreas = new Map();

const validLayer = (layer) => VALID_LAYERS.includes(layer);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function tileFilePath(layer, z, x, y) {
    return path.join(CACHE_ROOT, layer, String(z), String(x), `${y}.png`);
}

function detectImageType(buffer) {
    if (buffer.length > 3 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
        return 'image/png';
    }
    if (buffer.length > 2 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
        return 'image/jpeg';
    }
    return 'image/png';
}

/** حساب مدى البلاطات المحيطة بنقطة ضمن نصف قطر بالأمتار */
function tileBounds(lat, lng, radiusM, zoom) {
    const n = 2 ** zoom;
    const dLat = radiusM / 111320;
    const cosLat = Math.max(0.01, Math.cos((lat * Math.PI) / 180));
    const dLng = radiusM / (111320 * cosLat);

    const tile = (la, lo) => {
        const x = Math.floor(((lo + 180) / 360) * n);
        const latRad = (clamp(la, -85.05112878, 85.05112878) * Math.PI) / 180;
        const y = Math.floor(((1 - Math.asinh(Math.tan(latRad)) / Math.PI) / 2) * n);
        return { x: clamp(x, 0, n - 1), y: clamp(y, 0, n - 1) };
    };

    const a = tile(lat - dLat, lng - dLng);
    const b = tile(lat + dLat, lng + dLng);
    return {
        xMin: Math.min(a.x, b.x), xMax: Math.max(a.x, b.x),
        yMin: Math.min(a.y, b.y), yMax: Math.max(a.y, b.y),
    };
}

function download(url, headers, redirects = 0) {
    return new Promise((resolve, reject) => {
        const req = https.get(url, { headers, timeout: 12000 }, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 3) {
                res.resume();
                const next = new URL(res.headers.location, url).toString();
                download(next, headers, redirects + 1).then(resolve, reject);
                return;
            }
            if (res.statusCode !== 200) {
                res.resume();
                reject(new Error(`provider HTTP ${res.statusCode}`));
                return;
            }
            const type = res.headers['content-type'] || '';
            if (!type.startsWith('image/')) {
                res.resume();
                reject(new Error(`provider returned ${type}`));
                return;
            }
            const chunks = [];
            let size = 0;
            res.on('data', (chunk) => {
                size += chunk.length;
                if (size > MAX_TILE_BYTES) {
                    res.destroy(new Error('tile too large'));
                    return;
                }
                chunks.push(chunk);
            });
            res.on('end', () => resolve(Buffer.concat(chunks)));
            res.on('error', reject);
        });
        req.on('timeout', () => req.destroy(new Error('provider timeout')));
        req.on('error', reject);
    });
}

async function readCached(layer, z, x, y) {
    try {
        return await fsp.readFile(tileFilePath(layer, z, x, y));
    } catch (err) {
        if (err.code === 'ENOENT') return null;
        throw err;
    }
}

/**
 * بلاطة واحدة: من القرص أولاً، وإلا من المزوّد ثم تُحفظ للمرة القادمة.
 * الطبقة `offline` تقرأ كاش القمر الصناعي أولاً ثم كاش الشوارع، ولا تطلب من الإنترنت أبداً.
 */
async function getTile(layer, z, x, y, { offlineOnly = false } = {}) {
    if (!validLayer(layer)) throw { statusCode: 400, message: 'طبقة الخريطة غير صالحة' };

    if (layer === 'offline') {
        const satellite = await readCached('satellite', z, x, y);
        if (satellite) return { buffer: satellite, contentType: detectImageType(satellite), fromCache: true };
    }
    const diskLayer = layer === 'offline' ? 'street' : layer;
    const cached = await readCached(diskLayer, z, x, y);
    if (cached) return { buffer: cached, contentType: detectImageType(cached), fromCache: true };
    if (offlineOnly || layer === 'offline') return null;

    const key = `${layer}/${z}/${x}/${y}`;
    const failedAt = recentFailures.get(key);
    if (failedAt && Date.now() - failedAt < FAILURE_TTL_MS) return null;

    const sources = [PROVIDERS[layer], ...(FALLBACK_PROVIDERS[layer] || [])];
    for (const provider of sources) {
        const url = `https://${provider.host}${provider.path(z, x, y)}`;
        try {
            const buffer = await download(url, provider.headers);
            const file = tileFilePath(layer, z, x, y);
            await fsp.mkdir(path.dirname(file), { recursive: true });
            await fsp.writeFile(file, buffer);
            recentFailures.delete(key);
            return { buffer, contentType: detectImageType(buffer), fromCache: false };
        } catch {
            // جرّب المزوّد التالي قبل إعلان فشل البلاطة
        }
    }
    recentFailures.set(key, Date.now());
    if (recentFailures.size > 5000) recentFailures.clear();
    return null;
}

/** حفظ بلاطات منطقة حول إحداثية (يُستدعى بعد تحديث GPS/إحداثية يدوية/اعتماد مقترح) */
async function cacheArea({ lat, lng, radius_m: radiusM = 1000, layer = 'street', zoom_min: zoomMin = 12, zoom_max: zoomMax = 17 }, createdBy) {
    if (!PROVIDERS[layer]) throw { statusCode: 400, message: 'طبقة الخريطة غير صالحة للتخزين' };
    const zMin = clamp(Number(zoomMin) || 12, 8, 18);
    const zMax = clamp(Number(zoomMax) || 17, zMin, 18);
    const radius = clamp(Number(radiusM) || 1000, 100, 5000);
    let saved = 0;
    let already = 0;
    let failed = 0;

    outer:
    for (let z = zMin; z <= zMax; z += 1) {
        const b = tileBounds(lat, lng, radius, z);
        for (let x = b.xMin; x <= b.xMax; x += 1) {
            for (let y = b.yMin; y <= b.yMax; y += 1) {
                if (saved + already + failed >= MAX_AREA_TILES) break outer;
                if (await readCached(layer, z, x, y)) {
                    already += 1;
                    continue;
                }
                const tile = await getTile(layer, z, x, y);
                if (tile) saved += 1;
                else failed += 1;
            }
        }
    }

    const result = await query(
        `INSERT INTO map_tile_cache_areas
            (lat, lng, radius_m, layer, zoom_min, zoom_max, tile_count, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
        [lat, lng, radius, layer, zMin, zMax, saved, createdBy || null]
    );

    return { area: result.rows[0], tiles_saved: saved, tiles_already: already, tiles_failed: failed };
}

/**
 * جدولة خفيفة لتخزين بلاطات الإحداثية المحدّثة — لا تؤخّر الطلب الأصلي.
 * تتخطى Tests حتى لا تعتمد الاختبارات على الإنترنت، وتتخطى المناطق المخزّنة حديثاً.
 */
function scheduleCoordinateCache({ lat, lng }, layers = ['street', 'satellite']) {
    if (process.env.NODE_ENV === 'test') return;
    const latNum = Number(lat);
    const lngNum = Number(lng);
    if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) return;

    const now = Date.now();
    const placeKey = `${latNum.toFixed(3)}:${lngNum.toFixed(3)}`;
    for (const layer of layers) {
        if (!PROVIDERS[layer]) continue;
        const key = `${placeKey}:${layer}`;
        const last = recentAreas.get(key);
        if (last && now - last < CACHE_THROTTLE_MS) continue;
        recentAreas.set(key, now);
        if (recentAreas.size > 5000) recentAreas.clear();

        cacheArea({
            lat: latNum, lng: lngNum, radius_m: 300,
            layer, zoom_min: 13, zoom_max: 16,
        }).catch((err) => logger.error('[map-tiles] area cache failed:', err.message));
    }
}

/** حفظ بلاطات حول كل إحداثيات النظام المعروفة — زر "تحميل للعمل بدون إنترنت" */
async function cacheAllCoordinates(createdBy) {
    const result = await query(`
        WITH last_tracking AS (
            -- CTE مستقل: ORDER BY هنا يخص DISTINCT ON ولا يُفسَّر كترتيب للـ UNION
            SELECT DISTINCT ON (user_id) lat, lng
              FROM tracking_logs
             WHERE lat IS NOT NULL AND lng IS NOT NULL
             ORDER BY user_id, created_at DESC
        ),
        coords AS (
            SELECT location_lat AS lat, location_lng AS lng FROM devices
             WHERE location_lat IS NOT NULL AND location_lng IS NOT NULL
            UNION ALL
            SELECT location_lat AS lat, location_lng AS lng FROM map_points
             WHERE status = 'approved' AND location_lat IS NOT NULL AND location_lng IS NOT NULL
            UNION ALL
            SELECT lat, lng FROM last_tracking
        )
        SELECT DISTINCT ON (round(lat::numeric, 3), round(lng::numeric, 3)) lat, lng
        FROM coords
        ORDER BY round(lat::numeric, 3), round(lng::numeric, 3)
    `);

    const areas = [];
    let tilesSaved = 0;
    // حدّ عملي حتى لا نُثقل المزوّد أو الخادم عند الضغط على الزر
    for (const row of result.rows.slice(0, 20)) {
        const summary = await cacheArea({
            lat: Number(row.lat), lng: Number(row.lng),
            radius_m: 500, layer: 'street', zoom_min: 12, zoom_max: 16,
        }, createdBy);
        areas.push({ lat: row.lat, lng: row.lng, tiles_saved: summary.tiles_saved });
        tilesSaved += summary.tiles_saved;
    }

    return { areas_processed: areas.length, tiles_saved: tilesSaved, areas };
}

async function getStatus() {
    async function countFiles(folder) {
        let count = 0;
        let entries;
        try { entries = await fsp.readdir(folder, { withFileTypes: true }); } catch { return 0; }
        for (const entry of entries) {
            if (entry.isDirectory()) count += await countFiles(path.join(folder, entry.name));
            else if (entry.name.endsWith('.png')) count += 1;
        }
        return count;
    }

    let cachedTiles = 0;
    for (const layer of Object.keys(PROVIDERS)) {
        cachedTiles += await countFiles(path.join(CACHE_ROOT, layer));
    }
    const areas = await query(
        'SELECT id, lat, lng, layer, tile_count, created_at FROM map_tile_cache_areas ORDER BY created_at DESC LIMIT 20'
    );
    return { cached_tiles: cachedTiles, recent_areas: areas.rows };
}

module.exports = {
    CACHE_ROOT,
    PROVIDERS,
    validLayer,
    tileBounds,
    getTile,
    cacheArea,
    cacheAllCoordinates,
    scheduleCoordinateCache,
    getStatus,
};
