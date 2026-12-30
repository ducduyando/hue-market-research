import { useMemo, useState } from 'react';
import { BedDouble, Compass, ExternalLink, Search, Utensils } from 'lucide-react';
import type { TourismOverviewResponse } from '../types/gis';
import { landmarkPhotoInfo, photoFor } from './AreaCard';

interface TourismPanelProps {
  data: TourismOverviewResponse | null;
  loading: boolean;
  selectedWardCode: string;
  onSelectWard: (wardCode: string, lon?: number, lat?: number) => void;
}

const FB_SEGMENT_COLORS: Record<string, string> = {
  cafe_tea: '#0d9488',
  restaurant_general: '#d97706',
  hue_specialty: '#0f766e',
  night_bar: '#b45309',
  fast_food: '#ea580c',
};

export function TourismPanel({ data, loading, selectedWardCode, onSelectWard }: TourismPanelProps) {
  const [query, setQuery] = useState('');
  const wards = useMemo(
    () => data?.wards.filter((w) => w.ward_name.toLowerCase().includes(query.trim().toLowerCase())) ?? [],
    [data?.wards, query],
  );
  const topWards = useMemo(() => (data?.wards ?? []).slice(0, 3), [data?.wards]);
  const landmarks = useMemo(() => data?.landmarks_geojson?.features ?? [], [data?.landmarks_geojson]);
  const maxFbSeg = useMemo(
    () => Math.max(...(data?.fb_segments ?? []).map((s) => s.count), 1),
    [data?.fb_segments],
  );
  const k = data?.kpis;

  return (
    <section className="radar">
      <div className="panel-art">
        <img src="/hue/citadel.jpg" alt="" />
        <div className="hero-content">
          <span className="hero-kicker">Số liệu chính thức & OSM</span>
          <h1>Du lịch Huế</h1>
          <div className="hero-pills">
            <span className="hero-pill">2025</span>
            <span className="hero-pill">{landmarks.length || 11} điểm biểu tượng</span>
          </div>
        </div>
      </div>

      <a
        className="rental block space-y-2 border-amber-200/90 bg-gradient-to-br from-amber-50/80 to-white hover:border-amber-400 transition-colors"
        target="_blank"
        rel="noreferrer"
        href="https://hue.gov.vn/Trang-chu/Tin-%C4%91ieu-hanh-UBND-thanh-pho/tb/Thong-cao-bao-chi-ve-viec-cong-bo-10-noi-bat-cua-thanh-pho-Hue-Nam-2025-747077"
      >
        <div className="flex items-center justify-between gap-2 text-xs">
          <strong className="text-amber-950 font-semibold">Toàn thành phố · 2025</strong>
          <ExternalLink size={14} className="text-amber-700 shrink-0" />
        </div>
        <div className="grid grid-cols-2 gap-2 tabular-nums">
          <div className="rounded-lg bg-white/80 border border-amber-200/60 px-2 py-1.5">
            <span className="block text-[10px] text-slate-500">Khách du lịch</span>
            <b className="text-teal-900 text-[13px]">&gt;6,3 triệu lượt</b>
          </div>
          <div className="rounded-lg bg-white/80 border border-amber-200/60 px-2 py-1.5">
            <span className="block text-[10px] text-slate-500">Doanh thu ước tính</span>
            <b className="text-amber-800 text-[13px]">&gt;13.000 tỷ đồng</b>
          </div>
        </div>
        <p className="text-[11px] text-slate-600 m-0">Cổng thông tin TP Huế 2025 (hue.gov.vn) · không nội suy theo từng phường.</p>
      </a>

      {k && (
        <div className="grid grid-cols-3 gap-2 tabular-nums">
          <div className="rounded-xl bg-white border border-slate-200/90 p-2.5 text-center space-y-0.5">
            <Utensils size={15} className="mx-auto text-orange-600" />
            <b className="block text-base text-teal-950">{k.food_beverage_count.toLocaleString('vi-VN')}</b>
            <span className="text-[10.5px] text-slate-500">Ăn uống</span>
          </div>
          <div className="rounded-xl bg-white border border-slate-200/90 p-2.5 text-center space-y-0.5">
            <BedDouble size={15} className="mx-auto text-teal-700" />
            <b className="block text-base text-teal-950">{k.accommodation_count.toLocaleString('vi-VN')}</b>
            <span className="text-[10.5px] text-slate-500">Lưu trú</span>
          </div>
          <div className="rounded-xl bg-white border border-slate-200/90 p-2.5 text-center space-y-0.5">
            <Compass size={15} className="mx-auto text-amber-600" />
            <b className="block text-base text-teal-950">{k.attraction_count.toLocaleString('vi-VN')}</b>
            <span className="text-[10.5px] text-slate-500">Tham quan</span>
          </div>
        </div>
      )}

      {topWards.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-teal-950">Top 3 khu vực nổi bật</h2>
            <span className="text-[10.5px] text-slate-500">Bấm để xem trên bản đồ</span>
          </div>
          <div className="grid gap-2">
            {topWards.map((w, idx) => {
              const total = Math.max(w.tourism_poi_count, 1);
              const foodPct = (w.food_count / total) * 100;
              const accPct = (w.accommodation_count / total) * 100;
              const attrPct = (w.attraction_count / total) * 100;
              const selected = w.ward_code === selectedWardCode;
              return (
                <button
                  key={w.ward_code}
                  type="button"
                  onClick={() => onSelectWard(w.ward_code)}
                  className={`flex items-center gap-2.5 rounded-2xl border bg-white p-2 text-left transition-colors ${
                    selected ? 'border-teal-600 ring-1 ring-teal-500/30' : 'border-slate-200 hover:border-teal-400'
                  }`}
                >
                  <div className="relative h-14 w-16 shrink-0 overflow-hidden rounded-xl bg-slate-100">
                    <img src={photoFor(w.ward_name)} alt="" className="h-full w-full object-cover" loading="lazy" />
                    <span className="absolute left-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-teal-800 text-[10px] font-bold text-white border border-white">
                      {idx + 1}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <strong className="truncate text-[13px] font-semibold text-teal-950">
                        {w.ward_name.replace(/^(Phường|Xã) /, '')}
                      </strong>
                      <span className="text-[11px] font-bold text-teal-800 tabular-nums shrink-0">
                        {w.tourism_poi_count} điểm
                      </span>
                    </div>
                    <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div style={{ width: `${foodPct}%` }} className="bg-orange-500" title={`Ăn uống: ${w.food_count}`} />
                      <div style={{ width: `${accPct}%` }} className="bg-teal-600" title={`Lưu trú: ${w.accommodation_count}`} />
                      <div style={{ width: `${attrPct}%` }} className="bg-amber-500" title={`Tham quan: ${w.attraction_count}`} />
                    </div>
                    <div className="flex gap-2.5 text-[10px] text-slate-600 tabular-nums">
                      <span><i className="inline-block w-1.5 h-1.5 rounded-full bg-orange-500 mr-1" />{w.food_count}</span>
                      <span><i className="inline-block w-1.5 h-1.5 rounded-full bg-teal-600 mr-1" />{w.accommodation_count}</span>
                      <span><i className="inline-block w-1.5 h-1.5 rounded-full bg-amber-500 mr-1" />{w.attraction_count}</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {landmarks.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-xs font-semibold text-teal-950">Điểm đến biểu tượng Huế</h2>
          <div className="flex gap-2.5 overflow-x-auto pb-1.5 gis-scroll snap-x">
            {landmarks.map((lm) => {
              const p = lm.properties;
              const coords = lm.geometry?.type === 'Point' ? lm.geometry.coordinates : undefined;
              const lon = coords?.[0];
              const lat = coords?.[1];
              const photo = landmarkPhotoInfo(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectWard(p.ward_code, lon, lat)}
                  className="group relative h-28 w-44 shrink-0 snap-start overflow-hidden rounded-2xl border border-slate-200 bg-teal-950 text-left shadow-xs hover:border-teal-500 transition-all"
                >
                  <img
                    src={photo.src}
                    alt=""
                    loading="lazy"
                    className="h-full w-full object-cover opacity-90 group-hover:scale-105 transition-transform duration-300"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-teal-950/92 via-teal-950/35 to-transparent" />
                  <span className="absolute left-2 top-2 rounded-full bg-teal-950/90 px-2 py-0.5 text-[11px] font-medium text-white">
                    {p.active_time}
                  </span>
                  {photo.isAreaPhoto && (
                    <span className="absolute right-2 top-2 rounded-full bg-slate-950/85 px-1.5 py-0.5 text-[9.5px] font-medium text-white">
                      Ảnh khu vực
                    </span>
                  )}
                  <div className="absolute bottom-2 left-2 right-2">
                    <div className="text-[11.5px] font-semibold leading-tight text-white line-clamp-2">{p.name}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {data && data.fb_segments.length > 0 && (
        <div className="rental space-y-2">
          <h2 className="text-xs font-semibold text-teal-950">Phân khúc ẩm thực trên bản đồ</h2>
          <div className="space-y-1.5">
            {data.fb_segments.map((seg) => (
              <div key={seg.key} className="space-y-0.5">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="truncate text-slate-700">{seg.label}</span>
                  <span className="font-semibold text-teal-900 tabular-nums shrink-0">
                    {seg.count.toLocaleString('vi-VN')}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.max(4, (seg.count / maxFbSeg) * 100)}%`,
                      backgroundColor: FB_SEGMENT_COLORS[seg.key] || '#0d9488',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-2">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            placeholder="Tìm xã, phường"
            aria-label="Tìm xã, phường"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ paddingLeft: '32px' }}
          />
        </div>
        <p className="text-[11px] text-slate-500">Số điểm OSM trên bản đồ · Màu đậm ứng với nơi tập trung nhiều điểm nhất.</p>
        {loading ? (
          <div className="rental text-center text-xs text-slate-500 py-4">Đang tải…</div>
        ) : !data ? (
          <div className="rental text-center text-xs text-slate-500 py-4">Chưa tải được dữ liệu.</div>
        ) : !wards.length ? (
          <div className="rental text-center text-xs text-slate-500 py-4">Không tìm thấy khu vực.</div>
        ) : (
          <div className="rental p-2">
            <div className="tour-row font-semibold text-slate-500">
              <span>Khu vực</span>
              <span>Ăn uống</span>
              <span>Lưu trú</span>
              <span>Tham quan</span>
            </div>
            {wards.map((w) => (
              <button
                type="button"
                className="tour-row hover:bg-teal-50/60 px-1 rounded-lg transition-colors"
                key={w.ward_code}
                aria-pressed={w.ward_code === selectedWardCode}
                onClick={() => onSelectWard(w.ward_code)}
              >
                <strong className="text-teal-950 font-medium truncate">
                  {w.ward_name.replace(/^(Phường|Xã) /, '')}
                </strong>
                <span className="tabular-nums">{w.food_count}</span>
                <span className="tabular-nums">{w.accommodation_count}</span>
                <span className="tabular-nums">{w.attraction_count}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
