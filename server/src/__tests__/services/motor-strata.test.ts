import { describe, expect, it } from 'vitest';
import { evaluarPaquetes } from '../../services/motor-strata.js';

describe('motor Strata', () => {
  it('recomienda y calcula el encaje para RAM y VRAM disponibles', () => {
    const seisGb = evaluarPaquetes(32, 6);
    expect(seisGb.recomendado).toBe('compact');
    expect(seisGb.paquetes.map(p => p.encaja)).toEqual(['justo', 'no', 'no']);
    const veinticuatroGb = evaluarPaquetes(32, 24);
    expect(veinticuatroGb.recomendado).toBe('balanced');
    expect(veinticuatroGb.paquetes[1].encaja).toBe('si');
    const sinGpu = evaluarPaquetes(32, null);
    expect(sinGpu.recomendado).toBe('compact');
    expect(sinGpu.paquetes[0].encaja).toBe('justo');
  });
});
