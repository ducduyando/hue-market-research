import type {
  BusinessPreset,
  FinanceOverrides,
  GeoJSONFeatureCollection,
  MarketPotentialRanking,
  PotentialWeights,
  Premises,
  TourismWardItem,
} from '../types/gis';

export const DEFAULT_POTENTIAL_WEIGHTS_BY_TYPE: Record<string, PotentialWeights> = {
  cafe: { w_pop_density: 30, w_poi_density: 25, w_low_competition: 20, w_road_access: 15, w_business_activity: 10 },
  hue_specialty: { w_pop_density: 25, w_poi_density: 30, w_low_competition: 25, w_road_access: 15, w_business_activity: 5 },
  restaurant: { w_pop_density: 35, w_poi_density: 20, w_low_competition: 20, w_road_access: 15, w_business_activity: 10 },
  homestay: { w_pop_density: 10, w_poi_density: 40, w_low_competition: 25, w_road_access: 15, w_business_activity: 10 },
  convenience: { w_pop_density: 35, w_poi_density: 20, w_low_competition: 20, w_road_access: 15, w_business_activity: 10 },
  pharmacy: { w_pop_density: 40, w_poi_density: 15, w_low_competition: 25, w_road_access: 15, w_business_activity: 5 },
  hotel: { w_pop_density: 15, w_poi_density: 35, w_low_competition: 15, w_road_access: 20, w_business_activity: 15 },
  bank: { w_pop_density: 25, w_poi_density: 20, w_low_competition: 15, w_road_access: 15, w_business_activity: 25 },
  education: { w_pop_density: 40, w_poi_density: 15, w_low_competition: 20, w_road_access: 20, w_business_activity: 5 },
};

export function presetWeightsToSliders(
  defaultWeights: BusinessPreset['default_weights'],
): PotentialWeights {
  return {
    w_pop_density: Math.round(defaultWeights.pop_density * 100),
    w_poi_density: Math.round(defaultWeights.poi_density * 100),
    w_low_competition: Math.round(defaultWeights.low_competition * 100),
    w_road_access: Math.round(defaultWeights.road_access * 100),
    w_business_activity: Math.round(defaultWeights.business_activity * 100),
  };
}

export function getDefaultWeightsForBusinessType(
  businessType: string,
  presets?: BusinessPreset[],
): PotentialWeights {
  const key = businessType.trim().toLowerCase();
  const matchedPreset = presets?.find((preset) => preset.key.toLowerCase() === key);
  if (matchedPreset?.default_weights) {
    return presetWeightsToSliders(matchedPreset.default_weights);
  }
  return { ...(DEFAULT_POTENTIAL_WEIGHTS_BY_TYPE[key] || DEFAULT_POTENTIAL_WEIGHTS_BY_TYPE.cafe) };
}

export function attachTourismScores<P extends { ward_code: string }>(
  wards: GeoJSONFeatureCollection<P>,
  tourismWards: TourismWardItem[],
): GeoJSONFeatureCollection<P & TourismWardItem> {
  const byCode = new Map(tourismWards.map((item) => [String(item.ward_code), item]));
  return {
    ...wards,
    features: wards.features.flatMap((feature) => {
      const item = byCode.get(String(feature.properties.ward_code));
      return item
        ? [{
            ...feature,
            properties: { ...feature.properties, ...item },
          }]
        : [];
    }),
  };
}

export function attachPotentialScores<P extends { ward_code: string }>(
  wards: GeoJSONFeatureCollection<P>,
  rankings: MarketPotentialRanking[],
): GeoJSONFeatureCollection<P & MarketPotentialRanking> {
  const rankingByCode = new Map(
    rankings.map((ranking) => [String(ranking.ward_code), ranking]),
  );

  return {
    ...wards,
    features: wards.features.flatMap((feature) => {
      const ranking = rankingByCode.get(String(feature.properties.ward_code));
      return ranking
        ? [{
            ...feature,
            properties: { ...feature.properties, ...ranking },
          }]
        : [];
    }),
  };
}

export function sanitizeFinanceOverrides(overrides: FinanceOverrides = {}): FinanceOverrides {
  const rent = overrides.monthly_rent_million;
  return rent != null && Number.isFinite(rent) && rent >= 0 ? { monthly_rent_million: rent } : {};
}

export function rankSuggestions(rankings?: MarketPotentialRanking[]) {
  const rows = Array.isArray(rankings) ? rankings : [];
  const sufficient = rows.filter((row) => row.poi_data_sufficient);
  const topThreeRankings = (sufficient.length > 0 ? sufficient : rows).slice(0, 3);
  return { topThreeRankings };
}

export function describePremises(premises?: Premises, rentMillion?: number): string {
  if (!premises) return '';
  const parts: string[] = [];
  if (premises.address?.trim()) parts.push(premises.address.trim());
  const areaNum = Number(premises.area);
  if (premises.area?.trim() && Number.isFinite(areaNum) && areaNum > 0) {
    parts.push(`${areaNum.toLocaleString('vi-VN')} m²`);
    if (rentMillion != null && Number.isFinite(rentMillion) && rentMillion >= 0) {
      const perSqm = Math.round((rentMillion * 1_000_000) / areaNum);
      parts.push(`${perSqm.toLocaleString('vi-VN')} đ/m²/tháng`);
    }
  }
  const frontNum = Number(premises.frontage);
  if (premises.frontage?.trim() && Number.isFinite(frontNum) && frontNum > 0) {
    parts.push(`MT ${frontNum.toLocaleString('vi-VN')} m`);
  }
  if (premises.parking) parts.push(`Đỗ xe: ${premises.parking}`);
  if (premises.flood) parts.push(`Ngập: ${premises.flood}`);
  return parts.join(' · ');
}
