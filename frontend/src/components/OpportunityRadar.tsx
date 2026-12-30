import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, BookOpen, ChevronRight, Crosshair, MapPin, Store } from 'lucide-react';
import { api } from '../services/api';
import type { PotentialComponents } from '../types/gis';
import {
  initialRadar,
  nearestTwin,
  runRadar,
  short,
  type Opportunity,
  type RadarInput,
} from '../utils/radar';
import { competitorLabel, photoFor, ScoreRing } from './AreaCard';

const fmt = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 1 });
const COMPONENT_LABELS: Array<{ key: keyof PotentialComponents; label: string }> = [
  { key: 'pop_density', label: 'Dân cư' },
  { key: 'poi_density', label: 'Sầm uất' },
  { key: 'low_competition', label: 'Ít đối thủ' },
  { key: 'road_access', label: 'Giao thông' },
  { key: 'business_activity', label: 'Doanh nghiệp' },
];
export function RadarTabBar({
  active,
  onSelect,
}: {
  active: 'all' | 'site' | 'sector';
  onSelect: (tab: 'all' | 'site' | 'sector') => void;
}) {
  return (
    <div className="radar-tabs" role="tablist" aria-label="Chế độ Radar">
      <button type="button" aria-pressed={active === 'all'} onClick={() => onSelect('all')}>Gợi ý</button>
      <button type="button" aria-pressed={active === 'site'} onClick={() => onSelect('site')}>Khu vực</button>
      <button type="button" aria-pressed={active === 'sector'} onClick={() => onSelect('sector')}>Ngành</button>
    </div>
  );
}

export function useRadar(active: boolean, ward: string) {
  const [config, setConfig] = useState(initialRadar);
  const [rows, setRows] = useState<RadarInput[]>();
  const [error, setError] = useState(false);
  const pending = useRef<ReturnType<typeof api.getRadar> | null>(null);
  useEffect(() => {
    if (!active || rows || error) return;
    let live = true;
    pending.current ??= api.getRadar();
    pending.current.then(({ rows }) => {
      if (!rows?.length) throw new Error('Empty radar matrix');
      if (live) setRows(rows);
    }).catch(() => {
      pending.current = null;
      if (live) setError(true);
    });
    return () => { live = false; };
  }, [active, error, rows]);
  const scope = config.site ? ward : '';
  const result = useMemo(() => runRadar(rows ?? [], config, scope), [rows, config, scope]);
  const pins = useMemo(() => result.places.slice(0, 3), [result]);
  return { config, setConfig, rows, result, pins, error, retry: () => setError(false) };
}

interface Props {
  sector: () => void;
  radar: ReturnType<typeof useRadar>;
  exactPoint: boolean;
  selected: string;
  select: (code: string) => void;
  survey: (row: Opportunity) => void;
  competitors: (row: Opportunity) => void;
}

export function OpportunityRadar({ radar, exactPoint, selected, select, survey, competitors, sector }: Props) {
  const { config, setConfig, rows, result, error, retry } = radar;
  const [expanded, setExpanded] = useState('');
  const wardList = useMemo(
    () => Array.from(new Map(rows?.map((r) => [r.ward_code, r.ward_name])))
      .sort((a, b) => a[1].localeCompare(b[1], 'vi')),
    [rows],
  );
  const current = wardList.find(([code]) => code === selected)?.[1] ?? '';
  const site = config.site;
  const mode = site ? 'site' : 'all';

  const change = (next: 'all' | 'site' | 'sector', code = '') => {
    if (next === 'sector') {
      sector();
      return;
    }
    setExpanded('');
    setConfig({ site: next === 'site' });
    select(code);
  };

  const detail = result.cards.find((r) => (site ? expanded === selected + r.business : r.ward_code === selected));
  const back = () => (site ? setExpanded('') : select(''));
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    if (root.current?.parentElement) root.current.parentElement.scrollTop = 0;
    if (!detail) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') back(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [detail, mode]);

  const twin = detail && rows ? nearestTwin(detail, rows) : undefined;

  return (
    <section ref={root} className="radar">
      {detail ? (
        <>
          <button type="button" className="radar-back" onClick={back}>
            <ArrowLeft size={16} /> Danh sách
          </button>
          <div className="panel-art">
            <img src={photoFor(detail.ward_name)} alt="" />
            <div className="hero-content">
              <span className="hero-kicker">{detail.ward_name}</span>
              <h1>{detail.label}</h1>
            </div>
          </div>
          <div className="radar-stats">
            <div><b>{fmt(detail.score)}/100</b>Điểm GIS</div>
            <div><b>{fmt(detail.population)}</b>Dân số</div>
            <div><b>{detail.sector_competitors}</b>Đối thủ ghi nhận</div>
          </div>

          {detail.components && (
            <div className="rental space-y-2">
              <div className="text-xs font-semibold text-teal-950">5 tiêu chí thành phần (0–100)</div>
              <div className="space-y-1.5">
                {COMPONENT_LABELS.map(({ key, label }) => {
                  const value = Number(detail.components?.[key] ?? 0);
                  const roundedScore = Math.round(value);
                  return (
                    <div key={key} className="space-y-0.5">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-slate-600">{label}</span>
                        <span className="font-semibold text-teal-900 tabular-nums">{roundedScore}/100</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-teal-600 transition-all"
                          style={{ width: roundedScore <= 0 ? '0%' : `${Math.min(100, Math.max(2, roundedScore))}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="radar-actions">
            <button type="button" onClick={() => competitors(detail)}>
              <Store size={15} /> Đối thủ
            </button>
            <button type="button" onClick={() => survey(detail)}>
              <Crosshair size={15} /> {site && exactPoint ? 'Khảo sát ghim' : 'Khảo sát khu vực'}
            </button>
          </div>
          {!site && (
            <button type="button" className="radar-back" onClick={() => change('site', selected)}>
              So ngành tại {short(current || detail.ward_name)} <ChevronRight size={15} />
            </button>
          )}
          {twin && (
            <details className="radar-notes">
              <summary className="disclosure-summary">So với {short(twin.ward_name)}</summary>
              <p>{competitorLabel(twin.sector_competitors)} trên {fmt(twin.population)} dân. Khu vực tương đồng gần nhất theo dân số, mật độ, đường và lưu trú.</p>
            </details>
          )}
        </>
      ) : (
        <>
          <RadarTabBar active={mode} onSelect={(tab) => change(tab, tab === 'site' ? selected : '')} />

          {!site && (
            <div className="panel-art">
              <img src="/hue/bridge.jpg" alt="" />
              <div className="hero-content">
                <span className="hero-kicker">Phân tích không gian</span>
                <h1>Cơ hội tại Huế</h1>
                <div className="hero-pills">
                  <span className="hero-pill">40 xã/phường</span>
                  <span className="hero-pill">6 ngành</span>
                </div>
              </div>
            </div>
          )}

          {site && (
            <select aria-label="Khu vực mặt bằng" value={selected} onChange={(e) => change('site', e.target.value)}>
              <option value="">Chọn xã, phường</option>
              {wardList.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
            </select>
          )}

          <div className="radar-summary" aria-live="polite">
            {error ? (
              <button type="button" className="text-rose-700 font-semibold" onClick={retry}>
                Lỗi tải dữ liệu · Thử lại
              </button>
            ) : !rows ? (
              'Đang tải bản đồ…'
            ) : !result.cards.length ? (
              site && !selected ? 'Chọn khu vực hoặc chạm bản đồ.' : 'Chưa đủ địa điểm để xếp hạng.'
            ) : (
              <>
                <strong>{site ? short(current) : 'Nên khảo sát ở đâu?'}</strong>
                <span className="text-slate-500">Điểm GIS / 100</span>
              </>
            )}
          </div>

          {result.cards.map((r, i) => (
            <button
              type="button"
              key={r.ward_code + r.business}
              className="radar-main"
              onClick={() => (site ? setExpanded(selected + r.business) : select(r.ward_code))}
            >
              <span className="area-art">
                <img alt="" src={photoFor(r.ward_name)} loading="lazy" />
                <b>{i + 1}</b>
              </span>
              <span className="radar-name">
                <strong>{r.label}</strong>
                <span>
                  {!site && (
                    <>
                      <MapPin size={12} className="text-teal-700" />
                      <span>{short(r.ward_name)}</span>
                      <span>·</span>
                    </>
                  )}
                  <Store size={12} className="text-slate-500" />
                  <span>{competitorLabel(r.sector_competitors)}</span>
                </span>
              </span>
              <ScoreRing score={r.score} size={46} />
              <ChevronRight size={15} className="text-slate-400 shrink-0" />
            </button>
          ))}

          {site && selected && (
            <p className="text-[11.5px] text-slate-600">
              {exactPoint ? 'Đã ghim vị trí' : 'Chạm bản đồ để ghim mặt bằng'} · Điểm tính theo xã/phường.
            </p>
          )}
        </>
      )}

      <details className="radar-notes">
        <summary className="disclosure-summary">
          <BookOpen size={14} className="text-teal-700" /> Nguồn và cách đọc
        </summary>
        <p>Điểm GIS tổng hợp mật độ dân, địa điểm, cạnh tranh, đường và doanh nghiệp theo trọng số từng ngành. Radar ưu tiên đa dạng ngành và khu vực có ít nhất 5 địa điểm.</p>
        <p>Địa điểm từ OSM, Overture Maps và Tripmap. Có thể còn cơ sở chưa ghi nhận.</p>
        <p>Chưa có số bán, chi phí hay lợi nhuận đã xác minh. Ảnh thực tế TP. Huế từ Wikimedia Commons (CC BY / CC BY-SA / Public Domain).</p>
      </details>
    </section>
  );
}
