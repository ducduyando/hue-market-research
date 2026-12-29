import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Crosshair,
  Landmark,
  Layers,
  MapPin,
  PanelRightClose,
  PanelRightOpen,
  Search,
  Satellite,
  SlidersHorizontal,
  Sparkles,
  Swords,
  X,
} from 'lucide-react';
import { api } from '../services/api';
import type { AnalysisMode, SearchResultItem } from '../types/gis';
import { BASEMAP_OPTIONS } from '../utils/wemapStyles';

interface HeaderProps {
  analysisMode: AnalysisMode;
  onChangeMode: (mode: AnalysisMode) => void;
  basemapId: string;
  onChangeBasemap: (id: string) => void;
  onSelectSearchResult: (item: SearchResultItem) => void;
  leftOpen: boolean;
  onToggleLeft: () => void;
  activeLayerCount: number;
  hasActiveFilter: boolean;
  rightOpen: boolean;
  onToggleRight: () => void;
  onResetExtent: () => void;
}

export const APP_MODES: Array<{ id: AnalysisMode; label: string; shortLabel: string; icon: React.ReactNode }> = [
  { id: 'potential', label: 'Gợi ý', shortLabel: 'Gợi ý', icon: <Sparkles className="w-3.5 h-3.5 shrink-0" /> },
  { id: 'tourism', label: 'Du lịch', shortLabel: 'Du lịch', icon: <Landmark className="w-3.5 h-3.5 shrink-0" /> },
  { id: 'competitors', label: 'Đối thủ', shortLabel: 'Đối thủ', icon: <Swords className="w-3.5 h-3.5 shrink-0" /> },
  { id: 'radius', label: 'Khảo sát', shortLabel: 'Khảo sát', icon: <Crosshair className="w-3.5 h-3.5 shrink-0" /> },
  { id: 'explore', label: 'Tổng quan', shortLabel: 'Tổng quan', icon: <BarChart3 className="w-3.5 h-3.5 shrink-0" /> },
];

export const Header: React.FC<HeaderProps> = ({
  analysisMode,
  onChangeMode,
  basemapId,
  onChangeBasemap,
  onSelectSearchResult,
  leftOpen,
  onToggleLeft,
  activeLayerCount,
  hasActiveFilter,
  rightOpen,
  onToggleRight,
  onResetExtent,
}) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [openDropdown, setOpenDropdown] = useState(false);
  const [loading, setLoading] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement>(null);
  const skipNextFetchRef = useRef(false);
  const searchSeqRef = useRef(0);

  useEffect(() => {
    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false;
      return;
    }
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      searchSeqRef.current += 1;
      setResults([]);
      setLoading(false);
      return;
    }
    const reqSeq = ++searchSeqRef.current;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await api.search(trimmed);
        if (reqSeq !== searchSeqRef.current) return;
        setResults(res.results || []);
        setOpenDropdown(true);
      } catch {
        if (reqSeq !== searchSeqRef.current) return;
        setResults([]);
      } finally {
        if (reqSeq === searchSeqRef.current) setLoading(false);
      }
    }, 240);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setOpenDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const badgeForType = (t: SearchResultItem['type']) => {
    if (t === 'ward') return { text: 'Xã/Phường', cls: 'bg-blue-50 text-blue-700 border-blue-200' };
    if (t === 'poi') return { text: 'Địa điểm', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    return { text: 'Doanh nghiệp', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
  };

  return (
    <header className="relative z-50 shrink-0 border-b border-slate-200 bg-white">
      <div className="flex h-14 items-center justify-between gap-2 px-2.5 sm:gap-3 sm:px-3.5">
        {/* Left: Brand + Layers/Filter trigger */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onResetExtent}
            className="flex items-center gap-2 text-left group"
            title="Xem toàn bộ Thành phố Huế"
          >
            <div className="w-8 h-8 rounded-lg bg-blue-800 text-white flex items-center justify-center shadow-xs shrink-0 group-hover:bg-blue-900 transition-colors">
              <Layers className="w-4 h-4" />
            </div>
            <div className="leading-tight hidden sm:block">
              <div className="font-semibold text-sm text-slate-900 tracking-tight whitespace-nowrap">
                Huế GIS
              </div>
              <div className="text-[10px] text-slate-500 whitespace-nowrap">Du lịch & Thị trường</div>
            </div>
          </button>

          <button
            type="button"
            onClick={onToggleLeft}
            title={leftOpen ? 'Ẩn lớp bản đồ & bộ lọc' : 'Mở lớp bản đồ & bộ lọc'}
            className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
              leftOpen
                ? 'bg-blue-50 border-blue-300 text-blue-800'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden md:inline">Lớp bản đồ</span>
            <span className="rounded bg-slate-100 px-1 py-0.5 text-[10px] text-slate-600 tabular-nums">
              {activeLayerCount}/6
            </span>
            {hasActiveFilter && <span className="w-1.5 h-1.5 rounded-full bg-orange-500" />}
          </button>
        </div>

        {/* Center: Clean generous Search bar */}
        <div ref={searchBoxRef} className="relative min-w-0 flex-1 max-w-sm">
          <div className="relative flex items-center">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (e.target.value.trim().length >= 2) setOpenDropdown(true);
              }}
              onFocus={() => results.length > 0 && setOpenDropdown(true)}
              placeholder="Tìm địa điểm, xã/phường, doanh nghiệp…"
              className="w-full h-9 pl-8 pr-7 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-100 transition-all"
            />
            {query && (
              <button
                type="button"
                aria-label="Xóa từ khóa tìm kiếm"
                onClick={() => {
                  setQuery('');
                  setResults([]);
                  setOpenDropdown(false);
                }}
                className="absolute right-2 text-slate-400 hover:text-slate-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {openDropdown && query.trim().length >= 2 && (
            <div className="absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-xl max-h-80 overflow-y-auto gis-scroll z-50">
              {loading ? (
                <div className="px-3 py-4 text-xs text-slate-500 text-center">Đang tìm...</div>
              ) : results.length === 0 ? (
                <div className="px-3 py-4 text-xs text-slate-500 text-center">
                  Không tìm thấy kết quả cho &ldquo;{query}&rdquo;
                </div>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {results.map((item) => {
                    const b = badgeForType(item.type);
                    return (
                      <li key={`${item.type}-${item.id}`}>
                        <button
                          type="button"
                          onClick={() => {
                            skipNextFetchRef.current = true;
                            onSelectSearchResult(item);
                            setOpenDropdown(false);
                            setQuery(item.name);
                          }}
                          className="w-full px-3 py-2 text-left hover:bg-slate-50 flex items-start justify-between gap-2 transition-colors"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-slate-900 truncate flex items-center gap-1.5">
                              <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                              <span className="truncate">{item.name}</span>
                            </div>
                            <div className="text-[11px] text-slate-500 truncate pl-4">{item.subtitle}</div>
                          </div>
                          <span className={`text-[10px] px-1.5 py-0.5 rounded border shrink-0 font-medium ${b.cls}`}>
                            {b.text}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </div>

        {/* Right: Single unified 5-mode nav + Basemap + Panel toggle */}
        <div className="flex items-center gap-2 shrink-0">
          <nav
            aria-label="Chức năng chính"
            className="hidden lg:flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200"
          >
            {APP_MODES.map((m) => {
              const active = analysisMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onChangeMode(m.id)}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? m.id === 'tourism'
                        ? 'bg-orange-600 text-white shadow-xs'
                        : 'bg-white text-blue-800 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {m.icon}
                  <span>{m.label}</span>
                </button>
              );
            })}
          </nav>

          <select
            value={basemapId}
            onChange={(e) => onChangeBasemap(e.target.value)}
            aria-label="Chọn kiểu bản đồ nền"
            className="hidden sm:block h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
          >
            {BASEMAP_OPTIONS.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => onChangeBasemap(basemapId === 'satellite' ? (BASEMAP_OPTIONS.find((item) => item.id !== 'satellite')?.id || BASEMAP_OPTIONS[0].id) : 'satellite')}
            aria-label={basemapId === 'satellite' ? 'Chuyển về bản đồ đường phố' : 'Bật ảnh vệ tinh'}
            title={basemapId === 'satellite' ? 'Bản đồ đường phố' : 'Ảnh vệ tinh'}
            className="sm:hidden inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700"
          >
            <Satellite className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onToggleRight}
            title={rightOpen ? 'Ẩn bảng phân tích' : 'Hiện bảng phân tích'}
            className={`p-1.5 rounded-lg border transition-colors ${
              rightOpen
                ? 'border-blue-200 bg-blue-50 text-blue-800'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            {rightOpen ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Compact 5-column mode strip on smaller screens (< lg) so all 5 features fit inside 390px without clipping */}
      <nav
        aria-label="Chức năng chính di động"
        className="grid grid-cols-5 lg:hidden gap-1 border-t border-slate-100 bg-slate-50/80 px-1.5 py-1.5"
      >
        {APP_MODES.map((m) => {
          const active = analysisMode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => onChangeMode(m.id)}
              className={`flex flex-col items-center justify-center gap-0.5 px-1 py-1 rounded-md text-[10px] font-medium whitespace-nowrap transition-colors ${
                active
                  ? m.id === 'tourism'
                    ? 'bg-orange-600 text-white'
                    : 'bg-blue-800 text-white'
                  : 'bg-white text-slate-600 border border-slate-200'
              }`}
            >
              {m.icon}
              <span className="truncate max-w-full">{m.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </header>
  );
};
