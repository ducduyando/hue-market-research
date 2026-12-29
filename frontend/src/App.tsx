import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Header } from './components/Header';
import { api } from './services/api';
import type {
  AnalysisMode,
  BusinessPreset,
  FilterOptions,
  FinanceOverrides,
  GeoJSONFeatureCollection,
  LayerVisibility,
  PotentialWeights,
  TourismOverviewResponse,
  WardProperties,
  PopulationMetric,
  SearchResultItem,
  SelectedMapPlace,
} from './types/gis';
import { BASEMAP_OPTIONS, ROAD_CLASSES } from './utils/wemapStyles';
import {
  attachPotentialScores,
  attachTourismScores,
  getDefaultWeightsForBusinessType,
  recalculateUnitEconomics,
  sanitizeFinanceOverrides,
} from './utils/marketPotential';

function serializeOverrides(overrides?: FinanceOverrides): string {
  if (!overrides) return '';
  const clean = sanitizeFinanceOverrides(overrides);
  const entries = Object.entries(clean).sort(([a], [b]) => a.localeCompare(b));
  return entries.length > 0 ? JSON.stringify(entries) : '';
}

const LeftSidebar = lazy(() =>
  import('./components/LeftSidebar').then((module) => ({ default: module.LeftSidebar })),
);
const RightAnalytics = lazy(() =>
  import('./components/RightAnalytics').then((module) => ({ default: module.RightAnalytics })),
);
const WeMapCanvas = lazy(() =>
  import('./components/WeMapCanvas').then((module) => ({ default: module.WeMapCanvas })),
);
const PlaceDetailsCard = lazy(() =>
  import('./components/PlaceDetailsCard').then((module) => ({ default: module.PlaceDetailsCard })),
);

export function App() {
  // Keep Left Layer/Filter panel closed by default so the map gets ~70% breathing room
  const [leftOpen, setLeftOpen] = useState(false);
  const [rightOpen, setRightOpen] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 1024 : true));
  const [isCompactViewport, setIsCompactViewport] = useState(
    () => (typeof window !== 'undefined' ? window.matchMedia('(max-width: 1023px)').matches : false),
  );
  // Investor-first default landing: "Gợi ý" (Market Potential) with Top 3 decision cards
  const [rightTab, setRightTab] = useState<'tourism' | 'stats' | 'analysis' | 'rankings'>('analysis');
  const [analysisMode, setAnalysisMode] = useState<AnalysisMode>('potential');
  const [basemapId, setBasemapId] = useState(
    () => BASEMAP_OPTIONS.find((item) => item.id === 'esri-street')?.id || BASEMAP_OPTIONS[0].id,
  );

  // Hue Tourism & Spending state
  const [tourismSeason, setTourismSeason] = useState<'all' | 'peak' | 'rainy'>('all');
  const [tourismTimeOfDay, setTourismTimeOfDay] = useState<'all' | 'day' | 'night'>('all');
  const [tourismAvgSpend, setTourismAvgSpend] = useState(2.1);
  const [tourismIntlShare, setTourismIntlShare] = useState(30);
  const [tourismOverview, setTourismOverview] = useState<TourismOverviewResponse | null>(null);
  const [tourismLoading, setTourismLoading] = useState(false);

  // Clean default map layers: hide overlapping companies bubbles initially (1 switch away in "Lớp & Lọc")
  const [layers, setLayers] = useState<LayerVisibility>({
    province: true,
    wards: true,
    roads: false,
    pois: true,
    population: true,
    companies: false,
  });

  const [layerOpacity, setLayerOpacity] = useState({
    wards: 0.22,
    population: 0.72,
    roads: 0.85,
  });

  const [populationMetric, setPopulationMetric] = useState<PopulationMetric>('density');
  const [enabledRoadClasses, setEnabledRoadClasses] = useState<string[]>(
    ROAD_CLASSES.map((r) => r.key)
  );

  // Filters
  const [filterOptions, setFilterOptions] = useState<FilterOptions | null>(null);
  const [selectedWardCode, setSelectedWardCode] = useState('');
  const [selectedPoiCategories, setSelectedPoiCategories] = useState<string[]>([]);
  const [selectedIndustry, setSelectedIndustry] = useState('');

  // Core GeoJSON datasets
  const [provinceData, setProvinceData] = useState<GeoJSONFeatureCollection | null>(null);
  const [wardsData, setWardsData] = useState<GeoJSONFeatureCollection<WardProperties> | null>(null);
  const [roadsData, setRoadsData] = useState<GeoJSONFeatureCollection | null>(null);
  const [poisData, setPoisData] = useState<GeoJSONFeatureCollection | null>(null);
  const [companiesData, setCompaniesData] = useState<GeoJSONFeatureCollection | null>(null);

  // Statistics & Rankings
  const [provinceStats, setProvinceStats] = useState<any>(null);
  const [wardStats, setWardStats] = useState<any>(null);
  const [populationList, setPopulationList] = useState<any[]>([]);
  const [businessConcentration, setBusinessConcentration] = useState<any>(null);
  const [dataQuality, setDataQuality] = useState<any>(null);

  // Market Analysis state
  const [businessPresets, setBusinessPresets] = useState<BusinessPreset[]>([]);
  const [businessType, setBusinessType] = useState('cafe');
  const [competitorData, setCompetitorData] = useState<any>(null);
  const [radiusM, setRadiusM] = useState(1000);
  const [radiusCenter, setRadiusCenter] = useState<{ lat: number; lon: number } | null>(null);
  const [radiusResult, setRadiusResult] = useState<any>(null);
  const [radiusLoading, setRadiusLoading] = useState(false);
  const [financeOverrides, setFinanceOverrides] = useState<FinanceOverrides>({});

  const [potentialWeights, setPotentialWeights] = useState<PotentialWeights>(() =>
    getDefaultWeightsForBusinessType('cafe'),
  );
  const [potentialResult, setPotentialResult] = useState<any>(null);
  const [potentialLoading, setPotentialLoading] = useState(false);
  const [siteComparisonMode, setSiteComparisonMode] = useState(false);
  const [comparisonSites, setComparisonSites] = useState<Array<{ id: string; label: string; lat: number; lon: number; overrides?: FinanceOverrides }>>([]);
  const [comparisonData, setComparisonData] = useState<Record<string, { result?: any; loading?: boolean; error?: string }>>({});

  const potentialMapData = useMemo(() => {
    if (!wardsData || !potentialResult?.rankings) return null;
    return attachPotentialScores(wardsData, potentialResult.rankings);
  }, [potentialResult, wardsData]);

  const tourismMapData = useMemo(() => {
    if (!wardsData || !tourismOverview?.wards) return null;
    return attachTourismScores(
      wardsData,
      tourismOverview.wards,
      tourismOverview.scenario?.season || tourismSeason,
    );
  }, [tourismOverview, tourismSeason, wardsData]);

  const tourismScenario = useMemo(
    () => ({
      season: tourismSeason,
      time_of_day: tourismTimeOfDay,
      avg_spend_million: tourismAvgSpend,
      intl_share_pct: tourismIntlShare,
    }),
    [tourismAvgSpend, tourismIntlShare, tourismSeason, tourismTimeOfDay],
  );

  const tourismScenarioSummary = useMemo(() => {
    const seasonLabel =
      tourismSeason === 'peak' ? 'Mùa cao điểm' : tourismSeason === 'rainy' ? 'Mùa mưa' : 'Cả năm';
    const timeLabel =
      tourismTimeOfDay === 'day' ? 'Ban ngày' : tourismTimeOfDay === 'night' ? 'Ban đêm' : 'Cả ngày';
    return `${seasonLabel} · ${timeLabel} · ${tourismAvgSpend.toLocaleString('vi-VN', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })} tr/khách · ${tourismIntlShare}% quốc tế`;
  }, [tourismAvgSpend, tourismIntlShare, tourismSeason, tourismTimeOfDay]);

  const selectedWardName = useMemo(() => {
    if (!selectedWardCode) return '';
    const fromFilter = filterOptions?.wards?.find((w) => String(w.ward_code) === selectedWardCode)?.name;
    if (fromFilter) return fromFilter;
    const fromWards = wardsData?.features?.find((f) => String(f.properties.ward_code) === selectedWardCode)?.properties?.name;
    return fromWards ? String(fromWards) : '';
  }, [filterOptions?.wards, selectedWardCode, wardsData?.features]);

  const effectiveActiveLayerCount = useMemo(() => {
    const popOverridden = analysisMode === 'tourism' || analysisMode === 'potential';
    return Object.entries(layers).filter(([key, enabled]) => {
      if (!enabled) return false;
      if (key === 'population' && popOverridden) return false;
      return true;
    }).length;
  }, [analysisMode, layers]);

  const comparisonSitesData = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: comparisonSites.map((site, index) => ({
        type: 'Feature' as const,
        id: site.id,
        properties: { label: site.label, order: index + 1 },
        geometry: { type: 'Point' as const, coordinates: [site.lon, site.lat] },
      })),
    }),
    [comparisonSites],
  );
  const comparisonBuffersData = useMemo<GeoJSONFeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: comparisonSites.flatMap((site) => {
        const features = comparisonData[site.id]?.result?.buffer_geojson?.features || [];
        return features.map((feature: any, idx: number) => ({
          ...feature,
          id: `${site.id}-buffer-${idx}`,
          properties: {
            ...feature.properties,
            site_id: site.id,
            site_label: site.label,
          },
        }));
      }),
    }),
    [comparisonData, comparisonSites],
  );
  const isSiteComparisonActive = siteComparisonMode
    && rightOpen
    && rightTab === 'analysis'
    && analysisMode === 'radius';
  const isSingleRadiusActive = !siteComparisonMode
    && rightOpen
    && rightTab === 'analysis'
    && analysisMode === 'radius';
  const isRadiusPickActive = isSiteComparisonActive || isSingleRadiusActive;

  // Place information card shown when a user selects a map marker
  const [selectedMapPlace, setSelectedMapPlace] = useState<SelectedMapPlace | null>(null);

  // Map navigation state
  const [flyToTarget, setFlyToTarget] = useState<{ lon: number; lat: number; zoom?: number; ts: number } | null>(null);
  const [resetExtentSignal, setResetExtentSignal] = useState(0);
  const [errorsBySource, setErrorsBySource] = useState<Record<string, string>>({});
  const [comparisonRetryNonce, setComparisonRetryNonce] = useState(0);

  const errorBanner = useMemo(() => {
    const messages = Object.values(errorsBySource);
    return messages.length > 0 ? messages.join(' · ') : null;
  }, [errorsBySource]);

  const setSourceError = useCallback((source: string, message: string) => {
    setErrorsBySource((current) => (current[source] === message ? current : { ...current, [source]: message }));
  }, []);

  const clearSourceError = useCallback((source: string) => {
    setErrorsBySource((current) => {
      if (!(source in current)) return current;
      const { [source]: _removed, ...rest } = current;
      return rest;
    });
  }, []);

  const isMountedRef = useRef(true);
  const businessTypeRef = useRef(businessType);
  const businessPresetsPromiseRef = useRef<Promise<{ presets: BusinessPreset[] }> | null>(null);
  const hasCustomWeightsRef = useRef(false);
  const hasPotentialLoadedRef = useRef(false);
  const roadRequestIdRef = useRef(0);
  const comparisonSiteCounterRef = useRef(0);
  const comparisonGenerationRef = useRef(0);
  const comparisonRequestSeqRef = useRef(0);
  const currentRadiusParamsKey = `${radiusM}|${businessType}|${tourismSeason}|${tourismTimeOfDay}|${tourismAvgSpend}|${tourismIntlShare}`;
  const comparisonParamsKeyRef = useRef(currentRadiusParamsKey);
  const radiusResultParamsKeyRef = useRef<string | null>(null);
  const activeSiteIdsRef = useRef<Set<string>>(new Set());
  const inFlightComparisonKeysRef = useRef<Set<string>>(new Set());
  const completedComparisonKeysRef = useRef<Set<string>>(new Set());
  const latestSiteRequestSeqRef = useRef<Map<string, number>>(new Map());
  const viewportRef = useRef<{ bbox: string; zoom: number }>({
    bbox: '107.0,16.0,108.2,16.75',
    zoom: 10.2,
  });

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    businessTypeRef.current = businessType;
  }, [businessType]);

  useEffect(() => {
    setFinanceOverrides({});
  }, [businessType, radiusCenter?.lat, radiusCenter?.lon]);

  useEffect(() => {
    activeSiteIdsRef.current = new Set(comparisonSites.map((site) => site.id));
  }, [comparisonSites]);

  useEffect(() => {
    const mediaQuery = window.matchMedia('(max-width: 1023px)');
    const updateViewport = () => {
      setIsCompactViewport(mediaQuery.matches);
      if (mediaQuery.matches) {
        setLeftOpen(false);
        setRightOpen(false);
      }
    };
    updateViewport();
    mediaQuery.addEventListener('change', updateViewport);
    return () => mediaQuery.removeEventListener('change', updateViewport);
  }, []);

  // 1. Initial load of core layers & statistics
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [prov, wards, filters, stats, pop] = await Promise.all([
          api.getProvince(),
          api.getWards(),
          api.getFilterOptions(),
          api.getStatistics(),
          api.getPopulation(),
        ]);
        if (!active) return;
        setProvinceData(prov);
        setWardsData(wards);
        setFilterOptions(filters);
        setProvinceStats(stats);
        setPopulationList(pop.items || []);
        clearSourceError('init');
      } catch (err: any) {
        if (active) setSourceError('init', `Không thể kết nối Backend API: ${err?.message || err}`);
      }
    })();
    return () => {
      active = false;
    };
  }, [clearSourceError, setSourceError]);

  useEffect(() => {
    if (!rightOpen || rightTab !== 'rankings' || (businessConcentration && dataQuality)) return;
    let active = true;
    Promise.all([api.getBusinessConcentration(), api.getDataQuality()])
      .then(([concentration, quality]) => {
        if (!active) return;
        setBusinessConcentration(concentration);
        setDataQuality(quality);
        clearSourceError('rankings');
      })
      .catch((err) => {
        if (active) setSourceError('rankings', `Không thể tải dữ liệu xếp hạng: ${err instanceof Error ? err.message : String(err)}`);
      });
    return () => {
      active = false;
    };
  }, [businessConcentration, clearSourceError, dataQuality, rightOpen, rightTab, setSourceError]);

  // 2. Fetch filtered POIs
  useEffect(() => {
    let active = true;
    api
      .getPois({
        ward_code: selectedWardCode || undefined,
        category: selectedPoiCategories.length ? selectedPoiCategories.join(',') : undefined,
        page_size: 10000,
      })
      .then((res) => {
        if (active) {
          setPoisData(res);
          clearSourceError('pois');
        }
      })
      .catch((err) => {
        if (active) setSourceError('pois', `Không thể tải dữ liệu POI: ${err instanceof Error ? err.message : String(err)}`);
      });
    return () => {
      active = false;
    };
  }, [clearSourceError, selectedPoiCategories, selectedWardCode, setSourceError]);

  // 3. Fetch filtered Companies
  useEffect(() => {
    let active = true;
    api
      .getCompanies({
        ward_code: selectedWardCode || undefined,
        industry: selectedIndustry || undefined,
        page_size: 10000,
      })
      .then((res) => {
        if (active) {
          setCompaniesData(res);
          clearSourceError('companies');
        }
      })
      .catch((err) => {
        if (active) setSourceError('companies', `Không thể tải dữ liệu doanh nghiệp: ${err instanceof Error ? err.message : String(err)}`);
      });
    return () => {
      active = false;
    };
  }, [clearSourceError, selectedIndustry, selectedWardCode, setSourceError]);

  // 4. Fetch viewport-scoped Roads when road layer is enabled
  const fetchRoadsForViewport = useCallback(
    async (bbox: string, zoom: number) => {
      const requestId = ++roadRequestIdRef.current;
      if (!layers.roads || enabledRoadClasses.length === 0) return;
      try {
        const allRoadClassesEnabled = ROAD_CLASSES.every((roadClass) =>
          enabledRoadClasses.includes(roadClass.key)
        );
        const params = {
          bbox,
          zoom,
          road_class: allRoadClassesEnabled ? undefined : enabledRoadClasses.join(','),
          page_size: 20000,
        };
        const firstPage = await api.getRoads({ ...params, page: 1 });
        const totalPages =
          firstPage.meta?.total_pages ??
          Math.ceil((firstPage.meta?.total ?? firstPage.features.length) / params.page_size);
        const remainingPages = await Promise.all(
          Array.from({ length: Math.max(0, totalPages - 1) }, (_, index) =>
            api.getRoads({ ...params, page: index + 2 })
          )
        );
        if (requestId !== roadRequestIdRef.current) return;

        const features = [firstPage, ...remainingPages].flatMap((page) => page.features);
        setRoadsData({ ...firstPage, features });
        clearSourceError('roads');
      } catch (err) {
        if (requestId === roadRequestIdRef.current) {
          setSourceError('roads', `Không thể tải lớp đường: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    },
    [clearSourceError, enabledRoadClasses, layers.roads, setSourceError]
  );

  useEffect(() => {
    if (layers.roads) {
      fetchRoadsForViewport(viewportRef.current.bbox, viewportRef.current.zoom);
    }
  }, [layers.roads, enabledRoadClasses, fetchRoadsForViewport]);

  const handleViewportChange = useCallback(
    (bbox: string, zoom: number) => {
      viewportRef.current = { bbox, zoom };
      if (layers.roads) {
        fetchRoadsForViewport(bbox, zoom);
      }
    },
    [layers.roads, fetchRoadsForViewport]
  );

  // 5. Fetch ward-specific statistics when a ward is selected
  useEffect(() => {
    if (!selectedWardCode) {
      setWardStats(null);
      clearSourceError('ward');
      return;
    }
    let active = true;
    setWardStats(null);
    api
      .getWardStatistics(selectedWardCode)
      .then((res) => {
        if (active) {
          setWardStats(res);
          clearSourceError('ward');
        }
      })
      .catch((err) => {
        if (active) {
          setWardStats(null);
          setSourceError('ward', `Không thể tải thống kê xã/phường: ${err instanceof Error ? err.message : String(err)}`);
        }
      });
    return () => {
      active = false;
    };
  }, [clearSourceError, selectedWardCode, setSourceError]);

  // 5b. Lazily load business-type default weight presets when opening Analysis tab
  useEffect(() => {
    if (!rightOpen || rightTab !== 'analysis') return;
    if (businessPresetsPromiseRef.current || typeof api.getBusinessPresets !== 'function') return;

    const promise = api.getBusinessPresets();
    businessPresetsPromiseRef.current = promise;

    promise
      .then((res) => {
        if (!isMountedRef.current) return;
        clearSourceError('presets');
        if (!Array.isArray(res?.presets)) return;
        setBusinessPresets(res.presets);
        if (!hasCustomWeightsRef.current) {
          setPotentialWeights(getDefaultWeightsForBusinessType(businessTypeRef.current, res.presets));
        }
      })
      .catch((err) => {
        if (businessPresetsPromiseRef.current === promise) {
          businessPresetsPromiseRef.current = null;
        }
        if (isMountedRef.current) {
          setSourceError('presets', `Không thể tải cấu hình trọng số mặc định: ${err instanceof Error ? err.message : String(err)}`);
        }
      });
  }, [clearSourceError, rightOpen, rightTab, setSourceError]);

  // 6. Competitor analysis
  useEffect(() => {
    if (!rightOpen || rightTab !== 'analysis' || analysisMode !== 'competitors') return;
    let active = true;
    setCompetitorData(null);
    api
      .getCompetitors(businessType, selectedWardCode || undefined)
      .then((res) => {
        if (active) {
          setCompetitorData(res);
          clearSourceError('competitors');
        }
      })
      .catch((err) => {
        if (active) {
          setCompetitorData(null);
          setSourceError('competitors', `Không thể phân tích đối thủ: ${err instanceof Error ? err.message : String(err)}`);
        }
      });
    return () => {
      active = false;
    };
  }, [analysisMode, businessType, clearSourceError, rightOpen, rightTab, selectedWardCode, setSourceError]);

  // 7. Radius analysis when center, radius, business type, or tourism scenario changes
  useEffect(() => {
    if (!isSingleRadiusActive || !radiusCenter) {
      setRadiusLoading(false);
      return;
    }
    let active = true;
    const reqParamsKey = currentRadiusParamsKey;
    setRadiusLoading(true);
    setRadiusResult(null);
    radiusResultParamsKeyRef.current = null;
    api
      .getRadiusAnalysis(radiusCenter.lat, radiusCenter.lon, radiusM, businessType, tourismScenario)
      .then((res) => {
        if (active) {
          radiusResultParamsKeyRef.current = reqParamsKey;
          setRadiusResult(res);
          clearSourceError('radius');
        }
      })
      .catch((err) => {
        if (active) {
          radiusResultParamsKeyRef.current = null;
          setRadiusResult(null);
          setSourceError('radius', `Không thể khảo sát bán kính: ${err instanceof Error ? err.message : String(err)}`);
        }
      })
      .finally(() => {
        if (active) setRadiusLoading(false);
      });
    return () => {
      active = false;
    };
  }, [businessType, clearSourceError, currentRadiusParamsKey, isSingleRadiusActive, radiusCenter, radiusM, setSourceError, tourismScenario]);

  // 8. Market Potential Score whenever Potential mode is active (keeps map choropleth in sync on mobile/collapsed panel too)
  useEffect(() => {
    if (analysisMode !== 'potential') {
      setPotentialLoading(false);
      return;
    }
    let active = true;
    const runFetch = () => {
      setPotentialLoading(true);
      api
        .getMarketPotential({ business_type: businessType, ...potentialWeights })
        .then((res) => {
          if (active) {
            hasPotentialLoadedRef.current = true;
            setPotentialResult(res);
            clearSourceError('potential');
          }
        })
        .catch((err) => {
          if (active) {
            setPotentialResult(null);
            setSourceError('potential', `Không thể tính điểm tiềm năng: ${err instanceof Error ? err.message : String(err)}`);
          }
        })
        .finally(() => {
          if (active) setPotentialLoading(false);
        });
    };
    if (!hasPotentialLoadedRef.current) {
      runFetch();
      return () => {
        active = false;
      };
    }
    setPotentialLoading(true);
    const timer = setTimeout(runFetch, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [analysisMode, businessType, clearSourceError, potentialWeights, rightOpen, rightTab, setSourceError]);

  // 8b. Hue Tourism & Customer Spending overview whenever Tourism mode/tab is active
  useEffect(() => {
    const isTourismVisible = analysisMode === 'tourism' || (rightOpen && rightTab === 'tourism');
    if (!isTourismVisible || typeof api.getTourismOverview !== 'function') return;
    let active = true;
    setTourismLoading(true);
    const timer = setTimeout(() => {
      api
        .getTourismOverview({
          season: tourismSeason,
          time_of_day: tourismTimeOfDay,
          avg_spend_million: tourismAvgSpend,
          intl_share_pct: tourismIntlShare,
        })
        .then((res) => {
          if (active) {
            setTourismOverview(res);
            clearSourceError('tourism');
          }
        })
        .catch((err) => {
          if (active) {
            setTourismOverview(null);
            setSourceError('tourism', `Không thể tải dữ liệu du lịch: ${err instanceof Error ? err.message : String(err)}`);
          }
        })
        .finally(() => {
          if (active) setTourismLoading(false);
        });
    }, 120);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [
    analysisMode,
    clearSourceError,
    rightOpen,
    rightTab,
    setSourceError,
    tourismAvgSpend,
    tourismIntlShare,
    tourismSeason,
    tourismTimeOfDay,
  ]);

  useEffect(() => {
    const paramsKey = currentRadiusParamsKey;
    if (comparisonParamsKeyRef.current !== paramsKey) {
      comparisonGenerationRef.current += 1;
      comparisonParamsKeyRef.current = paramsKey;
      inFlightComparisonKeysRef.current.clear();
      completedComparisonKeysRef.current.clear();
      latestSiteRequestSeqRef.current.clear();
      setComparisonData({});
    }

    if (!isSiteComparisonActive || comparisonSites.length === 0) return;

    const sitesToFetch = comparisonSites.filter((site) => {
      const cacheKey = `${site.id}|${paramsKey}|${serializeOverrides(site.overrides)}`;
      return (
        !inFlightComparisonKeysRef.current.has(cacheKey)
        && !completedComparisonKeysRef.current.has(cacheKey)
      );
    });
    if (sitesToFetch.length === 0) return;

    const batchGeneration = comparisonGenerationRef.current;

    sitesToFetch.forEach((site) => {
      inFlightComparisonKeysRef.current.add(`${site.id}|${paramsKey}|${serializeOverrides(site.overrides)}`);
    });

    setComparisonData((current) => ({
      ...current,
      ...Object.fromEntries(
        sitesToFetch.map((site) => [site.id, { ...current[site.id], loading: true, error: undefined }]),
      ),
    }));

    sitesToFetch.forEach((site) => {
      const serialized = serializeOverrides(site.overrides);
      const cacheKey = `${site.id}|${paramsKey}|${serialized}`;
      const reqSeq = ++comparisonRequestSeqRef.current;
      latestSiteRequestSeqRef.current.set(site.id, reqSeq);
      const cleanOverrides = serialized ? sanitizeFinanceOverrides(site.overrides) : undefined;
      const reqPromise = cleanOverrides
        ? api.getRadiusAnalysis(site.lat, site.lon, radiusM, businessType, tourismScenario, cleanOverrides)
        : api.getRadiusAnalysis(site.lat, site.lon, radiusM, businessType, tourismScenario);

      reqPromise
        .then((result) => {
          if (comparisonGenerationRef.current === batchGeneration) {
            inFlightComparisonKeysRef.current.delete(cacheKey);
          }
          if (
            !isMountedRef.current
            || comparisonGenerationRef.current !== batchGeneration
            || latestSiteRequestSeqRef.current.get(site.id) !== reqSeq
            || !activeSiteIdsRef.current.has(site.id)
          ) {
            return;
          }
          completedComparisonKeysRef.current.add(cacheKey);
          setComparisonData((current) => ({
            ...current,
            [site.id]: { result, loading: false },
          }));
        })
        .catch((err) => {
          if (comparisonGenerationRef.current === batchGeneration) {
            inFlightComparisonKeysRef.current.delete(cacheKey);
          }
          if (
            !isMountedRef.current
            || comparisonGenerationRef.current !== batchGeneration
            || latestSiteRequestSeqRef.current.get(site.id) !== reqSeq
            || !activeSiteIdsRef.current.has(site.id)
          ) {
            return;
          }
          setComparisonData((current) => ({
            ...current,
            [site.id]: { loading: false, error: err instanceof Error ? err.message : String(err) },
          }));
        });
    });
  }, [businessType, comparisonRetryNonce, comparisonSites, currentRadiusParamsKey, isSiteComparisonActive, radiusM, tourismScenario]);

  // UI Handlers
  const handleToggleLayer = (key: keyof LayerVisibility) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleChangeOpacity = (key: 'wards' | 'population' | 'roads', val: number) => {
    setLayerOpacity((prev) => ({ ...prev, [key]: val }));
  };

  const handleToggleRoadClass = (cls: string) => {
    setEnabledRoadClasses((prev) =>
      prev.includes(cls) ? prev.filter((c) => c !== cls) : [...prev, cls]
    );
  };

  const handleTogglePoiCategory = (cat: string) => {
    setSelectedPoiCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const handleResetFilters = () => {
    setSelectedWardCode('');
    setSelectedPoiCategories([]);
    setSelectedIndustry('');
    clearSourceError('ward');
  };

  const handleChangeMode = (mode: AnalysisMode) => {
    setSiteComparisonMode(false);
    setAnalysisMode(mode);
    if (mode === 'tourism') {
      if (isCompactViewport) setLeftOpen(false);
      setRightOpen(true);
      setRightTab('tourism');
    } else if (mode === 'explore') {
      if (isCompactViewport) setLeftOpen(false);
      setRightOpen(true);
      setRightTab('stats');
    } else {
      if (isCompactViewport) setLeftOpen(false);
      setRightOpen(true);
      setRightTab('analysis');
    }
  };

  const addCurrentRadiusToComparison = (replaceLastWhenFull = false) => {
    if (!radiusCenter) return;
    const cleanOverrides = sanitizeFinanceOverrides(financeOverrides);
    const hasOverrides = Object.keys(cleanOverrides).length > 0;
    const overridesArg = hasOverrides ? cleanOverrides : undefined;
    const serializedOverrides = serializeOverrides(overridesArg);
    const canReuseResult = Boolean(
      radiusResult && !radiusLoading && radiusResultParamsKeyRef.current === currentRadiusParamsKey,
    );
    const effectiveResult = canReuseResult && hasOverrides && radiusResult?.unit_economics?.status === 'calculated'
      ? {
          ...radiusResult,
          unit_economics: recalculateUnitEconomics(radiusResult.unit_economics, cleanOverrides),
        }
      : radiusResult;

    const isSamePoint = (site: { lat: number; lon: number }) =>
      Math.abs(site.lat - radiusCenter.lat) < 1e-6 && Math.abs(site.lon - radiusCenter.lon) < 1e-6;
    const existing = comparisonSites.find(isSamePoint);
    if (existing) {
      const existingOverridesChanged = serializeOverrides(existing.overrides) !== serializedOverrides;
      if (existingOverridesChanged) {
        // Invalidate any in-flight comparison request for this site so stale responses cannot overwrite the new override
        latestSiteRequestSeqRef.current.set(existing.id, ++comparisonRequestSeqRef.current);
        for (const key of Array.from(inFlightComparisonKeysRef.current)) {
          if (key.startsWith(`${existing.id}|`)) inFlightComparisonKeysRef.current.delete(key);
        }
        for (const key of Array.from(completedComparisonKeysRef.current)) {
          if (key.startsWith(`${existing.id}|`)) completedComparisonKeysRef.current.delete(key);
        }
        setComparisonSites((current) =>
          current.map((site) => (
            site.id === existing.id
              ? { ...site, overrides: overridesArg }
              : site
          )),
        );
        if (canReuseResult) {
          const paramsChanged = comparisonParamsKeyRef.current !== currentRadiusParamsKey;
          if (paramsChanged) {
            comparisonGenerationRef.current += 1;
            comparisonParamsKeyRef.current = currentRadiusParamsKey;
            inFlightComparisonKeysRef.current.clear();
            completedComparisonKeysRef.current.clear();
            latestSiteRequestSeqRef.current.clear();
          }
          completedComparisonKeysRef.current.add(`${existing.id}|${currentRadiusParamsKey}|${serializedOverrides}`);
          setComparisonData((current) => ({
            ...(paramsChanged ? {} : current),
            [existing.id]: { result: effectiveResult, loading: false },
          }));
        }
      }
    } else {
      const id = `site-${comparisonSiteCounterRef.current++}`;
      const newSite = {
        id,
        label: String.fromCharCode(65 + Math.min(comparisonSites.length, 2)),
        lat: radiusCenter.lat,
        lon: radiusCenter.lon,
        ...(overridesArg ? { overrides: overridesArg } : {}),
      };
      if (comparisonSites.length < 3) {
        setComparisonSites((current) =>
          current.length < 3 && !current.some(isSamePoint)
            ? [...current, { ...newSite, label: String.fromCharCode(65 + current.length) }]
            : current,
        );
      } else if (replaceLastWhenFull) {
        const replacedId = comparisonSites[comparisonSites.length - 1]?.id;
        if (replacedId) {
          latestSiteRequestSeqRef.current.delete(replacedId);
          for (const key of Array.from(inFlightComparisonKeysRef.current)) {
            if (key.startsWith(`${replacedId}|`)) inFlightComparisonKeysRef.current.delete(key);
          }
          for (const key of Array.from(completedComparisonKeysRef.current)) {
            if (key.startsWith(`${replacedId}|`)) completedComparisonKeysRef.current.delete(key);
          }
        }
        setComparisonSites((current) => [
          ...current.slice(0, 2),
          { ...newSite, label: 'C' },
        ]);
        if (replacedId) {
          setComparisonData((current) => {
            const { [replacedId]: _removed, ...rest } = current;
            return rest;
          });
        }
      }
      if (canReuseResult && (comparisonSites.length < 3 || replaceLastWhenFull)) {
        const paramsChanged = comparisonParamsKeyRef.current !== currentRadiusParamsKey;
        if (paramsChanged) {
          comparisonGenerationRef.current += 1;
          comparisonParamsKeyRef.current = currentRadiusParamsKey;
          inFlightComparisonKeysRef.current.clear();
          completedComparisonKeysRef.current.clear();
          latestSiteRequestSeqRef.current.clear();
        }
        completedComparisonKeysRef.current.add(`${id}|${currentRadiusParamsKey}|${serializedOverrides}`);
        setComparisonData((current) => ({
          ...(paramsChanged ? {} : current),
          [id]: { result: effectiveResult, loading: false },
        }));
      }
    }
    setSiteComparisonMode(true);
    setAnalysisMode('radius');
    setRightTab('analysis');
    setRightOpen(true);
    if (isCompactViewport) setLeftOpen(false);
  };

  const handleStartSiteComparison = () => {
    if (comparisonSites.length === 0 && radiusCenter) {
      addCurrentRadiusToComparison(false);
      return;
    }
    setSiteComparisonMode(true);
    setAnalysisMode('radius');
    setRightTab('analysis');
    setRightOpen(true);
    if (isCompactViewport) setLeftOpen(false);
  };

  const handlePickRadiusCenter = (lat: number, lon: number) => {
    if (isSingleRadiusActive) {
      setRadiusCenter({ lat, lon });
      return;
    }
    if (!isSiteComparisonActive) return;
    if (comparisonSites.length >= 3) return;
    const id = `site-${comparisonSiteCounterRef.current++}`;
    setComparisonSites((current) => current.length >= 3
      ? current
      : [...current, { id, label: String.fromCharCode(65 + current.length), lat, lon }]);
  };

  const handleRemoveComparisonSite = (id: string) => {
    latestSiteRequestSeqRef.current.delete(id);
    for (const key of Array.from(inFlightComparisonKeysRef.current)) {
      if (key.startsWith(`${id}|`)) {
        inFlightComparisonKeysRef.current.delete(key);
      }
    }
    for (const key of Array.from(completedComparisonKeysRef.current)) {
      if (key.startsWith(`${id}|`)) {
        completedComparisonKeysRef.current.delete(key);
      }
    }
    setComparisonSites((current) => current
      .filter((site) => site.id !== id)
      .map((site, index) => ({ ...site, label: String.fromCharCode(65 + index) })));
    setComparisonData((current) => {
      const { [id]: removed, ...remaining } = current;
      return remaining;
    });
  };

  const handleRetryComparisonSite = (id: string) => {
    const site = comparisonSites.find((s) => s.id === id);
    const cacheKey = `${id}|${comparisonParamsKeyRef.current}|${serializeOverrides(site?.overrides)}`;
    inFlightComparisonKeysRef.current.delete(cacheKey);
    completedComparisonKeysRef.current.delete(cacheKey);
    setComparisonRetryNonce((n) => n + 1);
  };

  const handleClearComparisonSites = () => {
    comparisonGenerationRef.current += 1;
    inFlightComparisonKeysRef.current.clear();
    completedComparisonKeysRef.current.clear();
    latestSiteRequestSeqRef.current.clear();
    setComparisonSites([]);
    setComparisonData({});
  };

  const handleChangeBusinessType = (nextType: string) => {
    if (nextType !== businessType) {
      setPotentialResult(null);
      setFinanceOverrides({});
      setComparisonSites((current) => current.map(({ overrides: _removed, ...site }) => site));
    }
    setBusinessType(nextType);
    hasCustomWeightsRef.current = false;
    setPotentialWeights(getDefaultWeightsForBusinessType(nextType, businessPresets));
  };

  const handleChangePotentialWeight = (k: string, v: number) => {
    hasCustomWeightsRef.current = true;
    setPotentialWeights((prev) => ({ ...prev, [k]: v }));
  };

  const handleResetPotentialWeights = () => {
    hasCustomWeightsRef.current = false;
    setPotentialWeights(getDefaultWeightsForBusinessType(businessType, businessPresets));
  };

  const handleToggleLeft = () => {
    if (isCompactViewport) setRightOpen(false);
    setLeftOpen((current) => !current);
  };

  const handleToggleRight = () => {
    if (isCompactViewport) setLeftOpen(false);
    setRightOpen((current) => !current);
  };

  const handleSelectSearchResult = (item: SearchResultItem) => {
    setFlyToTarget({ lon: item.lon, lat: item.lat, zoom: item.type === 'ward' ? 12.5 : 15.5, ts: Date.now() });
    if (item.ward_code) {
      setSelectedWardCode(item.ward_code);
    }
  };

  const handleSelectWard = (wardCode: string, lon?: number, lat?: number) => {
    setSelectedWardCode(wardCode);
    if (lon !== undefined && lat !== undefined) {
      setFlyToTarget({ lon, lat, zoom: 12.4, ts: Date.now() });
    } else if (wardsData) {
      const f = wardsData.features.find((x) => String(x.properties.ward_code) === wardCode);
      if (f) {
        setFlyToTarget({
          lon: Number(f.properties.centroid_lon),
          lat: Number(f.properties.centroid_lat),
          zoom: 12.4,
          ts: Date.now(),
        });
      }
    }
  };

  const handleInspectWardCompetitors = (wardCode: string) => {
    handleSelectWard(wardCode);
    handleChangeMode('competitors');
  };

  const handleSurveyWardLocation = (wardCode: string) => {
    setSelectedWardCode(wardCode);
    setSiteComparisonMode(false);
    setAnalysisMode('radius');
    setRightTab('analysis');
    setRightOpen(true);
    if (isCompactViewport) setLeftOpen(false);

    const wardFeature = wardsData?.features.find((x) => String(x.properties.ward_code) === wardCode);
    if (wardFeature) {
      const lon = Number(wardFeature.properties.centroid_lon);
      const lat = Number(wardFeature.properties.centroid_lat);
      if (Number.isFinite(lon) && Number.isFinite(lat)) {
        setFlyToTarget({ lon, lat, zoom: 13.5, ts: Date.now() });
        setRadiusCenter({ lat, lon });
      }
    }
  };

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-slate-50">
      <Header
        analysisMode={analysisMode}
        onChangeMode={handleChangeMode}
        basemapId={basemapId}
        onChangeBasemap={setBasemapId}
        onSelectSearchResult={handleSelectSearchResult}
        leftOpen={leftOpen}
        onToggleLeft={handleToggleLeft}
        activeLayerCount={effectiveActiveLayerCount}
        hasActiveFilter={Boolean(selectedWardCode) || selectedPoiCategories.length > 0 || Boolean(selectedIndustry)}
        rightOpen={rightOpen}
        onToggleRight={handleToggleRight}
        onResetExtent={() => setResetExtentSignal((n) => n + 1)}
      />

      {errorBanner && (
        <div className="bg-rose-600 text-white text-xs px-4 py-1.5 flex items-center justify-between">
          <span>{errorBanner}</span>
          <button onClick={() => setErrorsBySource({})} className="underline ml-3 shrink-0">
            Đóng
          </button>
        </div>
      )}

      <div className="relative flex-1 flex min-h-0 overflow-hidden">
        {isCompactViewport && leftOpen && (
          <button
            type="button"
            aria-label="Đóng bảng bên"
            onClick={() => {
              setLeftOpen(false);
              setRightOpen(false);
            }}
            className="absolute inset-0 z-30 bg-slate-950/30"
          />
        )}

        {leftOpen && (
          <div className={isCompactViewport
            ? 'absolute bottom-0 left-0 top-0 z-40 w-[86vw] max-w-[320px] shadow-2xl'
            : 'absolute bottom-3 left-3 top-3 z-30 w-[290px] rounded-xl overflow-hidden shadow-xl border border-slate-200'}>
            <Suspense fallback={<div className="h-full w-full bg-white" />}>
              <LeftSidebar
                analysisMode={analysisMode}
                layers={layers}
                onToggleLayer={handleToggleLayer}
                layerOpacity={layerOpacity}
                onChangeOpacity={handleChangeOpacity}
                populationMetric={populationMetric}
                onChangePopulationMetric={setPopulationMetric}
                enabledRoadClasses={enabledRoadClasses}
                onToggleRoadClass={handleToggleRoadClass}
                filterOptions={filterOptions}
                selectedWardCode={selectedWardCode}
                onSelectWardCode={(code) => {
                  if (!code) setSelectedWardCode('');
                  else handleSelectWard(code);
                }}
                selectedPoiCategories={selectedPoiCategories}
                onTogglePoiCategory={handleTogglePoiCategory}
                selectedIndustry={selectedIndustry}
                onSelectIndustry={setSelectedIndustry}
                onResetFilters={handleResetFilters}
                onClose={() => setLeftOpen(false)}
                counts={{
                  wards: provinceStats?.kpis?.ward_count || 40,
                  roads: provinceStats?.kpis?.total_roads || 0,
                  pois: poisData?.meta?.total ?? provinceStats?.kpis?.total_pois ?? 0,
                  companies: companiesData?.meta?.total ?? provinceStats?.kpis?.total_companies ?? 0,
                }}
              />
            </Suspense>
          </div>
        )}

        <Suspense fallback={<div className="h-full min-w-0 flex-1 bg-slate-100" />}>
          <WeMapCanvas
            basemapId={basemapId}
            layers={layers}
            layerOpacity={layerOpacity}
            populationMetric={populationMetric}
            enabledRoadClasses={enabledRoadClasses}
            analysisMode={analysisMode}
            provinceData={provinceData}
            wardsData={wardsData}
            roadsData={roadsData}
            poisData={poisData}
            companiesData={companiesData}
            competitorsData={competitorData?.geojson || null}
            potentialData={potentialMapData}
            tourismData={tourismMapData}
            tourismLandmarksData={tourismOverview?.landmarks_geojson || null}
            radiusBufferData={
              isSiteComparisonActive
                ? comparisonBuffersData
                : isSingleRadiusActive
                  ? radiusResult?.buffer_geojson || null
                  : null
            }
            radiusCenter={isSingleRadiusActive ? radiusCenter : null}
            comparisonSites={comparisonSitesData}
            siteComparisonMode={isSiteComparisonActive}
            radiusPickActive={isRadiusPickActive}
            hideLegend={isCompactViewport && rightOpen}
            selectedWardCode={selectedWardCode}
            onSelectWard={(code) => {
              setSelectedMapPlace(null);
              setSelectedWardCode(code);
            }}
            onSelectPlace={setSelectedMapPlace}
            onPickRadiusCenter={handlePickRadiusCenter}
            onViewportChange={handleViewportChange}
            flyToTarget={flyToTarget}
            resetExtentSignal={resetExtentSignal}
          />
        </Suspense>

        {selectedMapPlace && (
          <div
            className={`absolute z-30 ${leftOpen && !isCompactViewport ? 'left-[306px]' : 'left-3'} ${
              isCompactViewport && rightOpen ? 'bottom-[calc(45svh+12px)]' : 'bottom-3'
            }`}
          >
            <Suspense fallback={<div className="h-24 w-[320px] rounded-2xl bg-white shadow-xl" />}>
              <PlaceDetailsCard
                place={selectedMapPlace}
                onClose={() => setSelectedMapPlace(null)}
                onShowSatellite={() => setBasemapId('satellite')}
              />
            </Suspense>
          </div>
        )}

        {rightOpen && (
          <div className={isCompactViewport
            ? 'absolute bottom-0 left-0 right-0 z-40 h-[45svh] max-h-[450px] overflow-hidden rounded-t-2xl border-t border-slate-200 bg-slate-50 shadow-2xl'
            : 'relative z-20 h-full shrink-0'}>
            <Suspense fallback={<div className="h-full w-full bg-white" />}>
              <RightAnalytics
                activeTab={rightTab}
                onChangeTab={(tab) => {
                  setRightTab(tab);
                  if (tab === 'tourism') {
                    setSiteComparisonMode(false);
                    setAnalysisMode('tourism');
                  } else if (analysisMode === 'tourism') {
                    setAnalysisMode('explore');
                  }
                }}
                analysisMode={analysisMode}
                onChangeAnalysisMode={(mode) => {
                  setSiteComparisonMode(false);
                  handleChangeMode(mode);
                }}
                tourismData={tourismOverview}
                tourismLoading={tourismLoading}
                tourismSeason={tourismSeason}
                onChangeTourismSeason={setTourismSeason}
                tourismTimeOfDay={tourismTimeOfDay}
                onChangeTourismTimeOfDay={setTourismTimeOfDay}
                tourismAvgSpend={tourismAvgSpend}
                onChangeTourismAvgSpend={setTourismAvgSpend}
                tourismIntlShare={tourismIntlShare}
                onChangeTourismIntlShare={setTourismIntlShare}
                provinceStats={provinceStats}
                wardStats={wardStats}
                selectedWardCode={selectedWardCode}
                selectedWardName={selectedWardName}
                scenarioSummary={tourismScenarioSummary}
                onClearSelectedWard={() => setSelectedWardCode('')}
                onSelectWardFromTable={handleSelectWard}
                onInspectWardCompetitors={handleInspectWardCompetitors}
                onSurveyWardLocation={handleSurveyWardLocation}
                businessType={businessType}
                onChangeBusinessType={handleChangeBusinessType}
                competitorData={competitorData}
                radiusM={radiusM}
                onChangeRadiusM={setRadiusM}
                radiusCenter={radiusCenter}
                radiusResult={radiusResult}
                radiusLoading={radiusLoading}
                financeOverrides={financeOverrides}
                onChangeFinanceOverrides={setFinanceOverrides}
                siteComparisonMode={siteComparisonMode}
                comparisonSites={comparisonSites}
                comparisonData={comparisonData}
                onStartSiteComparison={handleStartSiteComparison}
                onAddCurrentRadiusToComparison={() => addCurrentRadiusToComparison(true)}
                onRemoveComparisonSite={handleRemoveComparisonSite}
                onRetryComparisonSite={handleRetryComparisonSite}
                onClearComparisonSites={handleClearComparisonSites}
                onExportComparisonPdf={() => window.print()}
                potentialWeights={potentialWeights}
                onChangePotentialWeight={handleChangePotentialWeight}
                onResetPotentialWeights={handleResetPotentialWeights}
                potentialResult={potentialResult}
                potentialLoading={potentialLoading}
                potentialError={errorsBySource.potential}
                populationList={populationList}
                businessConcentration={businessConcentration}
                dataQuality={dataQuality}
              />
            </Suspense>
          </div>
        )}
      </div>
    </div>
  );
}

export default App;
