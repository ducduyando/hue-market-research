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

  it('appends travel_mode and travel_minutes only when travel mode is not radius', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({}),
    });
    vi.stubGlobal('fetch', fetchMock);

    await api.getRadiusAnalysis(16.47, 107.59, 1000, 'cafe', undefined, undefined, 'radius', 10);
    const radiusUrl = new URL(fetchMock.mock.calls[0][0] as string);
    expect(radiusUrl.searchParams.has('travel_mode')).toBe(false);
    expect(radiusUrl.searchParams.has('travel_minutes')).toBe(false);

    await api.getRadiusAnalysis(16.47, 107.59, 1000, 'cafe', undefined, undefined, 'walk', 15);
    const walkUrl = new URL(fetchMock.mock.calls[1][0] as string);
    expect(walkUrl.searchParams.get('travel_mode')).toBe('walk');
    expect(walkUrl.searchParams.get('travel_minutes')).toBe('15');
  });

  it('sends POST JSON body and signal for compareOverlap', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ overlap_pct: 12 }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();

    const payload = {
      sites: [
        { label: 'A', lat: 16.47, lon: 107.59 },
        { label: 'B', lat: 16.48, lon: 107.6 },
      ],
      radius_m: 1000,
      travel_mode: 'motorbike' as const,
      travel_minutes: 5,
    };
    await api.compareOverlap(payload, controller.signal);

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/analysis/compare-overlap'),
      {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
    );
  });

  it('sends default page_size=15000 and forwards page param for getPois', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ type: 'FeatureCollection', features: [] }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await api.getPois();
    const defaultUrl = new URL(fetchMock.mock.calls[0][0] as string);
    expect(defaultUrl.pathname).toBe('/api/pois');
    expect(defaultUrl.searchParams.get('page_size')).toBe('15000');
    expect(defaultUrl.searchParams.has('page')).toBe(false);

    await api.getPois({ page: 2, ward_code: '19789' });
    const pagedUrl = new URL(fetchMock.mock.calls[1][0] as string);
    expect(pagedUrl.searchParams.get('page_size')).toBe('15000');
    expect(pagedUrl.searchParams.get('page')).toBe('2');
    expect(pagedUrl.searchParams.get('ward_code')).toBe('19789');
  });

  it('requests the selected competitor level and defaults to direct', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: vi.fn().mockResolvedValue({}) });
    vi.stubGlobal('fetch', fetchMock);

    await api.getCompetitors('cafe');
    await api.getCompetitors('hotel', '19789', 'indirect');

    expect(new URL(fetchMock.mock.calls[0][0] as string).searchParams.get('competition_level')).toBe('direct');
    const selectedUrl = new URL(fetchMock.mock.calls[1][0] as string);
    expect(selectedUrl.searchParams.get('competition_level')).toBe('indirect');
    expect(selectedUrl.searchParams.get('ward_code')).toBe('19789');
  });

  it('sends a competition level for radius competitor places only', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: vi.fn().mockResolvedValue({ type: 'FeatureCollection', features: [] }) });
    vi.stubGlobal('fetch', fetchMock);

    await api.getRadiusPlaces(16.47, 107.59, 1000, 'competitors', 'cafe', undefined, undefined, undefined, 'unknown');
    await api.getRadiusPlaces(16.47, 107.59, 1000, 'accommodation', undefined, undefined, undefined, undefined, 'unknown');

    expect(new URL(fetchMock.mock.calls[0][0] as string).searchParams.get('competition_level')).toBe('unknown');
    expect(new URL(fetchMock.mock.calls[1][0] as string).searchParams.has('competition_level')).toBe(false);
  });

  it('requests verified place photos with AbortSignal and URL-encodes special IDs', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ place_id: 'poi_ovt_123', has_verified_photo: false, photos: [] }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();

    await api.getPlacePhotos('poi_ovt_123', controller.signal);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      expect.stringMatching(/\/api\/places\/poi_ovt_123\/photos$/),
      { signal: controller.signal },
    );

    await api.getPlacePhotos('poi/special id#1');
    const encodedUrl = new URL(fetchMock.mock.calls[1][0] as string);
    expect(encodedUrl.pathname).toBe('/api/places/poi%2Fspecial%20id%231/photos');
  });
});
