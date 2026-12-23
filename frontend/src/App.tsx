import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Header } from './components/Header';
import { api } from './services/api';
import type {
  AnalysisMode,
  FilterOptions,
  GeoJSONFeatureCollection,
  LayerVisibility,
  WardProperties,
  PopulationMetric,
  SearchResultItem,
} from './types/gis';
import type { ComparisonSite } from './components/SiteComparison';
import { BASEMAP_OPTIONS, ROAD_CLASSES } from './utils/wemapStyles';
import { attachPotentialScores } from './utils/marketPotential';

const LeftSidebar = lazy(() =>
  import('./components/LeftSidebar').then((module) => ({ default: module.LeftSidebar })),
);
const RightAnalytics = lazy(() =>
  import('./components/RightAnalytics').then((module) => ({ default: module.RightAnalytics })),
);
const WeMapCanvas = lazy(() =>
  import('./components/WeMapCanvas').then((module) => ({ default: module.WeMapCanvas })),
);

export function App() {
  const [leftOpen, setLeftOpen] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 1024 : true));
  const [rightOpen, setRightOpen] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 1180 : true));
  const [isMobileViewport, setIsMobileViewport] = useState(
    () => (typeof window !== 'undefined' ? window.matchMedia('(max-width: 639px)').matches : false),
  );
  const [rightTab, setRightTab] = useState<'stats' | 'analysis' | 'rankings'>('stats');
  const [analysisMode, setAnalysisMode] = useState<AnalysisMode>('explore');
  const [basemapId, setBasemapId] = useState(BASEMAP_OPTIONS[0].id);

  // 6 mandatory layers toggle state
  const [layers, setLayers] = useState<LayerVisibility>({
    province: true,
    wards: true,
    roads: false,
    pois: true,
    population: true,
    companies: true,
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
  const [businessType, setBusinessType] = useState('cafe');
  const [competitorData, setCompetitorData] = useState<any>(null);
  const [radiusM, setRadiusM] = useState(1000);
  const [radiusCenter, setRadiusCenter] = useState<{ lat: number; lon: number } | null>(null);
  const [radiusResult, setRadiusResult] = useState<any>(null);
  const [radiusLoading, setRadiusLoading] = useState(false);

  const [potentialWeights, setPotentialWeights] = useState({
    w_pop_density: 30,
    w_poi_density: 25,
    w_low_competition: 20,
    w_road_access: 15,
    w_business_activity: 10,
  });
  const [potentialResult, setPotentialResult] = useState<any>(null);
  const [siteComparisonMode, setSiteComparisonMode] = useState(false);
  const [comparisonSites, setComparisonSites] = useState<Array<{ id: string; label: string; lat: number; lon: number }>>([]);
  const [comparisonData, setComparisonData] = useState<Record<string, { result?: any; loading?: boolean; error?: string }>>({});

  const potentialMapData = useMemo(() => {
    if (!wardsData || !potentialResult?.rankings) return null;
    return attachPotentialScores(wardsData, potentialResult.rankings);
  }, [potentialResult, wardsData]);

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
  const isSiteComparisonActive = siteComparisonMode
    && rightOpen
    && rightTab === 'analysis'
    && analysisMode === 'radius';

  // Map navigation state
  const [flyToTarget, setFlyToTarget] = useState<{ lon: number; lat: number; zoom?: number; ts: number } | null>(null);
  const [resetExtentSignal, setResetExtentSignal] = useState(0);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const roadRequestIdRef = useRef(0);
  const comparisonSiteCounterRef = useRef(0);
  const viewportRef = useRef<{ bbox: string; zoom: number }>({
    bbox: '107.0,16.0,108.2,16.75',
    zoom: 10.2,
  });

  useEffect(() => {
    const mediaQuery = window.matchMedia('(max-width: 639px)');
    const updateViewport = () => {
      setIsMobileViewport(mediaQuery.matches);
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
      } catch (err: any) {
        if (active) setErrorBanner(`Không thể kết nối Backend API: ${err?.message || err}`);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!rightOpen || rightTab !== 'rankings' || (businessConcentration && dataQuality)) return;
    let active = true;
    Promise.all([api.getBusinessConcentration(), api.getDataQuality()])
      .then(([concentration, quality]) => {
        if (!active) return;
        setBusinessConcentration(concentration);
        setDataQuality(quality);
      })
      .catch((err) => {
        if (active) setErrorBanner(`Không thể tải dữ liệu xếp hạng: ${err instanceof Error ? err.message : String(err)}`);
      });
    return () => {
      active = false;
    };
  }, [businessConcentration, dataQuality, rightOpen, rightTab]);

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
        if (active) setPoisData(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [selectedWardCode, selectedPoiCategories]);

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
        if (active) setCompaniesData(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [selectedWardCode, selectedIndustry]);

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
      } catch (err) {
        if (requestId === roadRequestIdRef.current) {
          setErrorBanner(`Không thể tải lớp đường: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    },
    [layers.roads, enabledRoadClasses]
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
      return;
    }
    let active = true;
    api
      .getWardStatistics(selectedWardCode)
      .then((res) => {
        if (active) setWardStats(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [selectedWardCode]);

  // 6. Competitor analysis
  useEffect(() => {
    if (!rightOpen || rightTab !== 'analysis' || !['competitors', 'explore'].includes(analysisMode)) return;
    let active = true;
    api
      .getCompetitors(businessType, selectedWardCode || undefined)
      .then((res) => {
        if (active) setCompetitorData(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [analysisMode, businessType, rightOpen, rightTab, selectedWardCode]);

  // 7. Radius analysis when center or radius changes
  useEffect(() => {
    if (
      !rightOpen
      || rightTab !== 'analysis'
      || analysisMode !== 'radius'
      || siteComparisonMode
      || !radiusCenter
    ) return;
    let active = true;
    setRadiusLoading(true);
    api
      .getRadiusAnalysis(radiusCenter.lat, radiusCenter.lon, radiusM, businessType)
      .then((res) => {
        if (active) setRadiusResult(res);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setRadiusLoading(false);
      });
    return () => {
      active = false;
    };
  }, [analysisMode, businessType, radiusCenter, radiusM, rightOpen, rightTab, siteComparisonMode]);

  // 8. Market Potential Score only while its analysis panel is visible
  useEffect(() => {
    if (!rightOpen || rightTab !== 'analysis' || analysisMode !== 'potential') return;
    let active = true;
    const timer = setTimeout(() => {
      api
        .getMarketPotential({ business_type: businessType, ...potentialWeights })
        .then((res) => {
          if (active) setPotentialResult(res);
        })
        .catch(() => {});
    }, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [analysisMode, businessType, potentialWeights, rightOpen, rightTab]);

  useEffect(() => {
    if (!isSiteComparisonActive || comparisonSites.length < 2) return;
    let active = true;
    setComparisonData((current) => ({
      ...current,
      ...Object.fromEntries(comparisonSites.map((site) => [site.id, { ...current[site.id], loading: true, error: undefined }])),
    }));
    Promise.all(
      comparisonSites.map(async (site) => {
        try {
          const result = await api.getRadiusAnalysis(site.lat, site.lon, radiusM, businessType);
          return [site.id, { result, loading: false }] as const;
        } catch (err) {
          return [site.id, { loading: false, error: err instanceof Error ? err.message : String(err) }] as const;
        }
      }),
    ).then((entries) => {
      if (active) setComparisonData((current) => ({ ...current, ...Object.fromEntries(entries) }));
    });
    return () => {
      active = false;
    };
  }, [businessType, comparisonSites, isSiteComparisonActive, radiusM]);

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
    setRadiusCenter(null);
    setRadiusResult(null);
    setSiteComparisonMode(false);
    handleClearComparisonSites();
    setAnalysisMode('explore');
  };

  const handleChangeMode = (mode: AnalysisMode) => {
    setSiteComparisonMode(false);
    setAnalysisMode(mode);
    if (mode !== 'explore') {
      if (isMobileViewport) setLeftOpen(false);
      setRightOpen(true);
      setRightTab('analysis');
    }
  };

  const handleStartSiteComparison = () => {
    setSiteComparisonMode(true);
    setAnalysisMode('radius');
    setRightTab('analysis');
    setRightOpen(true);
    if (isMobileViewport) setLeftOpen(false);
  };

  const handlePickRadiusCenter = (lat: number, lon: number) => {
    if (!siteComparisonMode) {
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
    setComparisonSites((current) => current
      .filter((site) => site.id !== id)
      .map((site, index) => ({ ...site, label: String.fromCharCode(65 + index) })));
    setComparisonData((current) => {
      const { [id]: removed, ...remaining } = current;
      return remaining;
    });
  };

  const handleClearComparisonSites = () => {
    setComparisonSites([]);
    setComparisonData({});
  };

  const handleToggleLeft = () => {
    if (isMobileViewport) setRightOpen(false);
    setLeftOpen((current) => !current);
  };

  const handleToggleRight = () => {
    if (isMobileViewport) setLeftOpen(false);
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
        rightOpen={rightOpen}
        onToggleRight={handleToggleRight}
        onResetExtent={() => setResetExtentSignal((n) => n + 1)}
      />

      {errorBanner && (
        <div className="bg-rose-600 text-white text-xs px-4 py-1.5 flex items-center justify-between">
          <span>{errorBanner}</span>
          <button onClick={() => setErrorBanner(null)} className="underline ml-3">
            Đóng
          </button>
        </div>
      )}

      <div className="relative flex-1 flex min-h-0 overflow-hidden">
        {isMobileViewport && leftOpen && (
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
          <div className={isMobileViewport
            ? 'absolute bottom-0 left-0 top-0 z-40 w-[88vw] max-w-[340px] shadow-2xl'
            : 'relative z-20 h-full shrink-0'}>
            <Suspense fallback={<div className="h-full w-full bg-white" />}>
              <LeftSidebar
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
            radiusBufferData={siteComparisonMode ? null : radiusResult?.buffer_geojson || null}
            radiusCenter={siteComparisonMode ? null : radiusCenter}
            comparisonSites={comparisonSitesData}
            siteComparisonMode={isSiteComparisonActive}
            selectedWardCode={selectedWardCode}
            onSelectWard={(code) => setSelectedWardCode(code)}
            onPickRadiusCenter={handlePickRadiusCenter}
            onViewportChange={handleViewportChange}
            flyToTarget={flyToTarget}
            resetExtentSignal={resetExtentSignal}
          />
        </Suspense>

        {rightOpen && (
          <div className={isMobileViewport
            ? 'absolute bottom-0 left-0 right-0 z-40 h-[45svh] max-h-[450px] overflow-hidden rounded-t-2xl shadow-2xl'
            : 'relative z-20 h-full shrink-0'}>
            <Suspense fallback={<div className="h-full w-full bg-white" />}>
              <RightAnalytics
                activeTab={rightTab}
                onChangeTab={(tab) => {
                  setRightTab(tab);
                }}
                analysisMode={analysisMode}
                onChangeAnalysisMode={(mode) => {
                  setSiteComparisonMode(false);
                  handleChangeMode(mode);
                }}
                provinceStats={provinceStats}
                wardStats={wardStats}
                selectedWardCode={selectedWardCode}
                onClearSelectedWard={() => setSelectedWardCode('')}
                onSelectWardFromTable={handleSelectWard}
                businessType={businessType}
                onChangeBusinessType={setBusinessType}
                competitorData={competitorData}
                radiusM={radiusM}
                onChangeRadiusM={setRadiusM}
                radiusResult={radiusResult}
                radiusLoading={radiusLoading}
                siteComparisonMode={siteComparisonMode}
                comparisonSites={comparisonSites}
                comparisonData={comparisonData}
                onStartSiteComparison={handleStartSiteComparison}
                onRemoveComparisonSite={handleRemoveComparisonSite}
                onClearComparisonSites={handleClearComparisonSites}
                onExportComparisonPdf={() => window.print()}
                potentialWeights={potentialWeights}
                onChangePotentialWeight={(k, v) =>
                  setPotentialWeights((prev) => ({ ...prev, [k]: v }))
                }
                potentialResult={potentialResult}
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
