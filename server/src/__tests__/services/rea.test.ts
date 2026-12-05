import { expect, it, vi } from 'vitest';
import { setSetting } from '../../db/index.js';
import { REA_MCP_SETTING } from '../../services/rea-core.js';
import { stopReaMcp } from '../../services/rea-mcp.js';
import { setReaMcpEnabled } from '../../services/rea.js';

vi.mock('../../db/index.js', () => ({ setSetting: vi.fn() }));
vi.mock('../../routes/mcp.js', () => ({ isMcpServerEnabled: vi.fn() }));
vi.mock('../../services/rea-mcp.js', () => ({ stopReaMcp: vi.fn() }));

it('stops REA only after saving the disabled setting', () => {
  expect(setReaMcpEnabled(true)).toEqual({ enabled: true });
  expect(setSetting).toHaveBeenCalledWith(REA_MCP_SETTING, '1');
  expect(stopReaMcp).not.toHaveBeenCalled();

  expect(setReaMcpEnabled(false)).toEqual({ enabled: false });
  expect(setSetting).toHaveBeenLastCalledWith(REA_MCP_SETTING, '0');
  expect(stopReaMcp).toHaveBeenCalledOnce();
  expect(vi.mocked(setSetting).mock.invocationCallOrder[1])
    .toBeLessThan(vi.mocked(stopReaMcp).mock.invocationCallOrder[0]);
});
