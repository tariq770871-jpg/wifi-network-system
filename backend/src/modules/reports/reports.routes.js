const express = require('express');
const router = express.Router();
const { authenticate, authorize } = require('../../shared/middleware/auth');
const reports = require('./reports.controller');

router.get('/dashboard', authenticate, reports.getDashboardStats);
router.get('/technicians', authenticate, authorize('admin', 'support'), reports.getTechnicianPerformance);
router.get('/builder', authenticate, authorize('admin', 'support'), reports.buildReport);

module.exports = router;
