/**
 * Structured Logger - سجلات JSON منظمة مع مستويات
 * ------------------------------------------------
 * - في الإنتاج: JSON واحد لكل سطر (جاهز لـ Loki/CloudWatch/Datadog)
 * - في التطوير: مخرجات مقروءة
 * - لا يسجل الأسرار أبداً (Authorization/password يُقنّعان)
 */

const fs = require('fs');
const path = require('path');

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const currentLevel = LEVELS[process.env.LOG_LEVEL] || (process.env.NODE_ENV === 'production' ? LEVELS.info : LEVELS.debug);

const SENSITIVE_KEYS = ['password', 'hashed_password', 'mikrotik_password', 'mikrotik_password_encrypted', 'token', 'authorization', 'secret'];

function redact(meta) {
    if (!meta || typeof meta !== 'object') return meta;
    const safe = { ...meta };
    for (const key of Object.keys(safe)) {
        if (SENSITIVE_KEYS.some((s) => key.toLowerCase().includes(s))) {
            safe[key] = '[REDACTED]';
        } else if (typeof safe[key] === 'object' && safe[key] !== null) {
            safe[key] = redact(safe[key]);
        }
    }
    return safe;
}

// ===== نقل ملفي اختياري مع تدوير (rotation) عند تجاوز الحجم =====
// يُفعَّل بـ LOG_FILE_PATH (إنتاج): كل سطر يُكتب للملف بدل الكونسول،
// وعند تخطي LOG_MAX_BYTES (افتراضي 10MB) تُدوَّر ‎.1/.2/.3 (LOG_ROTATE_BACKUPS).
const LOG_MAX_BYTES = (() => {
    const raw = parseInt(process.env.LOG_MAX_BYTES, 10);
    return Number.isFinite(raw) && raw > 0 ? raw : 10 * 1024 * 1024;
})();
const LOG_ROTATE_BACKUPS = (() => {
    const raw = parseInt(process.env.LOG_ROTATE_BACKUPS, 10);
    return Number.isFinite(raw) ? Math.max(0, raw) : 3;
})();

let logFilePath = null;
let logFileSize = 0;

function initLogFile() {
    const requested = process.env.LOG_FILE_PATH || '';
    if (!requested) return;
    try {
        const dir = path.dirname(requested);
        if (dir && dir !== '.') fs.mkdirSync(dir, { recursive: true });
        logFilePath = requested;
        logFileSize = fs.existsSync(logFilePath) ? fs.statSync(logFilePath).size : 0;
    } catch {
        logFilePath = null;
    }
}

function rotateLogFile() {
    try {
        if (LOG_ROTATE_BACKUPS > 0) {
            for (let i = LOG_ROTATE_BACKUPS - 1; i >= 1; i -= 1) {
                const src = `${logFilePath}.${i}`;
                if (fs.existsSync(src)) fs.renameSync(src, `${logFilePath}.${i + 1}`);
            }
            fs.renameSync(logFilePath, `${logFilePath}.1`);
        } else {
            fs.truncateSync(logFilePath, 0);
        }
    } catch {
        // فشل التدوير لا يوقف الكتابة
    }
    logFileSize = 0;
}

function writeToLogFile(line) {
    const buf = line + '\n';
    const bytes = Buffer.byteLength(buf);
    if (logFileSize > 0 && logFileSize + bytes > LOG_MAX_BYTES) rotateLogFile();
    fs.appendFileSync(logFilePath, buf);
    logFileSize += bytes;
}

initLogFile();

function emit(level, msg, meta) {
    if (LEVELS[level] < currentLevel) return;
    const entry = {
        ts: new Date().toISOString(),
        level,
        msg,
        ...(meta ? { meta: redact(meta) } : {}),
    };
    const line = process.env.NODE_ENV === 'production' || process.env.LOG_FORMAT === 'json'
        ? JSON.stringify(entry)
        : `[${entry.ts}] ${level.toUpperCase()}: ${msg}${meta ? ' ' + JSON.stringify(entry.meta) : ''}`;

    if (logFilePath) {
        try {
            writeToLogFile(line);
            return;
        } catch {
            logFilePath = null; // أي فشل ملف → عودة للكونسول أدناه
        }
    }
    if (level === 'error') console.error(line);
    else if (level === 'warn') console.warn(line);
    else console.log(line);
}

module.exports = {
    debug: (msg, meta) => emit('debug', msg, meta),
    info: (msg, meta) => emit('info', msg, meta),
    warn: (msg, meta) => emit('warn', msg, meta),
    error: (msg, meta) => emit('error', msg, meta),
};
