const { execFile } = require('child_process');
const net = require('net');

function isValidTarget(value) {
  const v = String(value || '').trim();
  if (!v) return false;
  if (net.isIP(v)) return true;
  // hostname / DDNS (safe chars only)
  return /^[a-zA-Z0-9.-]+$/.test(v) && v.length <= 253 && !v.startsWith('-') && !v.endsWith('.') && !v.includes('..');
}

function parsePingOutput(stdout = '', stderr = '') {
  const text = `${String(stdout || '')}\n${String(stderr || '')}`;
  const lossMatch = text.match(/(?:Lost\s*=\s*\d+\s*\((\d+)%\s*loss\)|\((\d+)%\s*(?:loss|lost)\)|فقدت\s*=\s*\d+\s*\((\d+)%\s*.*?\))/i);
  const loss = lossMatch ? Number(lossMatch[1] ?? lossMatch[2] ?? lossMatch[3]) : null;

  const avgMatch = text.match(/(?:Average|متوسط)\s*=\s*(\d+)\s*ms/i) || text.match(/(?:time[=<])\s*(\d+)\s*ms/i);
  const minMatch = text.match(/(?:Minimum|الحد الأدنى)\s*=\s*(\d+)\s*ms/i);
  const maxMatch = text.match(/(?:Maximum|الحد الأقصى)\s*=\s*(\d+)\s*ms/i);

  return {
    packet_loss_pct: Number.isFinite(loss) ? loss : null,
    avg_ms: avgMatch ? Number(avgMatch[1]) : null,
    min_ms: minMatch ? Number(minMatch[1]) : null,
    max_ms: maxMatch ? Number(maxMatch[1]) : null,
  };
}

function pingHost(target, { count = 4, timeoutMs = 1000 } = {}) {
  return new Promise((resolve) => {
    const host = String(target || '').trim();
    if (!isValidTarget(host)) {
      return resolve({ ok: false, reachable: false, target: host, error: 'INVALID_TARGET' });
    }

    const safeCount = Math.min(10, Math.max(1, Number(count) || 4));
    const safeTimeout = Math.min(5000, Math.max(300, Number(timeoutMs) || 1000));
    const args = process.platform === 'win32'
      ? ['-n', String(safeCount), '-w', String(safeTimeout), host]
      : ['-c', String(safeCount), '-W', String(Math.max(1, Math.ceil(safeTimeout / 1000))), host];

    execFile('ping', args, { timeout: Math.max(5000, (safeCount * safeTimeout) + 3000), windowsHide: true }, (err, stdout, stderr) => {
      const parsed = parsePingOutput(stdout, stderr);
      const noSignal = !String(stdout || '').trim() && !!err;
      const reachableByLoss = parsed.packet_loss_pct != null ? parsed.packet_loss_pct < 100 : !err;
      const reachable = noSignal ? false : reachableByLoss;

      resolve({
        ok: reachable,
        reachable,
        target: host,
        ...parsed,
        output: String(stdout || stderr || '').trim().slice(0, 1200),
      });
    });
  });
}

module.exports = { pingHost, isValidTarget };
