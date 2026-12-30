import { OpportunityRadar, useRadar } from './components/OpportunityRadar';
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { bestScoreByWard } from './utils/radar';
import { Header } from './components/Header';
import { api } from './services/api';
import type {
  AnalysisMode,
  BusinessConcentrationResponse,
  BusinessPreset,
  CompanyProperties,
  CompareOverlapResponse,
  CompetitorsResponse,
  CompetitionLevel,
  DataQualityResponse,
  FilterOptions,
  FinanceOverrides,
  GeoJSONFeatureCollection,
  LayerVisibility,
  MarketPotentialResponse,
  PoiProperties,
  PopulationMetric,
  PopulationWardItem,
  PotentialWeights,
  Premises,
  ProvinceStatisticsResponse,
  RadiusAnalysisResponse,
  RadiusCompetitorItem,
  RadiusPlaceGroup,
  SearchResultItem,
  SelectedMapPlace,
  TourismOverviewResponse,
  TravelMode,
  WardProperties,
  WardStatisticsResponse,
} from './types/gis';
import { BASEMAP_OPTIONS, ROAD_CLASSES } from './utils/wemapStyles';
import {
  attachPotentialScores,
  attachTourismScores,
  getDefaultWeightsForBusinessType,
  rankSuggestions,
  sanitizeFinanceOverrides,
} from './utils/marketPotential';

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

function isAbortError(err: unknown): boolean {
  return (err instanceof DOMException && err.name === 'AbortError')
    || (err instanceof Error && err.name === 'AbortError')
    || (typeof err === 'object' && err !== null && 'name' in err && err.name === 'AbortError');
}

export function App() {
  // Keep Left Layer/Filter panel closed by default so the map gets ~70% breathing room
  const [leftOpen, setLeftOpen] = useState(false);
  const [rightOpen, setRightOpen] = useState(true);
  const [isCompactViewport, setIsCompactViewport] = useState(
    () => (typeof window !== 'undefined' ? window.matchMedia('(max-width: 1023px)').matches : false),
  );
  // Investor-first default landing: "Gợi ý" (Market Potential) with Top 3 decision cards
  const [rightTab, setRightTab] = useState<'tourism' | 'stats' | 'analysis' | 'rankings'>('analysis');
  const [analysisMode, setAnalysisMode] = useState<AnalysisMode>('potential');
  const [basemapId, setBasemapId] = useState(BASEMAP_OPTIONS[0].id);
  const [usingBackupBasemap, setUsingBackupBasemap] = useState(false);

  // Hue Tourism state
  const [tourismOverview, setTourismOverview] = useState<TourismOverviewResponse | null>(null);
  const [tourismLoading, setTourismLoading] = useState(false);

  // Clean default map layers: hide overlapping companies bubbles initially (1 switch away in "Lớp & Lọc")
  const [layers, setLayers] = useState<LayerVisibility>({
    province: true,
    wards: true,
    roads: false,
    pois: false,
    population: true,
    companies: false,
  });

  const [layerOpacity, setLayerOpacity] = useState({
    wards: 0.22,
    population: 0.4,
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
  const [poisData, setPoisData] = useState<GeoJSONFeatureCollection<PoiProperties> | null>(null);
  const [companiesData, setCompaniesData] = useState<GeoJSONFeatureCollection<CompanyProperties> | null>(null);

  // Statistics & Rankings
  const [provinceStats, setProvinceStats] = useState<ProvinceStatisticsResponse | null>(null);
  const [wardStats, setWardStats] = useState<WardStatisticsResponse | null>(null);
  const [populationList, setPopulationList] = useState<PopulationWardItem[]>([]);
  const [businessConcentration, setBusinessConcentration] = useState<BusinessConcentrationResponse | null>(null);
  const [dataQuality, setDataQuality] = useState<DataQualityResponse | null>(null);

  // Market Analysis state
  const [businessPresets, setBusinessPresets] = useState<BusinessPreset[]>([]);
  const [businessType, setBusinessType] = useState('cafe');
  const [competitorData, setCompetitorData] = useState<CompetitorsResponse | null>(null);
  const [competitionLevel, setCompetitionLevel] = useState<CompetitionLevel>('direct');
  const [radiusM, setRadiusM] = useState(1000);
  const [travelMode, setTravelMode] = useState<TravelMode>('radius');
  const [travelMinutes, setTravelMinutes] = useState<5 | 10 | 15>(10);
  const [radiusCenter, setRadiusCenter] = useState<{ lat: number; lon: number } | null>(null);
  const [radiusResult, setRadiusResult] = useState<RadiusAnalysisResponse | null>(null);
  const [radiusLoading, setRadiusLoading] = useState(false);
  const [radiusPlaceGroup, setRadiusPlaceGroup] = useState<RadiusPlaceGroup | null>(null);
  const [radiusPlacesData, setRadiusPlacesData] = useState<GeoJSONFeatureCollection<object> | null>(null);
  const [radiusPlacesDataKey, setRadiusPlacesDataKey] = useState<string | null>(null);
  const [radiusPlacesLoading, setRadiusPlacesLoading] = useState(false);
  const [radiusPlacesError, setRadiusPlacesError] = useState<string | null>(null);
  const [premises, setPremises] = useState<Premises>({});
  const [atCentroid, setAtCentroid] = useState(false);
  const [radarPoint, setRadarPoint] = useState<{ code: string; lat: number; lon: number } | null>(null);
  const [financeOverrides, setFinanceOverrides] = useState<FinanceOverrides>({});

  const [potentialWeights, setPotentialWeights] = useState<PotentialWeights>(() =>
    getDefaultWeightsForBusinessType('cafe'),
  );
  const [potentialResult, setPotentialResult] = useState<MarketPotentialResponse | null>(null);
  const [potentialLoading, setPotentialLoading] = useState(false);
  const [siteComparisonMode, setSiteComparisonMode] = useState(false);
  const [comparisonSites, setComparisonSites] = useState<Array<{ id: string; label: string; lat: number; lon: number; overrides?: FinanceOverrides; premises?: Premises }>>([]);
  const [comparisonData, setComparisonData] = useState<Record<string, { result?: RadiusAnalysisResponse; loading?: boolean; error?: string; paramsKey?: string }>>({});
  const [comparisonNotice, setComparisonNotice] = useState<string | null>(null);
  const [overlapData, setOverlapData] = useState<CompareOverlapResponse | null>(null);
  const [overlapLoading, setOverlapLoading] = useState(false);
  const [overlapError, setOverlapError] = useState<string | null>(null);
  const [overlapRetryNonce, setOverlapRetryNonce] = useState(0);
  const [selectedMapPlace, setSelectedMapPlace] = useState<SelectedMapPlace | null>(null);

  const [radarEnabled, setRadarEnabled] = useState(true);
  const inRadar = radarEnabled && analysisMode === 'potential';
  const radar = useRadar(inRadar, selectedWardCode);
  const radarMap = useMemo(() => {
    if (!wardsData || !inRadar || !radar.rows?.length) return null;
    const winners = bestScoreByWard(radar.rows);
    return {
      ...wardsData,
      features: wardsData.features.map(f => {
        const winner = winners.get(String(f.properties.ward_code));
        return { ...f, properties: {
          ...f.properties,
          radar: true,
          market_potential_score: winner?.score ?? -1,
          opportunity: winner?.label ?? '',
        }};
      }),
    };
  }, [wardsData, inRadar, radar.rows]);
  const suggestions = useMemo(
    () => rankSuggestions(potentialResult?.rankings),
    [potentialResult],
  );

  const potentialMapData = useMemo(() => {
    if (!wardsData || !potentialResult?.rankings) return null;
    return attachPotentialScores(wardsData, potentialResult.rankings);
  }, [potentialResult, wardsData]);

  const tourismMapData = useMemo(() => {
    if (!wardsData || !tourismOverview?.wards) return null;
    return attachTourismScores(
      wardsData,
      tourismOverview.wards,
    );
  }, [tourismOverview, wardsData]);

  const selectedWardName = useMemo(() => {
    if (!selectedWardCode) return '';
    const fromFilter = filterOptions?.wards?.find((w) => String(w.ward_code) === selectedWardCode)?.name;
    if (fromFilter) return fromFilter;
    const fromWards = wardsData?.features?.find((f) => String(f.properties.ward_code) === selectedWardCode)?.properties?.name;
    return fromWards ? String(fromWards) : '';
  }, [filterOptions?.wards, selectedWardCode, wardsData?.features]);

  const comparisonSitesData = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: comparisonSites.map((site, index) => ({
        type: 'Feature' as const,
        id: site.id,
        properties: { label: site.label, order: index + 1 },
        geometry: { type: 'Point' as const, coordinates: [site.lon, site.lat] as [number, number] },
      })),
    }),
    [comparisonSites],
  );
  const comparisonBuffersData = useMemo<GeoJSONFeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: comparisonSites.flatMap((site) => {
        const features = comparisonData[site.id]?.result?.buffer_geojson?.features || [];
        return features.map((feature, idx) => ({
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
  const effectiveTravelMinutes = travelMode === 'radius' ? null : travelMinutes;
  const currentRadiusParamsKey = `${radiusM}|${businessType}|${travelMode}|${effectiveTravelMinutes ?? ''}`;
  const comparisonParamsKeyRef = useRef(currentRadiusParamsKey);
  const comparisonSitesRef = useRef(comparisonSites);
  const radiusResultParamsKeyRef = useRef<string | null>(null);
  const activeSiteIdsRef = useRef<Set<string>>(new Set());
  const inFlightComparisonKeysRef = useRef<Set<string>>(new Set());
  const completedComparisonKeysRef = useRef<Set<string>>(new Set());
  const latestSiteRequestSeqRef = useRef<Map<string, number>>(new Map());
  const comparisonControllersRef = useRef<Map<string, AbortController>>(new Map());
  const restoreRightAfterLeftRef = useRef(false);
  const viewportRef = useRef<{ bbox: string; zoom: number }>({
    bbox: '107.0,16.0,108.2,16.75',
    zoom: 10.2,
  });

  const abortAllComparisonControllers = useCallback(() => {
    comparisonControllersRef.current.forEach((ctrl) => ctrl.abort());
    comparisonControllersRef.current.clear();
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      abortAllComparisonControllers();
    };
  }, [abortAllComparisonControllers]);

  useEffect(() => {
    businessTypeRef.current = businessType;
  }, [businessType]);



  useEffect(() => {
    comparisonSitesRef.current = comparisonSites;
    activeSiteIdsRef.current = new Set(comparisonSites.map((site) => site.id));
  }, [comparisonSites]);

  useEffect(() => {
    const mediaQuery = window.matchMedia('(max-width: 1023px)');
    const updateViewport = () => {
      setIsCompactViewport(mediaQuery.matches);
      if (mediaQuery.matches) {
        setLeftOpen(false);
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
      } catch (err: unknown) {
        if (active) setSourceError('init', `Không thể kết nối Backend API: ${err instanceof Error ? err.message : String(err)}`);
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

  // Only display a complete collection for the current filter.
  useEffect(() => {
    let active = true;
    setPoisData(null);
    clearSourceError('pois');
    const params = {
      ward_code: selectedWardCode || undefined,
      category: selectedPoiCategories.length ? selectedPoiCategories.join(',') : undefined,
      page_size: 15000,
    };
    (async () => {
      try {
        const firstPage = await api.getPois({ ...params, page: 1 });
        if (!active) return;
        const totalPages =
          firstPage.meta?.total_pages ??
          Math.ceil((firstPage.meta?.total ?? firstPage.features.length) / (firstPage.meta?.page_size || params.page_size));
        const remainingPages = await Promise.all(
          Array.from({ length: Math.max(0, totalPages - 1) }, (_, index) =>
            api.getPois({ ...params, page: index + 2 }),
          ),
        );
        if (!active) return;
        const features = [firstPage, ...remainingPages].flatMap((page) => page.features);
        const total = features.length;
        if (firstPage.meta && (
          firstPage.meta.total !== total ||
          remainingPages.some((page, i) => page.meta && (
            page.meta.total !== total || (page.meta.page != null && page.meta.page !== i + 2)
          )) ||
          (remainingPages.length && new Set(features.map(f => f.properties.id)).size !== total)
        )) {
          throw new Error('Dữ liệu thay đổi trong khi tải. Vui lòng thử lại.');
        }
        setPoisData({
          type: 'FeatureCollection',
          features,
          meta: { total, returned: total },
        });
        clearSourceError('pois');
      } catch (err) {
        if (!active) return;
        setPoisData(null);
        setSourceError('pois', `Không thể tải dữ liệu POI: ${err instanceof Error ? err.message : String(err)}`);
      }
    })();
    return () => {
      active = false;
    };
  }, [clearSourceError, selectedPoiCategories, selectedWardCode, setSourceError]);

  // 3. Fetch filtered Companies
  useEffect(() => {
    let active = true;
    setCompaniesData(null);
    clearSourceError('companies');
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
          Math.ceil((firstPage.meta?.total ?? firstPage.features.length) / (firstPage.meta?.page_size || params.page_size));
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
    setSelectedMapPlace((current) => current?.kind === 'competitor' ? null : current);
    api
      .getCompetitors(businessType, selectedWardCode || undefined, competitionLevel)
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
  }, [analysisMode, businessType, clearSourceError, competitionLevel, rightOpen, rightTab, selectedWardCode, setSourceError]);

  // 7. Radius analysis when center, radius, business type, or tourism scenario changes
  useEffect(() => {
    if (!isSingleRadiusActive || !radiusCenter) {
      setRadiusLoading(false);
      return;
    }
    let active = true;
    const controller = new AbortController();
    const reqParamsKey = currentRadiusParamsKey;
    setRadiusLoading(true);
    setRadiusResult(null);
    radiusResultParamsKeyRef.current = null;
    const radiusRequest = travelMode !== 'radius'
      ? api.getRadiusAnalysis(
        radiusCenter.lat,
        radiusCenter.lon,
        radiusM,
        businessType,
        controller.signal,
        undefined,
        travelMode,
        travelMinutes,
      )
      : api.getRadiusAnalysis(
        radiusCenter.lat,
        radiusCenter.lon,
        radiusM,
        businessType,
        controller.signal,
      );
    radiusRequest
      .then((res) => {
        if (active && !controller.signal.aborted) {
          radiusResultParamsKeyRef.current = reqParamsKey;
          setRadiusResult(res);
          clearSourceError('radius');
        }
      })
      .catch((err) => {
        if (active && !controller.signal.aborted && !isAbortError(err)) {
          radiusResultParamsKeyRef.current = null;
          setRadiusResult(null);
          setSelectedMapPlace((current) => (current?.id.startsWith('survey-') ? null : current));
          setSourceError('radius', `Không thể khảo sát bán kính: ${err instanceof Error ? err.message : String(err)}`);
        }
      })
      .finally(() => {
        if (active && !controller.signal.aborted) setRadiusLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [businessType, clearSourceError, currentRadiusParamsKey, isSingleRadiusActive, radiusCenter, radiusM, setSourceError, travelMinutes, travelMode]);

  const radiusPlacesParamsKey = `${radiusCenter?.lat ?? ''}|${radiusCenter?.lon ?? ''}|${currentRadiusParamsKey}|${analysisMode}|${siteComparisonMode}`;
  const previousRadiusPlacesParamsKeyRef = useRef(radiusPlacesParamsKey);
  // Fetch the selected survey place group, clearing old markers before any request.
  useEffect(() => {
    if (previousRadiusPlacesParamsKeyRef.current !== radiusPlacesParamsKey) {
      previousRadiusPlacesParamsKeyRef.current = radiusPlacesParamsKey;
      if (radiusPlaceGroup) {
        setRadiusPlaceGroup(null);
        setRadiusPlacesData(null);
        setRadiusPlacesDataKey(null);
        setSelectedMapPlace(null);
      }
      setRadiusPlacesLoading(false);
      setRadiusPlacesError(null);
      return;
    }
    previousRadiusPlacesParamsKeyRef.current = radiusPlacesParamsKey;
    if (!radiusPlaceGroup || !isSingleRadiusActive || !radiusCenter) {
      setRadiusPlacesData(null);
      setRadiusPlacesDataKey(null);
      setRadiusPlacesLoading(false);
      setRadiusPlacesError(null);
      return;
    }
    let active = true;
    const controller = new AbortController();
    setRadiusPlacesData(null);
    setRadiusPlacesDataKey(null);
    setRadiusPlacesError(null);
    setRadiusPlacesLoading(true);
    if (radiusPlaceGroup === 'competitors') setSelectedMapPlace((current) => current?.kind === 'competitor' ? null : current);
    api.getRadiusPlaces(
      radiusCenter.lat,
      radiusCenter.lon,
      radiusM,
      radiusPlaceGroup,
      businessType,
      controller.signal,
      travelMode,
      effectiveTravelMinutes ?? undefined,
      competitionLevel,
    ).then((data) => {
      if (active && !controller.signal.aborted) {
        setRadiusPlacesData(data);
        setRadiusPlacesDataKey(`${radiusPlacesParamsKey}|${radiusPlaceGroup}`);
      }
    }).catch((err) => {
      if (active && !controller.signal.aborted && !isAbortError(err)) {
        setRadiusPlacesData(null);
        setRadiusPlacesDataKey(null);
        setRadiusPlacesError(err instanceof Error ? err.message : String(err));
      }
    }).finally(() => {
      if (active && !controller.signal.aborted) setRadiusPlacesLoading(false);
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [analysisMode, businessType, competitionLevel, effectiveTravelMinutes, isSingleRadiusActive, radiusCenter, radiusM, radiusPlaceGroup, radiusPlacesParamsKey, siteComparisonMode, travelMode]);

  const visibleRadiusPlacesData = radiusPlaceGroup
    && radiusPlacesDataKey === `${radiusPlacesParamsKey}|${radiusPlaceGroup}`
    ? radiusPlacesData
    : null;

  // 7b. Keep open survey Street View card fresh or close it when leaving single-site survey
  useEffect(() => {
    if (!selectedMapPlace?.id.startsWith('survey-')) return;
    if (analysisMode !== 'radius' || siteComparisonMode || !radiusCenter) {
      setSelectedMapPlace(null);
      return;
    }
    const expectedId = `survey-${radiusCenter.lat.toFixed(5)}-${radiusCenter.lon.toFixed(5)}`;
    if (selectedMapPlace.id !== expectedId) {
      setSelectedMapPlace(null);
      return;
    }
    if (!radiusResult) {
      if (!radiusLoading) {
        setSelectedMapPlace(null);
        return;
      }
      const pendingName = premises.address?.trim() || 'Điểm khảo sát';
      const pendingWardName = undefined;
      const pendingCategoryLabel = 'Đang cập nhật...';
      const pendingNote = undefined;
      if (
        selectedMapPlace.name === pendingName
        && selectedMapPlace.wardName === pendingWardName
        && selectedMapPlace.categoryLabel === pendingCategoryLabel
        && selectedMapPlace.note === pendingNote
      ) {
        return;
      }
      setSelectedMapPlace((current) => {
        if (!current || current.id !== expectedId) return current;
        if (
          current.name === pendingName
          && current.wardName === pendingWardName
          && current.categoryLabel === pendingCategoryLabel
          && current.note === pendingNote
        ) {
          return current;
        }
        return {
          ...current,
          name: pendingName,
          wardName: pendingWardName,
          categoryLabel: pendingCategoryLabel,
          note: pendingNote,
        };
      });
      return;
    }
    const nextName =
      premises.address?.trim()
      || radiusResult.road_context?.nearest_road_name
      || radiusResult.center_ward_name
      || 'Điểm khảo sát';
    const nextWardName = radiusResult.center_ward_name;
    const nextCategoryLabel = radiusResult.road_context?.road_class_vi || 'Điểm khảo sát';
    const nextNote = radiusResult.location_dna?.length ? radiusResult.location_dna.join(' · ') : undefined;
    if (
      selectedMapPlace.name === nextName
      && selectedMapPlace.wardName === nextWardName
      && selectedMapPlace.categoryLabel === nextCategoryLabel
      && selectedMapPlace.note === nextNote
    ) {
      return;
    }
    setSelectedMapPlace((current) => {
      if (!current || current.id !== expectedId) return current;
      if (
        current.name === nextName
        && current.wardName === nextWardName
        && current.categoryLabel === nextCategoryLabel
        && current.note === nextNote
      ) {
        return current;
      }
      return {
        ...current,
        name: nextName,
        wardName: nextWardName,
        categoryLabel: nextCategoryLabel,
        note: nextNote,
      };
    });
  }, [analysisMode, premises.address, radiusCenter, radiusLoading, radiusResult, selectedMapPlace, siteComparisonMode]);

  // 8. Market Potential Score whenever Potential mode is active (keeps map choropleth in sync on mobile/collapsed panel too)
  useEffect(() => {
    if (analysisMode !== 'potential' || radarEnabled) {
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
  }, [analysisMode, businessType, clearSourceError, potentialWeights, radarEnabled, rightOpen, rightTab, setSourceError]);

  // 8b. Hue Tourism overview whenever Tourism mode/tab is active
  useEffect(() => {
    const isTourismVisible = analysisMode === 'tourism' || (rightOpen && rightTab === 'tourism');
    if (!isTourismVisible || typeof api.getTourismOverview !== 'function') return;
    let active = true;
    setTourismLoading(true);
    const timer = setTimeout(() => {
      api
        .getTourismOverview()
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
  ]);

  useEffect(() => {
    const paramsKey = currentRadiusParamsKey;
    if (comparisonParamsKeyRef.current !== paramsKey) {
      abortAllComparisonControllers();
      comparisonGenerationRef.current += 1;
      comparisonParamsKeyRef.current = paramsKey;
      inFlightComparisonKeysRef.current.clear();
      completedComparisonKeysRef.current.clear();
      latestSiteRequestSeqRef.current.clear();
      setComparisonData({});
    }

    if (!isSiteComparisonActive || comparisonSites.length === 0) return;

    const sitesToFetch = comparisonSites.filter((site) => {
      const cacheKey = `${site.id}|${paramsKey}`;
      return (
        !inFlightComparisonKeysRef.current.has(cacheKey)
        && !completedComparisonKeysRef.current.has(cacheKey)
      );
    });
    if (sitesToFetch.length === 0) return;

    const batchGeneration = comparisonGenerationRef.current;

    sitesToFetch.forEach((site) => {
      inFlightComparisonKeysRef.current.add(`${site.id}|${paramsKey}`);
    });

    setComparisonData((current) => ({
      ...current,
      ...Object.fromEntries(
        sitesToFetch.map((site) => [site.id, { ...current[site.id], loading: true, error: undefined }]),
      ),
    }));

    sitesToFetch.forEach((site) => {
      const cacheKey = `${site.id}|${paramsKey}`;
      const reqSeq = ++comparisonRequestSeqRef.current;
      latestSiteRequestSeqRef.current.set(site.id, reqSeq);
      const existingController = comparisonControllersRef.current.get(site.id);
      if (existingController) existingController.abort();
      const controller = new AbortController();
      comparisonControllersRef.current.set(site.id, controller);
      const siteRequest = travelMode !== 'radius'
        ? api.getRadiusAnalysis(
          site.lat,
          site.lon,
          radiusM,
          businessType,
          controller.signal,
          undefined,
          travelMode,
          travelMinutes,
        )
        : api.getRadiusAnalysis(
          site.lat,
          site.lon,
          radiusM,
          businessType,
          controller.signal,
        );
      siteRequest
        .then((result) => {
          if (comparisonControllersRef.current.get(site.id) === controller) {
            comparisonControllersRef.current.delete(site.id);
          }
          if (comparisonGenerationRef.current === batchGeneration) {
            inFlightComparisonKeysRef.current.delete(cacheKey);
          }
          if (
            controller.signal.aborted
            || !isMountedRef.current
            || comparisonGenerationRef.current !== batchGeneration
            || latestSiteRequestSeqRef.current.get(site.id) !== reqSeq
            || !activeSiteIdsRef.current.has(site.id)
          ) {
            return;
          }
          completedComparisonKeysRef.current.add(cacheKey);
          setComparisonData((current) => ({
            ...current,
            [site.id]: { result, loading: false, paramsKey },
          }));
        })
        .catch((err) => {
          if (comparisonControllersRef.current.get(site.id) === controller) {
            comparisonControllersRef.current.delete(site.id);
          }
          if (comparisonGenerationRef.current === batchGeneration) {
            inFlightComparisonKeysRef.current.delete(cacheKey);
          }
          if (
            controller.signal.aborted
            || isAbortError(err)
            || !isMountedRef.current
            || comparisonGenerationRef.current !== batchGeneration
            || latestSiteRequestSeqRef.current.get(site.id) !== reqSeq
            || !activeSiteIdsRef.current.has(site.id)
          ) {
            return;
          }
          setComparisonData((current) => ({
            ...current,
            [site.id]: { loading: false, error: err instanceof Error ? err.message : String(err), paramsKey },
          }));
        });
    });
  }, [abortAllComparisonControllers, businessType, comparisonRetryNonce, comparisonSites, currentRadiusParamsKey, isSiteComparisonActive, radiusM, travelMinutes, travelMode]);

  const overlapSitesKey = useMemo(
    () => comparisonSites.map((s) => `${s.id}:${s.label}:${s.lat.toFixed(6)},${s.lon.toFixed(6)}`).join('|'),
    [comparisonSites],
  );
  const allComparisonSitesReady = comparisonSites.length >= 2
    && comparisonSites.every(
      (s) => Boolean(comparisonData[s.id]?.result) && comparisonData[s.id]?.paramsKey === currentRadiusParamsKey,
    );

  useEffect(() => {
    setOverlapData(null);
    setOverlapError(null);
    if (!isSiteComparisonActive || !allComparisonSitesReady) {
      setOverlapLoading(false);
      return;
    }
    const controller = new AbortController();
    setOverlapLoading(true);
    api.compareOverlap(
      {
        sites: comparisonSitesRef.current.map((s) => ({ label: s.label, lat: s.lat, lon: s.lon })),
        radius_m: radiusM,
        travel_mode: travelMode,
        ...(effectiveTravelMinutes !== null ? { travel_minutes: effectiveTravelMinutes } : {}),
      },
      controller.signal,
    )
      .then((res) => {
        if (!controller.signal.aborted && isMountedRef.current) {
          setOverlapError(null);
          setOverlapData(res);
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted && !isAbortError(err) && isMountedRef.current) {
          setOverlapData(null);
          setOverlapError(
            err instanceof Error && err.message ? err.message : 'Không thể tính độ trùng vùng khách.',
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted && isMountedRef.current) {
          setOverlapLoading(false);
        }
      });
    return () => {
      controller.abort();
    };
  }, [
    allComparisonSitesReady,
    effectiveTravelMinutes,
    isSiteComparisonActive,
    overlapRetryNonce,
    overlapSitesKey,
    radiusM,
    travelMode,
  ]);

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
    if (!selectedPoiCategories.includes(cat)) setLayers((prev) => ({ ...prev, pois: true }));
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
    if (mode !== analysisMode) setCompetitionLevel('direct');
    restoreRightAfterLeftRef.current = false;
    setSiteComparisonMode(false);
    setComparisonNotice(null);
    setSelectedMapPlace(null);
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
    const canReuseResult = Boolean(
      radiusResult && !radiusLoading && radiusResultParamsKeyRef.current === currentRadiusParamsKey,
    );
    const effectiveResult = radiusResult;

    const isSamePoint = (site: { lat: number; lon: number }) =>
      Math.abs(site.lat - radiusCenter.lat) < 1e-6 && Math.abs(site.lon - radiusCenter.lon) < 1e-6;
    const existing = comparisonSites.find(isSamePoint);
    if (existing) {
      setComparisonSites((current) =>
        current.map((site) => (
          site.id === existing.id
            ? { ...site, premises, ...(overridesArg ? { overrides: overridesArg } : { overrides: undefined }) }
            : site
        )),
      );
      if (canReuseResult && effectiveResult) {
        const paramsChanged = comparisonParamsKeyRef.current !== currentRadiusParamsKey;
        if (paramsChanged) {
          abortAllComparisonControllers();
          comparisonGenerationRef.current += 1;
          comparisonParamsKeyRef.current = currentRadiusParamsKey;
          inFlightComparisonKeysRef.current.clear();
          completedComparisonKeysRef.current.clear();
          latestSiteRequestSeqRef.current.clear();
        }
        completedComparisonKeysRef.current.add(`${existing.id}|${currentRadiusParamsKey}`);
        setComparisonData((current) => ({
          ...(paramsChanged ? {} : current),
          [existing.id]: { result: effectiveResult, loading: false, paramsKey: currentRadiusParamsKey },
        }));
      }
    } else {
      const id = `site-${comparisonSiteCounterRef.current++}`;
      const newSite = {
        id,
        label: String.fromCharCode(65 + Math.min(comparisonSites.length, 2)),
        lat: radiusCenter.lat,
        lon: radiusCenter.lon,
        premises,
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
          const ctrl = comparisonControllersRef.current.get(replacedId);
          if (ctrl) {
            ctrl.abort();
            comparisonControllersRef.current.delete(replacedId);
          }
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
      if (canReuseResult && effectiveResult && (comparisonSites.length < 3 || replaceLastWhenFull)) {
        const paramsChanged = comparisonParamsKeyRef.current !== currentRadiusParamsKey;
        if (paramsChanged) {
          abortAllComparisonControllers();
          comparisonGenerationRef.current += 1;
          comparisonParamsKeyRef.current = currentRadiusParamsKey;
          inFlightComparisonKeysRef.current.clear();
          completedComparisonKeysRef.current.clear();
          latestSiteRequestSeqRef.current.clear();
        }
        completedComparisonKeysRef.current.add(`${id}|${currentRadiusParamsKey}`);
        setComparisonData((current) => ({
          ...(paramsChanged ? {} : current),
          [id]: { result: effectiveResult, loading: false, paramsKey: currentRadiusParamsKey },
        }));
      }
    }
    setSelectedMapPlace((current) => (current?.id.startsWith('survey-') ? null : current));
    setComparisonNotice(null);
    setSiteComparisonMode(true);
    setAnalysisMode('radius');
    setRightTab('analysis');
    setRightOpen(true);
    if (isCompactViewport) setLeftOpen(false);
  };

  const handleStartSiteComparison = () => {
    setSelectedMapPlace((current) => (current?.id.startsWith('survey-') ? null : current));
    setComparisonNotice(null);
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
    setSelectedMapPlace((current) => (current?.id.startsWith('survey-') ? null : current));
    if (isSingleRadiusActive) {
      const saved = comparisonSites.find(s => Math.abs(s.lat - lat) < 1e-6 && Math.abs(s.lon - lon) < 1e-6);
      setPremises(saved?.premises ?? {});
      setFinanceOverrides(saved?.overrides ?? {});
      setAtCentroid(false);
      setRadiusCenter({ lat, lon });
      return;
    }
    if (!isSiteComparisonActive) return;
    const duplicate = comparisonSites.find(
      (s) => Math.abs(s.lat - lat) < 1e-6 && Math.abs(s.lon - lon) < 1e-6,
    );
    if (duplicate) {
      setComparisonNotice(`Vị trí này đã có trong so sánh (Điểm ${duplicate.label})`);
      return;
    }
    setComparisonNotice(null);
    if (comparisonSites.length >= 3) return;
    const id = `site-${comparisonSiteCounterRef.current++}`;
    setComparisonSites((current) => current.length >= 3
      ? current
      : [...current, { id, label: String.fromCharCode(65 + current.length), lat, lon }]);
  };

  const handleRemoveComparisonSite = (id: string) => {
    setComparisonNotice(null);
    const ctrl = comparisonControllersRef.current.get(id);
    if (ctrl) {
      ctrl.abort();
      comparisonControllersRef.current.delete(id);
    }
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
    const ctrl = comparisonControllersRef.current.get(id);
    if (ctrl) {
      ctrl.abort();
      comparisonControllersRef.current.delete(id);
    }
    const cacheKey = `${id}|${comparisonParamsKeyRef.current}`;
    inFlightComparisonKeysRef.current.delete(cacheKey);
    completedComparisonKeysRef.current.delete(cacheKey);
    setComparisonRetryNonce((n) => n + 1);
  };

  const handleClearComparisonSites = () => {
    abortAllComparisonControllers();
    comparisonGenerationRef.current += 1;
    inFlightComparisonKeysRef.current.clear();
    completedComparisonKeysRef.current.clear();
    latestSiteRequestSeqRef.current.clear();
    setComparisonSites([]);
    setComparisonData({});
    setComparisonNotice(null);
  };

  const handleChangeBusinessType = (nextType: string) => {
    if (nextType !== businessType || (nextType === 'restaurant' && competitionLevel === 'indirect')) {
      setCompetitionLevel('direct');
    }
    if (nextType !== businessType) {
      setPotentialResult(null);
    }
    setBusinessType(nextType);
    hasCustomWeightsRef.current = false;
    setPotentialWeights(getDefaultWeightsForBusinessType(nextType, businessPresets));
  };

  const handleChangeCompetitionLevel = (level: CompetitionLevel) => {
    setCompetitionLevel(businessType === 'restaurant' && level === 'indirect' ? 'direct' : level);
  };

  const handleChangePotentialWeight = (k: string, v: number) => {
    hasCustomWeightsRef.current = true;
    setPotentialWeights((prev) => ({ ...prev, [k]: v }));
  };

  const handleResetPotentialWeights = () => {
    hasCustomWeightsRef.current = false;
    setPotentialWeights(getDefaultWeightsForBusinessType(businessType, businessPresets));
  };

  const closeLeftPanel = () => {
    setLeftOpen(false);
    if (isCompactViewport && restoreRightAfterLeftRef.current) {
      restoreRightAfterLeftRef.current = false;
      setRightOpen(true);
    }
  };

  const handleToggleLeft = () => {
    if (!leftOpen) {
      if (isCompactViewport) {
        restoreRightAfterLeftRef.current = rightOpen;
        setRightOpen(false);
      }
      setLeftOpen(true);
      return;
    }
    closeLeftPanel();
  };

  const handleToggleRight = () => {
    restoreRightAfterLeftRef.current = false;
    if (isCompactViewport) setLeftOpen(false);
    setRightOpen((current) => !current);
  };

  const focusRadarWard = (code: string, lat?: number, lon?: number) => {
    setSelectedMapPlace(null);
    setRadarPoint(inRadar && lat != null && lon != null ? { code, lat, lon } : null);
    setSelectedWardCode(code);
    if (!inRadar) return;
    setRightOpen(true);
    if (isCompactViewport) setLeftOpen(false);
    if (code && !radar.pins.some(r => r.ward_code === code)) {
      radar.setConfig(prev => ({ ...prev, site: true }));
    }
  };

  const handleSelectSearchResult = (item: SearchResultItem) => {
    if (item.type === 'ward') {
      setFlyToTarget({ lon: item.lon, lat: item.lat, zoom: 12.5, ts: Date.now() });
      if (item.ward_code) {
        focusRadarWard(item.ward_code);
      }
      return;
    }

    setFlyToTarget({ lon: item.lon, lat: item.lat, zoom: 16, ts: Date.now() });
    if (item.type === 'poi') {
      setLayers((prev) => (prev.pois ? prev : { ...prev, pois: true }));
      const matched = poisData?.features.find((f) => String(f.properties.id) === String(item.id))?.properties;
      const subtitleCategory = item.subtitle
        ? item.subtitle
            .split(/[•·]/)
            .map((part) => part.trim())
            .find((part) => part && !/^tên gọi khác:/i.test(part) && part !== item.ward_name)
        : undefined;
      setSelectedMapPlace({
        id: String(matched?.id || item.id),
        kind: 'poi',
        sourceRef: item.source_ref || matched?.source_ref || undefined,
        name: matched?.name || item.name,
        category: matched?.category || item.category || undefined,
        categoryLabel: matched?.category_vi || subtitleCategory || item.category || undefined,
        subcategory: matched?.subcategory || undefined,
        address: matched?.address || item.address || undefined,
        phone: matched?.phone || undefined,
        website: matched?.website || undefined,
        openingHours: matched?.opening_hours || undefined,
        wardName: matched?.ward_name || item.ward_name || undefined,
        source: item.source || matched?.source || undefined,
        lat: item.lat,
        lon: item.lon,
      });
      return;
    }

    if (item.type === 'company') {
      setLayers((prev) => (prev.companies ? prev : { ...prev, companies: true }));
      const matched = companiesData?.features.find((f) => String(f.properties.id) === String(item.id))?.properties;
      setSelectedMapPlace({
        id: String(matched?.id || item.id),
        kind: 'company',
        name: matched?.name || item.name,
        industry: matched?.industry || item.industry || undefined,
        address: matched?.address || item.address || undefined,
        phone: matched?.phone || undefined,
        website: matched?.website || undefined,
        status: matched?.status || undefined,
        taxCode: matched?.tax_code || undefined,
        wardName: matched?.ward_name || item.ward_name || undefined,
        source: item.source || matched?.source || undefined,
        lat: item.lat,
        lon: item.lon,
      });
      return;
    }

    if (item.ward_code) {
      focusRadarWard(item.ward_code, item.lat, item.lon);
    }
  };

  const handleSelectWard = (wardCode: string, lon?: number, lat?: number) => {
    setSelectedMapPlace(null);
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
    setSelectedMapPlace((current) => (current?.id.startsWith('survey-') ? null : current));
    setSelectedWardCode(wardCode);
    setSiteComparisonMode(false);
    setAnalysisMode('radius');
    setRightTab('analysis');
    setRightOpen(true);
    if (isCompactViewport) setLeftOpen(false);

    setPremises({});
    const point = inRadar && radar.config.site && radarPoint?.code === wardCode ? radarPoint : null;
    setAtCentroid(!point);
    setFinanceOverrides({});
    if (point) {
      setRadiusCenter({ lat: point.lat, lon: point.lon });
      setFlyToTarget({ lat: point.lat, lon: point.lon, zoom: 14.5, ts: Date.now() });
      return;
    }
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

  const handleOpenSurveyStreetView = useCallback(() => {
    if (!radiusCenter) return;
    setSelectedMapPlace({
      id: `survey-${radiusCenter.lat.toFixed(5)}-${radiusCenter.lon.toFixed(5)}`,
      kind: 'poi',
      name:
        premises.address?.trim()
        || radiusResult?.road_context?.nearest_road_name
        || radiusResult?.center_ward_name
        || 'Điểm khảo sát',
      wardName: radiusResult?.center_ward_name,
      categoryLabel: radiusResult?.road_context?.road_class_vi || 'Điểm khảo sát',
      note: radiusResult?.location_dna?.length ? radiusResult.location_dna.join(' · ') : undefined,
      lat: radiusCenter.lat,
      lon: radiusCenter.lon,
      source: 'Tọa độ khảo sát',
    });
  }, [premises.address, radiusCenter, radiusResult]);

  return (
    <div className="h-dvh w-screen flex flex-col overflow-hidden bg-slate-50">
      <Header
        analysisMode={analysisMode}
        onChangeMode={mode => {
          if (mode === 'potential') {
            setRadarEnabled(true);
            radar.setConfig({site: false});
            setSelectedWardCode('');
            setRadarPoint(null);
          }
          handleChangeMode(mode);
        }}
        onSelectSearchResult={handleSelectSearchResult}
        leftOpen={leftOpen}
        onToggleLeft={handleToggleLeft}
        hasActiveFilter={Boolean(selectedWardCode) || selectedPoiCategories.length > 0 || Boolean(selectedIndustry)}
        rightOpen={rightOpen}
        onToggleRight={handleToggleRight}
        onResetExtent={() => {
          setSelectedMapPlace(null);
          setResetExtentSignal((n) => n + 1);
        }}
      />

      {errorBanner && (
        <div className="bg-rose-600 text-white text-xs px-4 py-1.5 flex items-center justify-between">
          <span>{errorBanner}</span>
          <button onClick={() => setErrorsBySource({})} className="underline ml-3 shrink-0">
            Đóng
          </button>
        </div>
      )}

      <div className="relative flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        {isCompactViewport && leftOpen && (
          <button
            type="button"
            aria-label="Đóng bảng bên"
            onClick={closeLeftPanel}
            className="absolute inset-0 z-30 bg-slate-950/30"
          />
        )}

        {leftOpen && (
          <div className={isCompactViewport
            ? 'absolute bottom-0 left-0 top-0 z-40 w-[86vw] max-w-[320px] shadow-2xl'
            : 'absolute bottom-3 left-3 top-3 z-30 w-[290px] rounded-xl overflow-hidden shadow-xl border border-slate-200'}>
            <Suspense fallback={<div className="h-full w-full bg-white" />}>
              <LeftSidebar
                basemapId={basemapId}
                onChangeBasemap={setBasemapId}
                usingBackupBasemap={usingBackupBasemap}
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
                onSelectIndustry={(industry) => {
                  setSelectedIndustry(industry);
                  if (industry) setLayers((prev) => ({ ...prev, companies: true }));
                }}
                onResetFilters={handleResetFilters}
                onClose={closeLeftPanel}
                counts={{
                  wards: provinceStats?.kpis?.ward_count || 40,
                  roads: provinceStats?.kpis?.total_roads || 0,
                  pois: poisData?.features.length ?? null,
                  companies: companiesData?.features.length ?? null,
                }}
              />
            </Suspense>
          </div>
        )}

        <div className="relative flex-1 min-w-0 min-h-0 flex">
          <Suspense fallback={<div className="h-full min-w-0 flex-1 bg-slate-100" />}>
            <WeMapCanvas
              basemapId={basemapId}
              onChangeBasemap={setBasemapId}
              onUsingBackupBasemapChange={setUsingBackupBasemap}
              recommendations={inRadar ? (radar.config.site ? undefined : radar.pins) : suggestions.topThreeRankings}
              sitePoint={inRadar && radar.config.site && radarPoint?.code === selectedWardCode ? radarPoint : null}
              onSelectRecommendation={(code) => {
                handleSelectWard(code);
                setRightOpen(true);
                if (isCompactViewport) setLeftOpen(false);
              }}
              layers={layers}
              layerOpacity={layerOpacity}
              populationMetric={populationMetric}
              enabledRoadClasses={enabledRoadClasses}
              analysisMode={analysisMode}
              travelMode={travelMode}
              provinceData={provinceData}
              wardsData={wardsData}
              roadsData={roadsData}
              poisData={poisData}
              companiesData={companiesData}
              competitorsData={competitorData?.geojson || null}
              potentialData={inRadar ? radarMap : potentialMapData}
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
              radiusPlaceGroup={isSingleRadiusActive ? radiusPlaceGroup : null}
              competitionLevel={competitionLevel}
              radiusPlacesData={isSingleRadiusActive ? visibleRadiusPlacesData : null}
              comparisonSites={comparisonSitesData}
              siteComparisonMode={isSiteComparisonActive}
              radiusPickActive={isRadiusPickActive}
              hideLegend={Boolean(selectedMapPlace) || (isCompactViewport && rightOpen)}
              selectedWardCode={selectedWardCode}
              selectedPlace={selectedMapPlace}
              onSelectWard={focusRadarWard}
              onSelectPlace={setSelectedMapPlace}
              onPickRadiusCenter={handlePickRadiusCenter}
              onViewportChange={handleViewportChange}
              flyToTarget={flyToTarget}
              resetExtentSignal={resetExtentSignal}
            />
          </Suspense>

          {selectedMapPlace && (
            <div
              className={
                isCompactViewport
                  ? 'fixed inset-x-3 bottom-3 z-50 flex justify-center pointer-events-none'
                  : `absolute z-40 bottom-3 ${
                      leftOpen ? 'left-[315px]' : 'left-3'
                    } max-h-[calc(100%-24px)] overflow-y-auto`
              }
            >
              <div
                className={
                  isCompactViewport
                    ? 'pointer-events-auto max-h-[calc(100dvh-132px)] overflow-y-auto rounded-2xl'
                    : undefined
                }
              >
                <Suspense fallback={<div className="h-24 w-[320px] rounded-2xl bg-white shadow-xl" />}>
                  <PlaceDetailsCard
                    place={selectedMapPlace}
                    onClose={() => setSelectedMapPlace(null)}
                    onShowSatellite={() => setBasemapId('satellite')}
                  />
                </Suspense>
              </div>
            </div>
          )}
        </div>

        {rightOpen && (
          <div className={isCompactViewport
            ? 'relative z-20 h-[min(50dvh,480px,60%)] shrink-0 overflow-hidden border-t border-slate-200'
            : 'relative z-20 h-full shrink-0'}>
            <Suspense fallback={<div className="h-full w-full bg-white" />}>
              <RightAnalytics
                premises={premises}
                onChangePremises={setPremises}
                atCentroid={atCentroid}
                onToggleRadar={() => {
                  setRadarEnabled(prev => !prev);
                  setSelectedWardCode('');
                }}
                onSelectRadarTab={(tab) => {
                  if (tab === 'sector') {
                    setRadarEnabled(false);
                    setSelectedWardCode('');
                    return;
                  }
                  setRadarEnabled(true);
                  setSelectedWardCode('');
                  radar.setConfig({ site: tab === 'site' });
                }}
                radarPanel={inRadar ? (
                  <OpportunityRadar
                    radar={radar}
                    sector={() => { setRadarEnabled(false); setSelectedWardCode(''); }}
                    selected={selectedWardCode}
                    exactPoint={radarPoint?.code === selectedWardCode}
                    select={code => {
                      setRadarPoint(null);
                      if (code) handleSelectWard(code);
                      else setSelectedWardCode('');
                    }}
                    survey={row => {
                      handleChangeBusinessType(row.business);
                      handleSurveyWardLocation(row.ward_code);
                    }}
                    competitors={row => {
                      handleChangeBusinessType(row.business);
                      handleInspectWardCompetitors(row.ward_code);
                    }}
                  />
                ) : null}
                suggestions={suggestions}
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
                  setComparisonNotice(null);
                  handleChangeMode(mode);
                }}
                tourismData={tourismOverview}
                tourismLoading={tourismLoading}
                provinceStats={provinceStats}
                wardStats={wardStats}
                selectedWardCode={selectedWardCode}
                selectedWardName={selectedWardName}
                onClearSelectedWard={() => setSelectedWardCode('')}
                onSelectWardFromTable={handleSelectWard}
                onInspectWardCompetitors={handleInspectWardCompetitors}
                onSurveyWardLocation={handleSurveyWardLocation}
                businessType={businessType}
                onChangeBusinessType={handleChangeBusinessType}
                competitorData={competitorData}
                competitionLevel={competitionLevel}
                onChangeCompetitionLevel={handleChangeCompetitionLevel}
                radiusM={radiusM}
                onChangeRadiusM={setRadiusM}
                travelMode={travelMode}
                travelMinutes={travelMinutes}
                onChangeTravelMode={setTravelMode}
                onChangeTravelMinutes={setTravelMinutes}
                radiusCenter={radiusCenter}
                radiusResult={radiusResult}
                radiusLoading={radiusLoading}
                radiusPlaceGroup={radiusPlaceGroup}
                radiusPlacesData={visibleRadiusPlacesData}
                radiusPlacesLoading={radiusPlacesLoading}
                radiusPlacesError={radiusPlacesError}
                onToggleRadiusPlaceGroup={(group) => {
                  setSelectedMapPlace(null);
                  setRadiusPlacesData(null);
                  setRadiusPlacesDataKey(null);
                  setRadiusPlaceGroup((current) => current === group ? null : group);
                }}
                financeOverrides={financeOverrides}
                onChangeFinanceOverrides={setFinanceOverrides}
                siteComparisonMode={siteComparisonMode}
                comparisonSites={comparisonSites}
                comparisonData={comparisonData}
                comparisonNotice={comparisonNotice}
                overlapData={overlapData}
                overlapLoading={overlapLoading}
                overlapError={overlapError}
                onRetryOverlap={() => setOverlapRetryNonce((n) => n + 1)}
                onOpenSurveyStreetView={handleOpenSurveyStreetView}
                onSelectCompetitorPlace={(c: RadiusCompetitorItem) => {
                  setFlyToTarget({ lon: c.lon, lat: c.lat, zoom: 16, ts: Date.now() });
                  setSelectedMapPlace({
                    id: c.id,
                    kind: 'competitor',
                    name: c.name,
                    categoryLabel: c.type,
                    address: c.address || undefined,
                    wardName: c.ward_name || undefined,
                    lat: c.lat,
                    lon: c.lon,
                    source: c.source || undefined,
                    sourceRef: c.source_ref || undefined,
                  });
                }}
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
