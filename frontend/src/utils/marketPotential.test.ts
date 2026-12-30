import { describe, expect, it } from 'vitest';
import type { GeoJSONGeometry } from '../types/gis';
import {
  attachPotentialScores,
  attachTourismScores,
  describePremises,
  getDefaultWeightsForBusinessType,
  presetWeightsToSliders,
  rankSuggestions,
  sanitizeFinanceOverrides,
} from './marketPotential';


describe('attachPotentialScores', () => {
  it('reuses ward geometry and joins only matching score properties', () => {
    const geometry: GeoJSONGeometry = { type: 'Polygon', coordinates: [[[1, 2], [3, 4], [1, 2]]] };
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

describe('business preset weights', () => {
  it('converts backend preset ratios to slider percentages and uses fetched preset overrides', () => {
    expect(
      presetWeightsToSliders({
        pop_density: 0.15,
        poi_density: 0.35,
        low_competition: 0.15,
        road_access: 0.2,
        business_activity: 0.15,
      }),
    ).toEqual({
      w_pop_density: 15,
      w_poi_density: 35,
      w_low_competition: 15,
      w_road_access: 20,
      w_business_activity: 15,
    });

    expect(
      getDefaultWeightsForBusinessType('hotel', [
        {
          key: 'hotel',
          label: 'Khách sạn',
          default_weights: {
            pop_density: 0.1,
            poi_density: 0.4,
            low_competition: 0.15,
            road_access: 0.2,
            business_activity: 0.15,
          },
        },
      ]),
    ).toEqual({
      w_pop_density: 10,
      w_poi_density: 40,
      w_low_competition: 15,
      w_road_access: 20,
      w_business_activity: 15,
    });

    expect(getDefaultWeightsForBusinessType('pharmacy')).toEqual({
      w_pop_density: 40,
      w_poi_density: 15,
      w_low_competition: 25,
      w_road_access: 15,
      w_business_activity: 5,
    });
  });

  it('attaches tourism map counts onto ward geometries without duplicating geometry', () => {
    const geometry: GeoJSONGeometry = { type: 'Polygon', coordinates: [[[107.5, 16.4], [107.6, 16.4], [107.6, 16.5], [107.5, 16.4]]] };
    const wards = {
      type: 'FeatureCollection' as const,
      features: [{ type: 'Feature' as const, properties: { ward_code: '19753', name: 'Phường Phú Xuân' }, geometry }],
    };
    const result = attachTourismScores(wards, [
      {
        ward_code: '19753',
        ward_name: 'Phường Phú Xuân',
        food_count: 154,
        accommodation_count: 6,
        attraction_count: 78,
        tourism_poi_count: 238,
        poi_index: 92.5,
      },
    ]);

    expect(result.features).toHaveLength(1);
    expect(result.features[0].geometry).toBe(geometry);
    expect(result.features[0].properties.poi_index).toBe(92.5);
  });
});

it('keeps a confirmed zero rent distinct from missing data', () => {
  expect(sanitizeFinanceOverrides()).toEqual({});
  expect(sanitizeFinanceOverrides({ monthly_rent_million: 0 })).toEqual({ monthly_rent_million: 0 });
  expect(sanitizeFinanceOverrides({ monthly_rent_million: -1 })).toEqual({});
});

describe('rankSuggestions', () => {
  const mk = (code: string, sufficient: boolean) => ({
    ward_code: code,
    ward_name: `Phường ${code}`,
    market_potential_score: 70,
    potential_tier: 'Cao',
    data_status: sufficient ? 'đủ dữ liệu' : 'thiếu dữ liệu',
    poi_data_sufficient: sufficient,
  });

  it('prefers up to 3 POI-sufficient rankings and falls back when none qualify', () => {
    expect(rankSuggestions()).toEqual({ topThreeRankings: [] });
    expect(
      rankSuggestions([mk('1', false), mk('2', true), mk('3', true), mk('4', true), mk('5', true)])
        .topThreeRankings.map((r) => r.ward_code),
    ).toEqual(['2', '3', '4']);
    expect(
      rankSuggestions([mk('a', false), mk('b', false)])
        .topThreeRankings.map((r) => r.ward_code),
    ).toEqual(['a', 'b']);
  });
});

describe('describePremises', () => {
  it('formats premises details and computes rent per square meter including zero rent', () => {
    expect(describePremises()).toBe('');
    expect(
      describePremises(
        { address: ' 12 Hùng Vương ', area: '100', frontage: '5', parking: 'Có', flood: 'Chưa ghi nhận' },
        20,
      ),
    ).toBe('12 Hùng Vương · 100 m² · 200.000 đ/m²/tháng · MT 5 m · Đỗ xe: Có · Ngập: Chưa ghi nhận');
    expect(describePremises({ area: '80' }, 0)).toBe('80 m² · 0 đ/m²/tháng');
    expect(describePremises({ address: 'Lê Lợi', area: '0', frontage: '-2' }, 15)).toBe('Lê Lợi');
  });
});
