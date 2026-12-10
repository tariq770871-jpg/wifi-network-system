const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

/**
 * المرحلة 7 (بند 51) — نقل ملفي للوجر مع تدوير حجمي.
 * يعمل في عملية ابن مستقلة لأن إعدادات الملف تُقرأ عند تحميل الوحدة.
 */
describe('Structured logger file transport + rotation', () => {
    test('rotates by size keeping only the configured backups, lines stay valid JSON', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wifilog-'));
        try {
            const logFile = path.join(dir, 'app.log');
            const loggerPath = path.join(__dirname, '..', 'src', 'shared', 'utils', 'logger.js');
            const code = [
                `const l = require(${JSON.stringify(loggerPath)});`,
                `for (let i = 0; i < 40; i++) l.info('rotation-probe-' + i, { pad: 'x'.repeat(80) });`,
            ].join('\n');

            execFileSync(process.execPath, ['-e', code], {
                env: {
                    ...process.env,
                    NODE_ENV: 'production',
                    LOG_LEVEL: 'debug',
                    LOG_FILE_PATH: logFile,
                    LOG_MAX_BYTES: '300',
                    LOG_ROTATE_BACKUPS: '2',
                },
                timeout: 30000,
            });

            expect(fs.existsSync(logFile)).toBe(true);
            expect(fs.existsSync(logFile + '.1')).toBe(true);
            expect(fs.existsSync(logFile + '.2')).toBe(true);
            expect(fs.existsSync(logFile + '.3')).toBe(false);

            const keptFiles = [logFile, logFile + '.1', logFile + '.2'];
            let totalLines = 0;
            for (const f of keptFiles) {
                const lines = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean);
                totalLines += lines.length;
                for (const line of lines) {
                    const parsed = JSON.parse(line); // كل خطيب JSON سليم
                    expect(parsed.msg).toMatch(/^rotation-probe-\d+$/);
                }
            }
            // التدوير أبقى الأحدث فقط (أقل من المجموع الكلي 40)
            expect(totalLines).toBeGreaterThan(0);
            expect(totalLines).toBeLessThan(40);

            const current = fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean);
            const last = JSON.parse(current[current.length - 1]);
            expect(last.msg).toBe('rotation-probe-39');
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});
