import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Crosshair,
  Landmark,
  Layers,
  MapPin,
  PanelRightClose,
  PanelRightOpen,
  Search,
  MapPinned,
  Radar,
  Store,
  X,
} from 'lucide-react';
import { api } from '../services/api';
import type { AnalysisMode, SearchResultItem } from '../types/gis';


interface HeaderProps {
  analysisMode: AnalysisMode;
  onChangeMode: (mode: AnalysisMode) => void;
  onSelectSearchResult: (item: SearchResultItem) => void;
  leftOpen: boolean;
  onToggleLeft: () => void;
  hasActiveFilter: boolean;
  rightOpen: boolean;
  onToggleRight: () => void;
  onResetExtent: () => void;
}

export const APP_MODES: Array<{ id: AnalysisMode; label: string; shortLabel: string; icon: React.ReactNode }> = [
  { id: 'potential', label: 'Radar', shortLabel: 'Radar', icon: <Radar className="w-3.5 h-3.5 shrink-0" /> },
  { id: 'tourism', label: 'Du lịch', shortLabel: 'Du lịch', icon: <Landmark className="w-3.5 h-3.5 shrink-0" /> },
  { id: 'competitors', label: 'Đối thủ', shortLabel: 'Đối thủ', icon: <Store className="w-3.5 h-3.5 shrink-0" /> },
  { id: 'radius', label: 'Khảo sát', shortLabel: 'Khảo sát', icon: <Crosshair className="w-3.5 h-3.5 shrink-0" /> },
  { id: 'explore', label: 'Tổng quan', shortLabel: 'Tổng quan', icon: <BarChart3 className="w-3.5 h-3.5 shrink-0" /> },
];

export const Header: React.FC<HeaderProps> = ({
  analysisMode,
  onChangeMode,
  onSelectSearchResult,
  leftOpen,
  onToggleLeft,
  hasActiveFilter,
  rightOpen,
  onToggleRight,
  onResetExtent,
}) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [resultsQuery, setResultsQuery] = useState('');
  const [openDropdown, setOpenDropdown] = useState(false);
  const [loading, setLoading] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement>(null);
  const skipNextFetchRef = useRef(false);
  const searchSeqRef = useRef(0);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelSearch = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    searchSeqRef.current += 1;
    setLoading(false);
  }, []);

  useEffect(() => {
    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false;
      return;
    }
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      cancelSearch();
      setResults([]);
      setResultsQuery('');
      return;
    }
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    const reqSeq = ++searchSeqRef.current;
    debounceTimerRef.current = setTimeout(async () => {
      debounceTimerRef.current = null;
      if (reqSeq !== searchSeqRef.current) return;
      setLoading(true);
      try {
        const res = await api.search(trimmed);
        if (reqSeq !== searchSeqRef.current) return;
        setResults(res.results || []);
        setResultsQuery(trimmed);
        setOpenDropdown(true);
      } catch {
        if (reqSeq !== searchSeqRef.current) return;
        setResults([]);
        setResultsQuery(trimmed);
      } finally {
        if (reqSeq === searchSeqRef.current) setLoading(false);
      }
    }, 240);
    return () => {
      if (debounceTimerRef.current !== null) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      searchSeqRef.current += 1;
      setLoading(false);
    };
  }, [cancelSearch, query]);

  useEffect(() => {
    const dismissDropdown = () => {
      cancelSearch();
      setOpenDropdown(false);
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        dismissDropdown();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        dismissDropdown();
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [cancelSearch]);

  const badgeForType = (t: SearchResultItem['type']) => {
    if (t === 'ward') return { text: 'Xã/Phường', cls: 'bg-teal-50 text-teal-800 border-teal-200' };
    if (t === 'poi') return { text: 'Địa điểm', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    return { text: 'Doanh nghiệp', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
  };

  return (
    <header className="relative z-50 shrink-0 border-b border-slate-200 bg-white">
      <div className="flex h-15 lg:h-17 items-center justify-between gap-2 px-3 lg:gap-5 lg:px-5">
        {/* Left: Brand + Layers/Filter trigger */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onResetExtent}
            className="flex items-center gap-2 text-left group"
            title="Xem toàn bộ Thành phố Huế"
          >
            <span className="brand-mark"><MapPinned size={23} /></span>
            <span className="brand-name">Huế <span>GIS</span></span>
          </button>

          <button
            type="button"
            onClick={onToggleLeft}
            aria-label="Lớp bản đồ và bộ lọc"
            title={leftOpen ? 'Ẩn lớp bản đồ & bộ lọc' : 'Mở lớp bản đồ & bộ lọc'}
            className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
              leftOpen
                ? 'bg-teal-50 border-teal-300 text-teal-900'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Layers size={17} />
            <span className="inline xl:hidden">Lớp</span>
            <span className="hidden xl:inline">Lớp & Lọc</span>
            {hasActiveFilter && <span className="w-1.5 h-1.5 rounded-full bg-orange-500" />}
          </button>
        </div>

        {/* Center: Clean generous Search bar */}
        <div
          ref={searchBoxRef}
          onBlur={(e) => {
            if (!searchBoxRef.current?.contains(e.relatedTarget as Node | null)) {
              cancelSearch();
              setOpenDropdown(false);
            }
          }}
          className="relative min-w-0 flex-1 max-w-md"
        >
          <div className="relative flex items-center">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                skipNextFetchRef.current = false;
                const nextVal = e.target.value;
                const nextTrimmed = nextVal.trim();
                setQuery(nextVal);
                if (nextTrimmed !== resultsQuery) {
                  setResults([]);
                  setResultsQuery('');
                }
                setOpenDropdown(nextTrimmed.length >= 2);
              }}
              onFocus={() => {
                if (resultsQuery === query.trim() && results.length > 0) setOpenDropdown(true);
              }}
              aria-label="Tìm địa điểm" placeholder="Tìm địa điểm ở Huế"
              className="w-full h-10 pl-9 pr-7 text-[13px] bg-slate-50 border border-slate-200 rounded-full focus:outline-none focus:bg-white focus:border-teal-600 focus:ring-2 focus:ring-teal-100 transition-all"
            />
            {query && (
              <button
                type="button"
                aria-label="Xóa từ khóa tìm kiếm"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  cancelSearch();
                  setQuery('');
                  setResults([]);
                  setResultsQuery('');
                  setOpenDropdown(false);
                }}
                className="absolute right-2 text-slate-400 hover:text-slate-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {openDropdown && query.trim().length >= 2 && (loading || resultsQuery === query.trim()) && (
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
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            skipNextFetchRef.current = query !== item.name;
                            cancelSearch();
                            onSelectSearchResult(item);
                            setResults([]);
                            setResultsQuery('');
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
            className="hidden lg:flex items-center gap-1"
          >
            {APP_MODES.map((m) => {
              const active = analysisMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onChangeMode(m.id)}
                  aria-current={active ? "page" : undefined} className="nav-mode"
                >
                  {m.icon}
                  <span>{m.label}</span>
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={onToggleRight}
            title={rightOpen ? 'Ẩn bảng phân tích' : 'Hiện bảng phân tích'}
            className={`p-2.5 rounded-xl border transition-colors ${
              rightOpen
                ? 'border-teal-100 bg-teal-50 text-teal-900'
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
        className="grid grid-cols-5 lg:hidden gap-1 px-2 pb-2"
      >
        {APP_MODES.map((m) => {
          const active = analysisMode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => onChangeMode(m.id)}
              aria-current={active ? "page" : undefined} className="nav-mode"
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
