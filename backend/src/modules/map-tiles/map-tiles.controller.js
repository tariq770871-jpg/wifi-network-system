const MapTilesService = require('./map-tiles.service');
const { success, respondError } = require('../../shared/utils/response');

/** GET /api/map-tiles/:layer/:z/:x/:y.png — بلاطة من الكاش أو من المزوّد (عام للصور فقط) */
const serveTile = async (req, res) => {
    try {
        const tile = await MapTilesService.getTile(
            req.params.layer,
            Number(req.params.z),
            Number(req.params.x),
            Number(req.params.y)
        );
        if (!tile) {
            return res.status(404).type('text/plain').send('البلاطة غير متاحة حالياً — تحقّق من الاتصال أو حدّث كاش الخريطة');
        }
        res.set('Content-Type', tile.contentType);
        res.set('Cache-Control', 'public, max-age=604800, immutable');
        return res.send(tile.buffer);
    } catch (err) {
        return respondError(req, res, err);
    }
};

/** POST /api/map-tiles/cache-area — حفظ بلاطات حول إحداثية (أي مستخدم مخوّل) */
const cacheArea = async (req, res) => {
    try {
        const result = await MapTilesService.cacheArea(req.body, req.user.id);
        success(res, result, result.tiles_saved > 0
            ? `تم حفظ ${result.tiles_saved} بلاطة للعمل دون إنترنت`
            : 'المنطقة محفوظة مسبقاً أو تعذّر جلب بلاطات جديدة');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** POST /api/map-tiles/cache-all — حفظ بلاطات حول كل إحداثيات النظام (إدارة/دعم) */
const cacheAll = async (req, res) => {
    try {
        const result = await MapTilesService.cacheAllCoordinates(req.user.id);
        success(res, result, `تم تحديث كاش الخريطة حول ${result.areas_processed} 위치`);
    } catch (err) {
        respondError(req, res, err);
    }
};

/** GET /api/map-tiles/status — عدد البلاطات المحفوظة */
const getStatus = async (req, res) => {
    try {
        success(res, await MapTilesService.getStatus());
    } catch (err) {
        respondError(req, res, err);
    }
};

module.exports = { serveTile, cacheArea, cacheAll, getStatus };
