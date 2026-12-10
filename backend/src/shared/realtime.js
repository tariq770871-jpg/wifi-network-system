/**
 * Realtime helper — يوفّر Socket.IO للخدمات التي تعمل خارج سياق الطلب
 * (مثل الجلب التلقائي من MikroTik) دون الاعتماد على req.io.
 * كذلك يُرسل نفس الحدث كإشعار Push حقيقي للأجهزة المشتركة (حتى والتاب مغلق).
 */
const { emitPushForEvent } = require('../modules/push/push.service');
const logger = require('./utils/logger');
let io = null;

function setIo(instance) {
  io = instance;
}

function getIo() {
  return io;
}

/** إرسال حدث لغرف الأدوار المسموحة فقط */
function emitToRoles(event, payload, roles = ['admin', 'support', 'technician']) {
  if (!io || !Array.isArray(roles) || roles.length === 0) return false;
  let channel = io;
  roles.forEach((role) => { channel = channel.to(role); });
  channel.emit(event, payload);
  //FEATURE: إشعار Push حقيقي بنفس الحدث — لا ينتظر نتيجة الإرسال ولا يُفشل Socket
  try {
    emitPushForEvent(event, payload, roles);
  } catch (err) {
    logger.error('push emit skipped:', err.message);
  }
  return true;
}

module.exports = { setIo, getIo, emitToRoles };
