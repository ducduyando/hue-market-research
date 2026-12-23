import type {
  GeoJSONFeatureCollection,
  MarketPotentialRanking,
} from '../types/gis';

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
