import { describe, expect, it } from 'vitest';
import {
  attachPotentialScores,
  attachTourismScores,
  getDefaultWeightsForBusinessType,
  presetWeightsToSliders,
  recalculateUnitEconomics,
  translateFinanceWarning,
} from './marketPotential';
import type { UnitEconomicsResult } from '../types/gis';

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

  it('attaches tourism spending fields onto ward geometries without duplicating geometry', () => {
    const geometry = { type: 'Polygon', coordinates: [[[107.5, 16.4], [107.6, 16.4], [107.6, 16.5], [107.5, 16.4]]] };
    const wards = {
      type: 'FeatureCollection' as const,
      features: [{ type: 'Feature' as const, properties: { ward_code: '19753', name: 'Phường Phú Xuân' }, geometry }],
    };
    const result = attachTourismScores(wards, [
      {
        ward_code: '19753',
        ward_name: 'Phường Phú Xuân',
        unit_type: 'Phường',
        cluster_id: 'heritage_core',
        cluster_name: 'Lõi Di sản Kinh thành',
        population: 130247,
        density: 12547.88,
        area_km2: 10.38,
        food_count: 154,
        accommodation_count: 6,
        attraction_count: 78,
        tourism_poi_count: 238,
        estimated_visitors_year: 1500000,
        estimated_visitors_month: 125000,
        estimated_tourist_spending_bn: 3100,
        estimated_local_spending_bn: 4376,
        total_spending_bn: 7476,
        tourist_spending_share_pct: 41.5,
        rainy_season_stability: 'Khá ổn định',
        service_gap_label: 'Thiếu chỗ ở gần di sản',
        service_gap_advice: 'Cơ hội mở homestay',
        tourism_spending_score: 92.5,
        tourism_rank: 2,
        centroid_lon: 107.58,
        centroid_lat: 16.47,
      },
    ]);

    expect(result.features).toHaveLength(1);
    expect(result.features[0].geometry).toBe(geometry);
    expect(result.features[0].properties.tourism_spending_score).toBe(92.5);
  });
});

describe('recalculateUnitEconomics', () => {
  const baseOrders: UnitEconomicsResult = {
    status: 'calculated',
    mode: 'orders',
    assumptions: {
      rent_tier: 'central',
      rent_tier_label: 'Trung tâm',
      rent_range_million: [20, 40],
      monthly_rent_million: 25,
      initial_capex_million: 180,
      fixed_staff_overhead_million: 30,
      contribution_margin_pct: 60,
      deposit_months: 2,
      avg_ticket_vnd: 45_000,
      peak_orders_per_day: 95,
      adr_vnd: null,
      room_count: null,
      peak_occupancy_pct: null,
      baseline_tourist_share_pct: 50,
      rent_source: 'benchmark',
    },
    break_even: {
      revenue_million: 91.7,
      orders_per_day: 67.9,
      occupancy_pct: null,
    },
    peak: {
      revenue_million: 128.3,
      cashflow_million: 22.0,
    },
    rainy: {
      retention_pct: 50,
      revenue_million: 64.1,
      cashflow_million: -16.5,
      four_month_deficit_million: 66.1,
    },
    capital: {
      deposit_million: 50,
      reserve_million: 165,
      required_million: 395,
    },
    annual_cashflow_million: 109.9,
    payback_months: 39,
    warnings: [],
  };

  it('recalculates orders mode with CAPEX payback, unrounded intermediates, and integer break-even orders', () => {
    const res = recalculateUnitEconomics(baseOrders, {
      monthly_rent_million: 20,
      initial_capex_million: 150,
      peak_orders_per_day: 120,
    });

    // F = 20 + 30 = 50, M = 0.6, BE rev = 83.3, BE orders = ceil(50 / 0.81) = 62
    // Peak rev = 120 * 0.045 * 30 = 162, Peak CF = 162 * 0.6 - 50 = 47.2
    // sPct = 50 => retention = 0.5*0.40 + 0.5*0.90 = 0.65 (65%)
    // Rainy rev = 105.3, Rainy CF = 105.3 * 0.6 - 50 = 13.18 -> 13.2
    // Reserve = max(150, 0) = 150, Deposit = 40, Required = 150 + 40 + 150 = 340
    // Annual = 8 * 47.2 + 4 * 13.18 = 430.32 -> 430.3
    // CAPEX payback from -150: month 4 (-150 + 4 * 47.2 = +38.8)
    expect(res.break_even?.revenue_million).toBe(83.3);
    expect(res.break_even?.orders_per_day).toBe(62);
    expect(res.peak?.cashflow_million).toBe(47.2);
    expect(res.rainy?.retention_pct).toBe(65);
    expect(res.rainy?.cashflow_million).toBe(13.2);
    expect(res.rainy?.four_month_deficit_million).toBe(0);
    expect(res.capital).toEqual({
      deposit_million: 40,
      reserve_million: 150,
      required_million: 340,
    });
    expect(res.annual_cashflow_million).toBe(430.3);
    expect(res.payback_months).toBe(4);
    expect(res.warnings).toEqual([]);
  });

  it('matches backend golden café fixture bit-for-bit using unrounded intermediates', () => {
    const goldenBase: UnitEconomicsResult = {
      status: 'calculated',
      mode: 'orders',
      assumptions: {
        rent_tier: 'urban',
        rent_tier_label: 'Lõi Di sản & Nội đô',
        rent_range_million: [15, 40],
        monthly_rent_million: 22,
        initial_capex_million: 180,
        fixed_staff_overhead_million: 28,
        contribution_margin_pct: 60,
        deposit_months: 3,
        avg_ticket_vnd: 45_000,
        peak_orders_per_day: 75,
        adr_vnd: null,
        room_count: null,
        peak_occupancy_pct: null,
        baseline_tourist_share_pct: 72.4,
        rent_source: 'tier_assumption',
      },
      warnings: [],
    };

    const res = recalculateUnitEconomics(goldenBase, {
      monthly_rent_million: 23.4,
      initial_capex_million: 180,
      avg_ticket_vnd: 45_000,
      peak_orders_per_day: 75,
    });

    // F = 51.4, M = 0.6, P = 0.045, D = 30
    // BE rev = 85.6667 -> 85.7, BE orders = ceil(63.4568) = 64
    // Peak rev = 101.25 -> 101.3, CF peak raw = 9.35 -> 9.4
    // Retention = 0.724*0.40 + 0.276*0.90 = 0.538 -> 53.8%
    // Rainy rev = 54.4725 -> 54.5, CF rainy raw = -18.7165 -> -18.7
    // 4m deficit raw = 74.866 -> 74.9, reserve = max(154.2, 74.866) = 154.2
    // Deposit = 70.2, required = 180 + 70.2 + 154.2 = 404.4
    // Annual raw = 8*9.35 + 4*(-18.7165) = -0.066 -> -0.1 (<= 0 => no payback)
    expect(res.assumptions?.rent_source).toBe('user_input');
    expect(res.break_even).toEqual({
      revenue_million: 85.7,
      orders_per_day: 64,
      occupancy_pct: null,
    });
    expect(res.peak).toEqual({
      revenue_million: 101.3,
      cashflow_million: 9.4,
    });
    expect(res.rainy).toEqual({
      retention_pct: 53.8,
      revenue_million: 54.5,
      cashflow_million: -18.7,
      four_month_deficit_million: 74.9,
    });
    expect(res.capital).toEqual({
      deposit_million: 70.2,
      reserve_million: 154.2,
      required_million: 404.4,
    });
    expect(res.annual_cashflow_million).toBe(-0.1);
    expect(res.payback_months).toBeNull();
    expect(res.warnings).toEqual(['NEGATIVE_ANNUAL_CASHFLOW', 'RAINY_SEASON_LOSS']);
  });

  it('emits canonical warning codes in exact severity order for rooms mode', () => {
    const baseRooms: UnitEconomicsResult = {
      status: 'calculated',
      mode: 'rooms',
      assumptions: {
        rent_tier: 'central',
        rent_tier_label: 'Trung tâm',
        rent_range_million: [30, 50],
        monthly_rent_million: 40,
        initial_capex_million: 400,
        fixed_staff_overhead_million: 20,
        contribution_margin_pct: 70,
        deposit_months: 3,
        avg_ticket_vnd: null,
        peak_orders_per_day: null,
        adr_vnd: 600_000,
        room_count: 6,
        peak_occupancy_pct: 75,
        baseline_tourist_share_pct: 80,
        rent_source: 'tier_assumption',
      },
      rainy: {
        retention_pct: 45,
        revenue_million: 0,
        cashflow_million: 0,
        four_month_deficit_million: 0,
      },
    };

    const res = recalculateUnitEconomics(baseRooms, {
      monthly_rent_million: 60,
      adr_vnd: 400_000,
    });

    // F = 80, M = 0.7 -> BE rev = 114.286; maxMonthlyRev = 6 * 0.4 * 30 = 72 -> occ = 158.7%
    expect(res.break_even?.occupancy_pct).toBeGreaterThan(100);
    expect(res.annual_cashflow_million).toBeLessThan(0);
    expect(res.payback_months).toBeNull();
    expect(res.warnings).toEqual([
      'UNREACHABLE_BREAK_EVEN',
      'PEAK_NEGATIVE_CASHFLOW',
      'NEGATIVE_ANNUAL_CASHFLOW',
      'RAINY_SEASON_LOSS',
    ]);
  });

  it('ignores non-positive, NaN, and out-of-range overrides and translates canonical warning codes', () => {
    expect(recalculateUnitEconomics(baseOrders, {})).toBe(baseOrders);
    expect(
      recalculateUnitEconomics(baseOrders, {
        monthly_rent_million: 0,
        initial_capex_million: -100,
        avg_ticket_vnd: Number.NaN,
        peak_orders_per_day: 99_999,
        room_count: 2.5,
        peak_occupancy_pct: 120,
      }),
    ).toBe(baseOrders);

    // Midpoint parity fixture matching backend Python ROUND_HALF_UP (473.3m annual)
    const parityMidpoint = recalculateUnitEconomics(
      {
        ...baseOrders,
        assumptions: {
          ...baseOrders.assumptions!,
          fixed_staff_overhead_million: 28,
          baseline_tourist_share_pct: 50.0,
        },
      },
      {
        monthly_rent_million: 22.0,
        initial_capex_million: 180,
        avg_ticket_vnd: 45_000,
        peak_orders_per_day: 125,
      },
    );
    expect(parityMidpoint.annual_cashflow_million).toBe(473.3);

    const unsupported: UnitEconomicsResult = {
      status: 'unsupported',
      note: 'Không áp dụng',
    };
    expect(recalculateUnitEconomics(unsupported, { monthly_rent_million: 10 })).toBe(unsupported);

    for (const code of [
      'UNREACHABLE_BREAK_EVEN',
      'PEAK_NEGATIVE_CASHFLOW',
      'NEGATIVE_ANNUAL_CASHFLOW',
      'RAINY_SEASON_LOSS',
    ]) {
      const translated = translateFinanceWarning(code);
      expect(translated).not.toBe(code);
      expect(translated.length).toBeGreaterThan(10);
    }
  });
});
