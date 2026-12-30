import type { OpportunityRadarRow, PotentialComponents } from '../types/gis';

export const sectors: Record<string, string> = {
  cafe: 'Cà phê',
  hue_specialty: 'Đặc sản Huế',
  restaurant: 'Nhà hàng',
  homestay: 'Homestay',
  hotel: 'Khách sạn',
  convenience: 'Cửa hàng tiện lợi',
};

export interface RadarInput extends Omit<OpportunityRadarRow, 'components' | 'attraction_count'> {
  components?: PotentialComponents;
  attraction_count?: number;
}

export const initialRadar: { site: boolean } = { site: false };
export const short = (s: string) => s.replace(/^(Phường|Xã) /, '');

// Nearest neighbour in log-scaled local market characteristics. Never match on
// the count being compared, and reject distant or poorly covered neighbours.
export function nearestTwin(row: RadarInput, rows: RadarInput[]) {
  const distance = (other: RadarInput) => {
    const dims = ['population', 'density', 'road_density', 'accommodation_count'] as const;
    return Math.sqrt(dims.reduce((sum, key) =>
      sum + (Math.log1p(row[key]) - Math.log1p(other[key])) ** 2, 0) / dims.length);
  };
  if (!row.poi_data_sufficient) return;
  const peer = rows
    .filter((r) => r.business === row.business && r.ward_code !== row.ward_code && r.poi_data_sufficient)
    .map((r) => ({ row: r, distance: distance(r) }))
    .sort((a, b) => a.distance - b.distance)[0];
  return peer && peer.distance <= 0.55 ? peer.row : undefined;
}

export function bestScoreByWard(rows: RadarInput[]): Map<string, Opportunity> {
  const best = new Map<string, Opportunity>();
  for (const r of rows) {
    if (!r.poi_data_sufficient || !Number.isFinite(r.market_potential_score)) continue;
    const prev = best.get(r.ward_code);
    if (!prev || r.market_potential_score > prev.score) {
      best.set(r.ward_code, {
        ...r,
        score: r.market_potential_score,
        label: sectors[r.business] ?? r.business,
      });
    }
  }
  return best;
}

export function runRadar(rows: RadarInput[], config: typeof initialRadar, selected: string) {
  const matches = rows
    .filter((r) => r.poi_data_sufficient && Number.isFinite(r.market_potential_score)
      && (!config.site || r.ward_code === selected))
    .map((r) => ({ ...r, score: r.market_potential_score, label: sectors[r.business] ?? r.business }))
    .sort((a, b) => b.score - a.score || a.ward_code.localeCompare(b.ward_code));
  const winners = new Map<string, typeof matches[number]>();
  for (const r of matches) if (!winners.has(r.ward_code)) winners.set(r.ward_code, r);
  // Greedily showcase different businesses and areas, then fill any remaining
  // slots with the highest-ranked unused areas if too few sectors fit.
  const shortlist: typeof matches = [];
  const used = new Set<string>();
  for (const r of matches) {
    if (shortlist.length === 3) break;
    if (used.has(r.ward_code) || shortlist.some((o) => o.business === r.business)) continue;
    shortlist.push(r);
    used.add(r.ward_code);
  }
  const places = [...shortlist, ...Array.from(winners.values()).filter((r) => !used.has(r.ward_code))];
  const cards = config.site ? matches : places.slice(0, 3);
  return { cards, places, matches };
}

export type Opportunity = ReturnType<typeof runRadar>['cards'][number];
