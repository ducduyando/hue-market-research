import { describe, expect, it } from 'vitest';
import { attachPotentialScores } from './marketPotential';

describe('attachPotentialScores', () => {
  it('reuses ward geometry and joins only matching score properties', () => {
    const geometry = { type: 'Polygon', coordinates: [[[1, 2], [3, 4], [1, 2]]] };
    const wards = {
      type: 'FeatureCollection' as const,
      features: [
        { type: 'Feature' as const, properties: { ward_code: '101', name: 'Ward A' }, geometry },
        { type: 'Feature' as const, properties: { ward_code: '102', name: 'Ward B' }, geometry: null },
      ],
    };
    const rankings = [{
      ward_code: '101',
      ward_name: 'Ward A',
      market_potential_score: 80,
      potential_tier: 'Rất cao',
      data_status: 'đủ dữ liệu',
      poi_data_sufficient: true,
    }];

    const result = attachPotentialScores(wards, rankings);

    expect(result.features).toHaveLength(1);
    expect(result.features[0].geometry).toBe(geometry);
    expect(result.features[0].properties).toMatchObject({
      ward_code: '101',
      name: 'Ward A',
      market_potential_score: 80,
    });
  });
});
