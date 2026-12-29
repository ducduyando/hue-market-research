import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from './api';

describe('API errors', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('formats FastAPI validation details as readable field errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 422,
      json: vi.fn().mockResolvedValue({
        detail: [{
          loc: ['query', 'lat'],
          msg: 'Input should be less than or equal to 17.2',
        }],
      }),
    }));

    await expect(api.getRadiusAnalysis(17.4, 107.5, 1000))
      .rejects.toThrow('lat: Input should be less than or equal to 17.2');
  });
});
