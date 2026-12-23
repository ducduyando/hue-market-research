import React from 'react';
import { Download, X } from 'lucide-react';

export interface ComparisonSite {
  id: string;
  label: string;
  lat: number;
  lon: number;
}

interface SiteComparisonProps {
  sites: ComparisonSite[];
  data: Record<string, { result?: any; loading?: boolean; error?: string }>;
  radiusM: number;
  businessLabel: string;
  onRemoveSite: (id: string) => void;
  onClear: () => void;
  onExportPdf: () => void;
}

const METRICS = [
  { key: 'estimated_population', label: 'Dân số ước tính', format: (value: number) => `~${value.toLocaleString('vi-VN')}` },
  { key: 'competitor_count', label: 'Đối thủ', format: (value: number) => value.toLocaleString('vi-VN') },
  { key: 'poi_count', label: 'POI', format: (value: number) => value.toLocaleString('vi-VN') },
] as const;

export const SiteComparison: React.FC<SiteComparisonProps> = ({
  sites,
  data,
  radiusM,
  businessLabel,
  onRemoveSite,
  onClear,
  onExportPdf,
}) => {
  const readyCount = sites.filter((site) => data[site.id]?.result).length;
  const canExport = sites.length >= 2 && readyCount === sites.length;
  const radiusLabel = radiusM >= 1000 ? `${radiusM / 1000} km` : `${radiusM} m`;

  return (
    <section className="space-y-3" data-testid="site-comparison">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">So sánh vị trí</h3>
          <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600">
            Nhấp bản đồ để thêm 2–3 điểm. Mọi điểm dùng cùng bán kính {radiusLabel} và nhóm {businessLabel}.
          </p>
        </div>
        {sites.length > 0 && (
          <button
            type="button"
            onClick={onClear}
            className="shrink-0 rounded px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-100"
          >
            Xóa điểm
          </button>
        )}
      </div>

      <div className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-2 text-[11px] text-sky-900">
        {sites.length < 2
          ? `Đã chọn ${sites.length}/3 điểm · cần ít nhất 2 để so sánh.`
          : `${sites.length}/3 điểm · dân số là ước tính nội suy theo diện tích, không phải số đếm chính xác.`}
      </div>

      {sites.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full min-w-[430px] text-[11px]">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="sticky left-0 bg-slate-50 px-2 py-2 text-left font-medium">Chỉ số</th>
                {sites.map((site) => (
                  <th key={site.id} className="min-w-28 px-2 py-2 text-left font-medium">
                    <div className="flex items-center justify-between gap-1">
                      <span>Điểm {site.label}</span>
                      <button
                        type="button"
                        aria-label={`Xóa điểm ${site.label}`}
                        onClick={() => onRemoveSite(site.id)}
                        className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                    <span className="font-normal text-slate-500">
                      {site.lat.toFixed(4)}, {site.lon.toFixed(4)}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {METRICS.map((metric) => (
                <tr key={metric.key}>
                  <th className="sticky left-0 bg-white px-2 py-2 text-left font-medium text-slate-700">
                    {metric.label}
                  </th>
                  {sites.map((site) => {
                    const item = data[site.id];
                    const value = item?.result?.[metric.key];
                    return (
                      <td key={site.id} className="px-2 py-2 font-semibold text-slate-900">
                        {item?.loading
                          ? 'Đang tính…'
                          : item?.error
                            ? <span className="font-normal text-rose-700">Lỗi: {item.error}</span>
                            : Number.isFinite(value)
                              ? metric.format(value)
                              : '—'}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {sites.length < 3 && (
        <p className="text-[11px] text-slate-500">
          {sites.length === 0 ? 'Bắt đầu bằng cách nhấp một vị trí trên bản đồ.' : 'Nhấp thêm vị trí nếu muốn so sánh 3 điểm.'}
        </p>
      )}

      <button
        type="button"
        onClick={onExportPdf}
        disabled={!canExport}
        className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-blue-800 px-3 py-2 text-xs font-medium text-white hover:bg-blue-900 disabled:cursor-not-allowed disabled:bg-slate-300"
      >
        <Download className="h-3.5 w-3.5" />
        In / Lưu PDF
      </button>

      {canExport && (
        <section id="site-comparison-print" className="hidden print:block">
          <h1 className="text-xl font-bold text-slate-900">So sánh vị trí kinh doanh — Huế</h1>
          <p className="mb-4 text-sm text-slate-600">
            Bán kính: {radiusLabel} · Loại hình: {businessLabel} · {new Date().toLocaleDateString('vi-VN')}
          </p>
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                <th className="border border-slate-300 p-2 text-left">Chỉ số</th>
                {sites.map((site) => (
                  <th key={site.id} className="border border-slate-300 p-2 text-left">
                    Điểm {site.label}<br />
                    {site.lat.toFixed(5)}, {site.lon.toFixed(5)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {METRICS.map((metric) => (
                <tr key={metric.key}>
                  <th className="border border-slate-300 p-2 text-left">{metric.label}</th>
                  {sites.map((site) => (
                    <td key={site.id} className="border border-slate-300 p-2">
                      {Number.isFinite(data[site.id]?.result?.[metric.key])
                        ? metric.format(data[site.id].result[metric.key])
                        : '—'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-4 text-xs text-slate-600">
            Dân số là ước tính diện tích-giao-cắt từ số dân chính thức cấp xã/phường; POI và đối thủ phản ánh snapshot dữ liệu đã nạp, không phải kiểm kê đầy đủ.
          </p>
        </section>
      )}
    </section>
  );
};
