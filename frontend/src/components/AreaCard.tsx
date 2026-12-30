import { ChevronDown, Crosshair, Store } from 'lucide-react';
import type { MarketPotentialRanking } from '../types/gis';

export type HueScene =
  | 'citadel'
  | 'bridge'
  | 'garden'
  | 'pagoda'
  | 'beach'
  | 'lagoon'
  | 'hills'
  | 'field'
  | 'town';

export function sceneFor(name: string): HueScene {
  if (/Phú Xuân|Hóa Châu/.test(name)) return 'citadel';
  if (/Thuận Hóa/.test(name)) return 'bridge';
  if (/Vỹ Dạ|Dương Nỗ|Thủy Xuân/.test(name)) return 'garden';
  if (/Kim Long|Hương An|Hương Trà|Kim Trà/.test(name)) return 'pagoda';
  if (/Lăng Cô|Thuận An|Phong Phú|Phú Vinh/.test(name)) return 'beach';
  if (/Quảng Điền|Đan Điền|Vinh Lộc|Phú Vang|Phú Lộc|Phong Quảng/.test(name)) return 'lagoon';
  if (/A Lưới|Khe Tre|Nam Đông|Long Quảng|Bình Điền|Lộc An|Hưng Lộc/.test(name)) return 'hills';
  return name.startsWith('Xã ') ? 'field' : 'town';
}

export function photoFor(name: string): string {
  return '/hue/' + sceneFor(name) + '.jpg';
}

const LANDMARK_PHOTOS: Record<string, { src: string; isAreaPhoto: boolean }> = {
  lm_dai_noi: { src: '/hue/citadel.jpg', isAreaPhoto: false },
  lm_cho_dong_ba: { src: '/hue/town.jpg', isAreaPhoto: true },
  lm_cau_truong_tien: { src: '/hue/bridge.jpg', isAreaPhoto: false },
  lm_pho_tay: { src: '/hue/bridge.jpg', isAreaPhoto: true },
  lm_toa_kham: { src: '/hue/bridge.jpg', isAreaPhoto: true },
  lm_thien_mu: { src: '/hue/pagoda.jpg', isAreaPhoto: false },
  lm_lang_tu_duc: { src: '/hue/garden.jpg', isAreaPhoto: false },
  lm_lang_khai_dinh: { src: '/hue/garden.jpg', isAreaPhoto: true },
  lm_lang_co: { src: '/hue/beach.jpg', isAreaPhoto: false },
  lm_bach_ma: { src: '/hue/hills.jpg', isAreaPhoto: true },
  lm_tam_giang: { src: '/hue/lagoon.jpg', isAreaPhoto: false },
};

export function landmarkPhotoInfo(id: string): { src: string; isAreaPhoto: boolean } {
  return LANDMARK_PHOTOS[id] ?? { src: '/hue/citadel.jpg', isAreaPhoto: true };
}

export function ScoreRing({ score, size = 48, className = '' }: { score: number; size?: number; className?: string }) {
  const safe = Number.isFinite(score) ? Math.min(100, Math.max(0, score)) : 0;
  return (
    <span
      className={`score-ring ${className}`.trim()}
      style={{ '--ring-size': `${size}px` } as React.CSSProperties}
      title="Điểm GIS trên 100"
    >
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <circle cx="20" cy="20" r="16.5" />
        <circle cx="20" cy="20" r="16.5" pathLength="100" strokeDasharray={`${safe} 100`} />
      </svg>
      <span>{safe.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}</span>
      <span className="sr-only"> trên 100</span>
    </span>
  );
}

export function competitorLabel(count?: number) {
  if (count == null) return 'Chưa rõ số đối thủ';
  return count === 0 ? 'Chưa ghi nhận đối thủ' : count.toLocaleString('vi-VN') + ' đối thủ';
}

interface AreaCardProps {
  row: MarketPotentialRanking;
  position: number;
  selected: boolean;
  onSelect: () => void;
  onCompetitors?: (code: string) => void;
  onSurvey?: (code: string) => void;
}

export function AreaCard({ row, position, selected, onSelect, onCompetitors, onSurvey }: AreaCardProps) {
  const score = Number(row.market_potential_score);
  const name = row.ward_name.replace(/^(Phường|Xã) /, '');
  const fmt = (value?: number) => Math.round(value ?? 0).toLocaleString('vi-VN');

  return (
    <article className="area-card" data-selected={selected} data-ward={row.ward_code}>
      <button type="button" className="area-heading" aria-expanded={selected} onClick={onSelect}>
        <span className="area-art">
          <img alt="" src={photoFor(row.ward_name)} loading="lazy" />
          <b>{position}</b>
        </span>
        <span className="area-info">
          <strong>{name} <ChevronDown size={15} /></strong>
          <span>{fmt(row.population) + ' dân'} · {competitorLabel(row.sector_competitors)}</span>
        </span>
        <ScoreRing score={score} size={46} className="score-ring--card" />
      </button>
      {selected && (
        <div className="area-details">
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-slate-600">
            <span>{fmt(row.population)} dân</span>
            <span>{competitorLabel(row.sector_competitors)}</span>
            <span>{row.accommodation_count ?? 0} chỗ ở</span>
            <span>{row.attraction_count ?? 0} di sản</span>
          </div>
          {row.strength && <p className="text-teal-900">{row.strength}</p>}
          {row.main_risk && <p className="text-amber-900">{row.main_risk}</p>}
          {onCompetitors && (
            <button
              type="button"
              className="inline-flex items-center gap-2 font-semibold text-teal-800 hover:underline justify-self-start"
              onClick={() => onCompetitors(row.ward_code)}
            >
              <Store size={15} /> Xem đối thủ
            </button>
          )}
        </div>
      )}
      {onSurvey && (
        <button
          type="button"
          className="survey-quick"
          aria-label={'Khảo sát ' + row.ward_name}
          title={'Khảo sát tâm ' + row.ward_name}
          onClick={() => onSurvey(row.ward_code)}
        >
          <Crosshair size={14} /> Khảo sát
        </button>
      )}
    </article>
  );
}
