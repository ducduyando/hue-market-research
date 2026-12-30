import { describe, expect, it } from 'vitest';
import { bestScoreByWard, initialRadar, nearestTwin, runRadar, type RadarInput } from './radar';

function row(code: string, business = 'cafe'): RadarInput {
  return {
    ward_code: code, ward_name: code, business, market_potential_score: 65, potential_tier: '',
    poi_data_sufficient: true, data_status: '', population: 40000, density: 1000, road_density: 2,
    accommodation_count: 10, poi_count: 50, sector_competitors: 5,
  };
}

describe('Radar screening', () => {
  const rows = [row('a'), row('a', 'restaurant'), row('b'), row('c'), row('d')];
  it('uses GIS only and keeps one pin per area', () => {
    const result = runRadar(rows, initialRadar, '');
    expect(result.cards.map(r => r.ward_code)).toEqual(['a', 'b', 'c']);
    expect(result.cards[0].score).toBe(65);
    expect(runRadar([{ ...rows[0], poi_data_sufficient: false }], initialRadar, '').cards).toHaveLength(0);
    expect(runRadar(rows, {site:true}, 'a').cards).toHaveLength(2);
  });
  it('matches only a different area with the same sector and comparable characteristics', () => {
    expect(nearestTwin(rows[0], rows)?.ward_code).toBe('b');
    expect(nearestTwin(rows[0], [rows[0], row('b','hotel'), { ...row('c'), density: 1 }])).toBeUndefined();
  });
  it('scores all sufficient wards in bestScoreByWard even when config.site is true with no selected ward', () => {
    const mixed: RadarInput[] = [
      { ...row('w1', 'cafe'), market_potential_score: 70 },
      { ...row('w1', 'hotel'), market_potential_score: 82 },
      { ...row('w2', 'restaurant'), market_potential_score: 64 },
      { ...row('w3', 'cafe'), poi_data_sufficient: false, market_potential_score: 99 },
      { ...row('w4', 'cafe'), market_potential_score: Number.NaN },
    ];
    expect(runRadar(mixed, { site: true }, '').places).toHaveLength(0);
    const map = bestScoreByWard(mixed);
    expect(Array.from(map.keys()).sort()).toEqual(['w1', 'w2']);
    expect(map.get('w1')?.score).toBe(82);
    expect(map.get('w1')?.label).toBe('Khách sạn');
    expect(map.get('w2')?.score).toBe(64);
    expect(map.has('w3')).toBe(false);
    expect(map.has('w4')).toBe(false);
  });
});
