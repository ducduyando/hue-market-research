import type {
  BusinessPreset,
  FinanceOverrides,
  GeoJSONFeatureCollection,
  MarketPotentialRanking,
  PotentialWeights,
  TourismWardItem,
  UnitEconomicsResult,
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
  season: 'all' | 'peak' | 'rainy' = 'all',
): GeoJSONFeatureCollection<P & TourismWardItem & { tourism_season: 'all' | 'peak' | 'rainy' }> {
  const byCode = new Map(tourismWards.map((item) => [String(item.ward_code), item]));
  return {
    ...wards,
    features: wards.features.flatMap((feature) => {
      const item = byCode.get(String(feature.properties.ward_code));
      return item
        ? [{
            ...feature,
            properties: { ...feature.properties, ...item, tourism_season: season },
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

function round1(value: number): number {
  const absRounded = Math.round((Math.abs(value) + 1e-12) * 10) / 10;
  const signed = value < 0 ? -absRounded : absRounded;
  return Object.is(signed, -0) ? 0 : signed;
}

function isValidRange(
  value: number | undefined | null,
  minExclusive: number,
  maxInclusive: number,
): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > minExclusive && value <= maxInclusive;
}

function isValidIntRange(
  value: number | undefined | null,
  minInclusive: number,
  maxInclusive: number,
): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= minInclusive && value <= maxInclusive;
}

const FINANCE_WARNING_MESSAGES: Record<string, string> = {
  UNREACHABLE_BREAK_EVEN: 'Công suất hòa vốn vượt quá 100% số phòng — chưa thể hòa vốn với mức giá phòng và tiền thuê này.',
  PEAK_NEGATIVE_CASHFLOW: 'Ngay cả mùa cao điểm (T1–T8) vẫn chưa có lãi — nên xem lại tiền thuê, giá bán hoặc lượng khách.',
  NEGATIVE_ANNUAL_CASHFLOW: 'Dòng tiền cả năm dự kiến âm — khó thu hồi vốn với giả định hiện tại, nên cân nhắc giảm tiền thuê hoặc tăng giá bán.',
  RAINY_SEASON_LOSS: 'Mùa mưa (T9–T12) dự kiến lỗ — cần giữ đủ quỹ dự phòng để vượt qua 4 tháng thấp điểm.',
};

export function translateFinanceWarning(code: string): string {
  return FINANCE_WARNING_MESSAGES[code] ?? code;
}

export function sanitizeFinanceOverrides(overrides: FinanceOverrides = {}): FinanceOverrides {
  const clean: FinanceOverrides = {};
  if (isValidRange(overrides.monthly_rent_million, 0, 500)) {
    clean.monthly_rent_million = overrides.monthly_rent_million;
  }
  if (isValidRange(overrides.initial_capex_million, 0, 50_000)) {
    clean.initial_capex_million = overrides.initial_capex_million;
  }
  if (isValidRange(overrides.avg_ticket_vnd, 0, 50_000_000)) {
    clean.avg_ticket_vnd = overrides.avg_ticket_vnd;
  }
  if (isValidRange(overrides.peak_orders_per_day, 0, 10_000)) {
    clean.peak_orders_per_day = overrides.peak_orders_per_day;
  }
  if (isValidRange(overrides.adr_vnd, 0, 50_000_000)) {
    clean.adr_vnd = overrides.adr_vnd;
  }
  if (isValidIntRange(overrides.room_count, 1, 500)) {
    clean.room_count = overrides.room_count;
  }
  if (isValidRange(overrides.peak_occupancy_pct, 0, 100)) {
    clean.peak_occupancy_pct = overrides.peak_occupancy_pct;
  }
  return clean;
}

export function recalculateUnitEconomics(
  base: UnitEconomicsResult,
  overrides: FinanceOverrides = {},
): UnitEconomicsResult {
  if (base.status !== 'calculated' || !base.assumptions || !base.mode) {
    return base;
  }

  const clean = sanitizeFinanceOverrides(overrides);
  if (Object.keys(clean).length === 0) {
    return base;
  }

  const a = base.assumptions;
  const rent = clean.monthly_rent_million ?? a.monthly_rent_million;
  const capex = clean.initial_capex_million ?? a.initial_capex_million;
  const fixedStaff = Math.max(0, a.fixed_staff_overhead_million);
  const marginPct = Math.max(1, Math.min(100, a.contribution_margin_pct));
  const depositMonths = Math.max(0, a.deposit_months);

  const f = rent + fixedStaff;
  const m = marginPct / 100;
  const d = 30;
  const beRevenueRaw = f / m;

  let avgTicketVnd: number | null = a.avg_ticket_vnd;
  let peakOrdersPerDay: number | null = a.peak_orders_per_day;
  let adrVnd: number | null = a.adr_vnd;
  let roomCount: number | null = a.room_count;
  let peakOccupancyPct: number | null = a.peak_occupancy_pct;

  let beOrdersPerDay: number | null = null;
  let beOccupancyPctRaw: number | null = null;
  let peakRevenueRaw = 0;

  if (base.mode === 'orders') {
    avgTicketVnd = clean.avg_ticket_vnd ?? (a.avg_ticket_vnd ?? 0);
    peakOrdersPerDay = clean.peak_orders_per_day ?? (a.peak_orders_per_day ?? 0);
    const p = Math.max(avgTicketVnd / 1_000_000, 1e-9);
    beOrdersPerDay = Math.ceil(f / (p * m * d));
    peakRevenueRaw = peakOrdersPerDay * d * p;
  } else {
    adrVnd = clean.adr_vnd ?? (a.adr_vnd ?? 0);
    roomCount = clean.room_count ?? Math.max(1, Math.round(a.room_count ?? 1));
    peakOccupancyPct = clean.peak_occupancy_pct ?? (a.peak_occupancy_pct ?? 0);
    const adrMillion = Math.max(adrVnd / 1_000_000, 1e-9);
    const n = Math.max(roomCount, 1);
    beOccupancyPctRaw = (100 * f) / (n * d * adrMillion * m);
    peakRevenueRaw = n * d * adrMillion * (peakOccupancyPct / 100);
  }

  const cfPeakRaw = peakRevenueRaw * m - f;
  const sPct = Math.max(0, Math.min(100, a.baseline_tourist_share_pct ?? 0));
  const sEff = sPct / 100;
  const retentionRaw = sEff * 0.40 + (1 - sEff) * 0.90;

  const rainyRevenueRaw = peakRevenueRaw * retentionRaw;
  const cfRainyRaw = rainyRevenueRaw * m - f;
  const fourMonthDeficitRaw = cfRainyRaw < 0 ? Math.abs(cfRainyRaw) * 4 : 0;

  const depositRaw = rent * depositMonths;
  const reserveRaw = Math.max(3 * f, fourMonthDeficitRaw);
  const requiredCapitalRaw = capex + depositRaw + reserveRaw;
  const annualRaw = 8 * cfPeakRaw + 4 * cfRainyRaw;

  let paybackMonths: number | null = null;
  if (annualRaw > 0) {
    if (capex <= 0) {
      paybackMonths = 0;
    } else {
      let balance = -capex;
      for (let i = 0; i < 120; i += 1) {
        const month = (i % 12) + 1;
        balance += month <= 8 ? cfPeakRaw : cfRainyRaw;
        if (balance >= 0) {
          paybackMonths = i + 1;
          break;
        }
      }
    }
  }

  const warnings: string[] = [];
  if (beOccupancyPctRaw !== null && beOccupancyPctRaw > 100) {
    warnings.push('UNREACHABLE_BREAK_EVEN');
  }
  if (cfPeakRaw <= 0) {
    warnings.push('PEAK_NEGATIVE_CASHFLOW');
  }
  if (annualRaw <= 0) {
    warnings.push('NEGATIVE_ANNUAL_CASHFLOW');
  }
  if (cfRainyRaw < 0) {
    warnings.push('RAINY_SEASON_LOSS');
  }

  return {
    ...base,
    assumptions: {
      ...a,
      monthly_rent_million: round1(rent),
      initial_capex_million: round1(capex),
      avg_ticket_vnd: avgTicketVnd,
      peak_orders_per_day: peakOrdersPerDay,
      adr_vnd: adrVnd,
      room_count: roomCount,
      peak_occupancy_pct: peakOccupancyPct,
      rent_source: clean.monthly_rent_million !== undefined ? 'user_input' : a.rent_source,
    },
    break_even: {
      revenue_million: round1(beRevenueRaw),
      orders_per_day: beOrdersPerDay,
      occupancy_pct: beOccupancyPctRaw !== null ? round1(beOccupancyPctRaw) : null,
    },
    peak: {
      revenue_million: round1(peakRevenueRaw),
      cashflow_million: round1(cfPeakRaw),
    },
    rainy: {
      retention_pct: round1(retentionRaw * 100),
      revenue_million: round1(rainyRevenueRaw),
      cashflow_million: round1(cfRainyRaw),
      four_month_deficit_million: round1(fourMonthDeficitRaw),
    },
    capital: {
      deposit_million: round1(depositRaw),
      reserve_million: round1(reserveRaw),
      required_million: round1(requiredCapitalRaw),
    },
    annual_cashflow_million: round1(annualRaw),
    payback_months: paybackMonths,
    warnings,
  };
}
