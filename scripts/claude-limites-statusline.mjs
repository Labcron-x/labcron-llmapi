import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function ventana(dato) {
  const usado = dato?.used_percentage;
  if (!Number.isFinite(usado) || usado < 0 || usado > 100) return;
  const date = new Date(Number.isFinite(dato.resets_at) ? dato.resets_at * 1000 : NaN);
  return Number.isFinite(date.getTime()) ? { usado, renueva: date.toISOString() } : { usado };
}

try {
  process.stdin.setEncoding('utf8');
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  const limits = JSON.parse(input)?.rate_limits;
  const cincoHoras = ventana(limits?.five_hour);
  const semanal = ventana(limits?.seven_day);
  if (cincoHoras || semanal) {
    const dir = path.join(os.homedir(), '.claude');
    const file = path.join(dir, 'orq-limites.json');
    const tmp = path.join(dir, `.orq-limites-${randomUUID()}.tmp`);
    fs.mkdirSync(dir, { recursive: true });
    try {
      fs.writeFileSync(tmp, JSON.stringify({ actualizado: new Date().toISOString(), cincoHoras, semanal }), { mode: 0o600 });
      fs.renameSync(tmp, file);
    } finally {
      try { fs.unlinkSync(tmp); } catch { /* El rename ya retiró el temporal. */ }
    }
    console.log([
      cincoHoras && `5h ${cincoHoras.usado}%`,
      semanal && `sem ${semanal.usado}%`,
    ].filter(Boolean).join(' · '));
  }
} catch { /* La statusLine queda vacía si no se pudo obtener o guardar el dato. */ }
