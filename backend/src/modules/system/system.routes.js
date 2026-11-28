const express = require('express');
const { authenticate, authorize } = require('../../shared/middleware/auth');
const { getHealth } = require('./system.controller');

const router = express.Router();

// الإدارة فقط — لا يُعرض سجل الأخطاء لأي دور آخر
router.get('/health', authenticate, authorize('admin', 'support'), getHealth);

module.exports = router;
