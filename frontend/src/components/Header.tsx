import React, { useEffect, useRef, useState } from 'react';
import {
  Compass,
  Crosshair,
  Layers,
  MapPin,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Search,
  Sparkles,
  Swords,
  X,
} from 'lucide-react';
import { api } from '../services/api';
import type { AnalysisMode, SearchResultItem } from '../types/gis';
import { BASEMAP_OPTIONS, HAS_WEMAP_KEY } from '../utils/wemapStyles';

interface HeaderProps {
  analysisMode: AnalysisMode;
  onChangeMode: (mode: AnalysisMode) => void;
  basemapId: string;
  onChangeBasemap: (id: string) => void;
  onSelectSearchResult: (item: SearchResultItem) => void;
  leftOpen: boolean;
  onToggleLeft: () => void;
  rightOpen: boolean;
  onToggleRight: () => void;
  onResetExtent: () => void;
}

const MODES: Array<{ id: AnalysisMode; label: string; icon: React.ReactNode }> = [
  { id: 'explore', label: 'Khám phá', icon: <Compass className="w-3.5 h-3.5" /> },
  { id: 'competitors', label: 'Đối thủ', icon: <Swords className="w-3.5 h-3.5" /> },
  { id: 'radius', label: 'Bán kính', icon: <Crosshair className="w-3.5 h-3.5" /> },
  { id: 'potential', label: 'Tiềm năng', icon: <Sparkles className="w-3.5 h-3.5" /> },
];

export const Header: React.FC<HeaderProps> = ({
  analysisMode,
  onChangeMode,
  basemapId,
  onChangeBasemap,
  onSelectSearchResult,
  leftOpen,
  onToggleLeft,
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

  useEffect(() => {
    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false;
      return;
    }
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await api.search(trimmed);
        setResults(res.results || []);
        setOpenDropdown(true);
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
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
    if (t === 'poi') return { text: 'POI', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    return { text: 'Doanh nghiệp', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
  };

  return (
    <header className="relative z-50 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-2 sm:gap-3 sm:px-3">
      {/* Left: Brand & Province identity */}
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          onClick={onToggleLeft}
          title={leftOpen ? 'Ẩn bảng lớp dữ liệu' : 'Hiện bảng lớp dữ liệu'}
          className="p-1.5 rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors"
        >
          {leftOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
        </button>

        <button
          onClick={onResetExtent}
          className="flex items-center gap-2.5 text-left group"
          title="Căn giữa toàn Thành phố Huế"
        >
          <div className="w-8 h-8 rounded-lg bg-blue-800 text-white flex items-center justify-center shadow-xs shrink-0 group-hover:bg-blue-900 transition-colors">
            <Layers className="w-4 h-4" />
          </div>
          <div className="leading-tight min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-sm text-slate-900 tracking-tight truncate">
                Huế Market GIS
              </span>
              <span className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-medium bg-blue-50 text-blue-800 border border-blue-200">
                Thành phố Huế · 2025
              </span>
            </div>
            <p className="text-[11px] text-slate-500 truncate hidden md:block">
              Nghiên cứu thị trường & Địa giới 40 xã/phường (WeMap SDK)
            </p>
          </div>
        </button>
      </div>

      {/* Center: Search bar */}
      <div ref={searchBoxRef} className="relative min-w-0 max-w-md flex-1">
        <div className="relative flex items-center">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (e.target.value.trim().length >= 2) setOpenDropdown(true);
            }}
            onFocus={() => results.length > 0 && setOpenDropdown(true)}
            placeholder="Tìm xã/phường, quán cà phê, siêu thị, doanh nghiệp..."
            className="w-full h-9 pl-9 pr-8 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-100 transition-all"
          />
          {query && (
            <button
              onClick={() => {
                setQuery('');
                setResults([]);
                setOpenDropdown(false);
              }}
              className="absolute right-2.5 text-slate-400 hover:text-slate-600"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {openDropdown && (query.trim().length >= 2) && (
          <div className="absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-lg shadow-lg max-h-80 overflow-y-auto gis-scroll z-50">
            {loading ? (
              <div className="px-3 py-4 text-xs text-slate-500 text-center">Đang tìm kiếm...</div>
            ) : results.length === 0 ? (
              <div className="px-3 py-4 text-xs text-slate-500 text-center">
                Không tìm thấy kết quả phù hợp cho "{query}"
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {results.map((item) => {
                  const b = badgeForType(item.type);
                  return (
                    <li key={`${item.type}-${item.id}`}>
                      <button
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

      {/* Right: Analysis Mode Switcher + Basemap + Right panel toggle */}
      <div className="flex items-center gap-2 shrink-0">
        <nav className="hidden xl:flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200">
          {MODES.map((m) => (
            <button
              key={m.id}
              onClick={() => onChangeMode(m.id)}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                analysisMode === m.id
                  ? 'bg-white text-blue-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {m.icon}
              <span>{m.label}</span>
            </button>
          ))}
        </nav>

        <select
          value={basemapId}
          onChange={(e) => onChangeBasemap(e.target.value)}
          aria-label="Chọn kiểu bản đồ nền"
          className="h-8 max-w-20 rounded-md border border-slate-200 bg-white px-1 text-[10px] text-slate-700 focus:border-blue-600 focus:outline-none sm:max-w-none sm:px-2 sm:text-xs"
        >
          {BASEMAP_OPTIONS.map((b) => (
            <option key={b.id} value={b.id}>
              {b.label}
            </option>
          ))}
        </select>

        <span
          title={
            HAS_WEMAP_KEY
              ? 'WeMap GL JS đang dùng Access Token chính thức (wemap://)'
              : 'WeMap GL JS đang chạy chế độ bản đồ nền mở (chưa điền VITE_WEMAP_API_KEY trong .env)'
          }
          className={`hidden lg:inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border ${
            HAS_WEMAP_KEY
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : 'bg-amber-50 text-amber-800 border-amber-200'
          }`}
        >
          <span className={`w-1.5 h-1.5 rounded-full ${HAS_WEMAP_KEY ? 'bg-emerald-500' : 'bg-amber-500'}`} />
          {HAS_WEMAP_KEY ? 'WeMap Key' : 'WeMap SDK'}
        </span>

        <button
          onClick={onToggleRight}
          title={rightOpen ? 'Ẩn bảng phân tích' : 'Hiện bảng phân tích'}
          className="p-1.5 rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors"
        >
          {rightOpen ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
        </button>
      </div>
    </header>
  );
};
