import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Building2,
  Camera,
  ChevronLeft,
  ChevronRight,
  Clock3,
  ExternalLink,
  Globe2,
  Link2,
  MapPin,
  Navigation,
  Phone,
  Plus,
  Satellite,
  Trash2,
  X,
} from 'lucide-react';
import type { PlacePhotoItem, SelectedMapPlace } from '../types/gis';
import { api } from '../services/api';

interface PlacePhoto {
  title?: string;
  thumbUrl: string;
  pageUrl: string;
  sourceName: string;
  author?: string;
  license?: string;
  verificationNote?: string;
  source: 'verified' | 'manual';
}

interface PlaceDetailsCardProps {
  place: SelectedMapPlace;
  onClose: () => void;
  onShowSatellite: () => void;
}

function photoStorageKey(place: SelectedMapPlace): string {
  return `hue-place-google-photos:${place.id}:${place.name}:${place.wardName || ''}`.toLowerCase();
}

function readManualPhotos(place: SelectedMapPlace): PlacePhoto[] {
  try {
    const raw = window.localStorage.getItem(photoStorageKey(place));
    if (!raw) return [];
    const urls = JSON.parse(raw);
    if (!Array.isArray(urls)) return [];
    const manualPhotos = urls.filter((url): url is string => typeof url === 'string' && /^https?:\/\//i.test(url))
      .map((url, index): PlacePhoto => ({
        title: `Ảnh người dùng thêm ${index + 1}`,
        thumbUrl: url,
        pageUrl: googleMapsSearchUrl(place),
        sourceName: 'Ảnh bạn thêm',
        author: 'Google Maps',
        license: 'Ảnh người dùng thêm',
        verificationNote: 'Ảnh do người dùng thêm cục bộ trên trình duyệt.',
        source: 'manual',
      }));
    return manualPhotos;
  } catch {
    return [];
  }
}

function hasUsefulVenueName(place: SelectedMapPlace): boolean {
  if (place.id.startsWith('survey-')) return false;
  const name = place.name.trim();
  if (!name || /^(?:địa điểm|poi|đối thủ(?: cạnh tranh)?|chưa rõ)$/i.test(name)) return false;
  // Pipeline fallback names use the current category label and OSM subcategory,
  // which includes categories beyond food and retail (for example, leisure).
  const categoryLabels = [place.categoryLabel, place.category].filter(Boolean).map((value) => value!.trim());
  if (categoryLabels.some((label) => new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\([a-z0-9_]+\\)$`, 'i').test(name))) return false;
  // The pipeline's generated-name format always ends in the OSM subcategory
  // slug, including categories absent from the former hand-maintained list.
  if (/^.+\s\([a-z][a-z0-9_]*\)$/i.test(name)) return false;
  if (/^(?:nhà hàng,? quán ăn,? cà phê|dịch vụ\s*&\s*bán lẻ khác|restaurant|cafe|bar|pub|food(?: & beverage)?)$/i.test(name)) return false;
  return true;
}

function hasUsefulAddress(place: SelectedMapPlace): boolean {
  const address = place.address?.trim();
  return Boolean(address && !/^(?:unknown|n\/a|chưa rõ|không có|địa điểm)$/i.test(address));
}

export function googleMapsLookupTarget(place: SelectedMapPlace): string {
  const venue = hasUsefulVenueName(place) ? place.name.trim() : '';
  const address = hasUsefulAddress(place) ? place.address!.trim() : '';
  const locality = [place.wardName, 'Huế', 'Vietnam'].filter(Boolean).join(', ');
  // A locality alone is not a place lookup: use the selected pin when the
  // record has neither a real venue name nor a useful address.
  if (!venue && !address) return '';
  return [venue, address, locality].filter(Boolean).join(', ');
}

function googleMapsSearchUrl(place: SelectedMapPlace): string {
  const target = googleMapsLookupTarget(place);
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(target || `${place.lat},${place.lon}`)}`;
}

function googleMapsDirectionsUrl(place: SelectedMapPlace): string {
  const target = googleMapsLookupTarget(place);
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(target || `${place.lat},${place.lon}`)}&travelmode=driving`;
}

function googleMapsPinUrl(place: SelectedMapPlace): string {
  return `https://www.google.com/maps/search/?api=1&query=${place.lat},${place.lon}`;
}

function safeHttpUrl(reference?: string): string | null {
  if (!reference || !/^https?:\/\//i.test(reference)) return null;
  try {
    const url = new URL(reference);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.hostname && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function sourceUrl(reference?: string) {
  if (!reference?.startsWith('https://')) return null;
  return safeHttpUrl(reference);
}

function placeTypeLabel(place: SelectedMapPlace): string {
  if (place.kind === 'company') return place.industry || 'Doanh nghiệp';
  if (place.kind === 'competitor') {
    const detail = (place.categoryLabel || place.category || '').trim();
    if (place.competitionLevel) return detail && !/^đối thủ/i.test(detail) ? `Nguồn ghi · ${detail}` : 'Địa điểm';
    if (!detail || /^đối thủ/i.test(detail)) return 'Đối thủ cùng ngành';
    return `Đối thủ · ${detail}`;
  }
  if (place.kind === 'tourism') return 'Điểm du lịch';
  return place.categoryLabel || 'Địa điểm';
}

function mapVerifiedPhoto(item: PlacePhotoItem): PlacePhoto {
  return {
    title: item.title || 'Ảnh địa điểm',
    thumbUrl: safeHttpUrl(item.thumb_url) || '',
    pageUrl: safeHttpUrl(item.page_url) || '',
    sourceName: item.source_name || 'Nguồn mở',
    author: item.author || item.source_name,
    license: item.license || item.source_name,
    verificationNote: item.verification_note || undefined,
    source: 'verified',
  };
}

export const PlaceDetailsCard: React.FC<PlaceDetailsCardProps> = ({ place, onClose, onShowSatellite }) => {
  const [manualPhotos, setManualPhotos] = useState<PlacePhoto[]>(() => readManualPhotos(place));
  const [verifiedPhotos, setVerifiedPhotos] = useState<PlacePhoto[]>([]);
  const [photoLoading, setPhotoLoading] = useState(false);
  const [photoIndex, setPhotoIndex] = useState(0);
  const [brokenUrls, setBrokenUrls] = useState<string[]>([]);
  const [showPhotoForm, setShowPhotoForm] = useState(false);
  const [photoUrlInput, setPhotoUrlInput] = useState('');
  const [photoFormError, setPhotoFormError] = useState('');
  const [showNearbyStreetView, setShowNearbyStreetView] = useState(false);

  useEffect(() => {
    setManualPhotos(readManualPhotos(place));
    setVerifiedPhotos([]);
    setPhotoIndex(0);
    setBrokenUrls([]);
    setShowPhotoForm(false);
    setPhotoUrlInput('');
    setPhotoFormError('');
    setShowNearbyStreetView(false);

    if (!place.id || place.id.startsWith('survey-')) {
      setPhotoLoading(false);
      return;
    }

    const controller = new AbortController();
    let active = true;
    setPhotoLoading(true);
    api
      .getPlacePhotos(place.id, controller.signal)
      .then((res) => {
        if (!active) return;
        const mapped = Array.isArray(res?.photos)
          ? res.photos
            .filter((item) => Boolean(safeHttpUrl(item.thumb_url)))
            .map(mapVerifiedPhoto)
          : [];
        setVerifiedPhotos(mapped);
        setPhotoIndex(0);
      })
      .catch(() => {
        if (!active) return;
        setVerifiedPhotos([]);
      })
      .finally(() => {
        if (active) setPhotoLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [place.id, place.name, place.wardName, place.lat, place.lon]);

  const googleMapsUrl = useMemo(() => googleMapsSearchUrl(place), [place]);

  const allPhotos = useMemo(() => {
    const seen = new Set<string>();
    const combined: PlacePhoto[] = [];
    for (const item of [...manualPhotos, ...verifiedPhotos]) {
      if (!seen.has(item.thumbUrl)) {
        seen.add(item.thumbUrl);
        combined.push(item);
      }
    }
    return combined;
  }, [manualPhotos, verifiedPhotos]);

  const visiblePhotos = useMemo(
    () => allPhotos.filter((photo) => !brokenUrls.includes(photo.thumbUrl)),
    [allPhotos, brokenUrls],
  );

  const safeIndex = visiblePhotos.length > 0 ? Math.min(photoIndex, visiblePhotos.length - 1) : 0;
  const currentPhoto = visiblePhotos[safeIndex];
  const currentPhotoPageUrl = currentPhoto ? safeHttpUrl(currentPhoto.pageUrl) : null;
  const sourceLabel = place.source?.trim() || 'Chưa rõ nguồn dữ liệu';
  const sourceLink = sourceUrl(place.sourceRef);

  const changePhotoIndex = (nextIndex: number) => {
    setPhotoIndex(nextIndex);
  };

  const savePhotoUrls = (urls: string[]) => {
    window.localStorage.setItem(photoStorageKey(place), JSON.stringify(urls));
    setManualPhotos(readManualPhotos(place));
    setPhotoIndex(0);
    setBrokenUrls((prev) => prev.filter((u) => !urls.includes(u)));
  };

  const addPhotoUrls = () => {
    const urls = photoUrlInput.split(/\s+/).map((url) => url.trim()).filter(Boolean);
    if (urls.length === 0) {
      setPhotoFormError('Dán ít nhất một URL ảnh trực tiếp.');
      return;
    }
    if (urls.some((url) => !/^https?:\/\//i.test(url) || /google\.com\/maps/i.test(url))) {
      setPhotoFormError('URL phải là ảnh trực tiếp (https://lh3.googleusercontent.com/... hoặc tương tự), không phải trang Google Maps.');
      return;
    }
    const existing = manualPhotos.map((photo) => photo.thumbUrl);
    savePhotoUrls(Array.from(new Set([...existing, ...urls])));
    setPhotoUrlInput('');
    setPhotoFormError('');
    setShowPhotoForm(false);
  };

  const removeCurrentPhoto = () => {
    if (currentPhoto?.source !== 'manual') return;
    const urls = manualPhotos
      .map((photo) => photo.thumbUrl)
      .filter((url) => url !== currentPhoto.thumbUrl);
    savePhotoUrls(urls);
  };

  const markPhotoBroken = (thumbUrl: string) => {
    setBrokenUrls((prev) => (prev.includes(thumbUrl) ? prev : [...prev, thumbUrl]));
  };

  return (
    <section
      className="place-details-card w-[min(360px,calc(100vw-24px))] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      aria-label={`Thông tin ${place.name}`}
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-white px-3 py-2">
        <span className="inline-flex max-w-[calc(100%-36px)] truncate rounded-full bg-teal-50 px-2.5 py-1 text-[10px] font-semibold text-teal-800">
          {placeTypeLabel(place)}
        </span>
        <button
          type="button"
          aria-label="Đóng thông tin địa điểm"
          onClick={onClose}
          className="shrink-0 rounded-full p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {currentPhoto ? (
        <div className="relative h-[156px] bg-slate-100 sm:h-[168px]">
          <img
            src={currentPhoto.thumbUrl}
            alt={currentPhoto.title || place.name}
            className="h-full w-full object-cover"
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => markPhotoBroken(currentPhoto.thumbUrl)}
          />
          <span className="absolute bottom-2 left-2 rounded-full bg-slate-950/75 px-2.5 py-0.5 text-[10px] font-medium text-white backdrop-blur-xs">
            {currentPhoto.sourceName}
          </span>
          {visiblePhotos.length > 1 && (
            <div className="absolute bottom-2 right-2 flex items-center gap-1 rounded-full bg-slate-950/70 p-1 text-white">
              <button
                type="button"
                aria-label="Ảnh trước"
                onClick={() => changePhotoIndex((safeIndex - 1 + visiblePhotos.length) % visiblePhotos.length)}
                className="rounded-full p-1 hover:bg-white/20"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-8 text-center text-[10px] tabular-nums">{safeIndex + 1}/{visiblePhotos.length}</span>
              <button
                type="button"
                aria-label="Ảnh tiếp theo"
                onClick={() => changePhotoIndex((safeIndex + 1) % visiblePhotos.length)}
                className="rounded-full p-1 hover:bg-white/20"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}
          {currentPhoto.source === 'manual' && (
            <button
              type="button"
              aria-label="Xóa ảnh hiện tại"
              onClick={removeCurrentPhoto}
              className="absolute left-2 top-2 rounded-full bg-white/95 p-2 text-red-600 shadow hover:bg-white"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      ) : photoLoading ? (
        <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
          <Camera className="h-3.5 w-3.5 animate-pulse text-teal-600" />
          <span>Đang tìm ảnh xác minh…</span>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/80 px-3 py-2 text-[10.5px] text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <Camera className="h-3.5 w-3.5 text-slate-400" />
            {brokenUrls.length > 0 ? 'Không tải được ảnh đã lưu' : 'Chưa có ảnh xác minh'}
          </span>
          <span className="text-[10px] text-slate-400">Xem Street View bên dưới</span>
        </div>
      )}

      <div className="space-y-3 p-4">
        <div className="space-y-1">
          <h2 className="text-base font-semibold leading-snug text-slate-900">{place.name}</h2>
          {place.competitionLevel && (
            <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-medium ${place.competitionLevel === 'direct' ? 'bg-rose-100 text-rose-800' : place.competitionLevel === 'indirect' ? 'bg-orange-100 text-orange-800' : 'bg-slate-100 text-slate-700'}`}>
              {place.competitionLevel === 'direct' ? 'Đối thủ trực tiếp' : place.competitionLevel === 'indirect' ? 'Đối thủ gián tiếp' : 'Chưa rõ loại hình'}
            </span>
          )}
          <p className="text-xs text-slate-500">
            {place.wardName ? `${place.wardName}, Thành phố Huế` : 'Thành phố Huế'} ·{' '}
            <span className="tabular-nums">
              {place.lat.toFixed(5)}, {place.lon.toFixed(5)}
            </span>
          </p>
        </div>

        <button type="button" onClick={() => setShowNearbyStreetView((open) => !open)} className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-left text-[11px] font-medium text-slate-700 hover:bg-slate-50">
          {showNearbyStreetView ? 'Ẩn tùy chọn Street View gần đây' : 'Mở Street View gần đây (có thể không phải mặt tiền)'}
        </button>
        {showNearbyStreetView && <div className="rounded-lg bg-amber-50 p-2 text-[10px] text-amber-900">
          Panorama gần tọa độ ghim, không xác nhận đây là cửa hàng. Nguồn: Google Maps Street View; vị trí panorama và thời điểm chụp có thể khác địa điểm ghi nhận.
          <a className="ml-1 font-semibold underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${place.lat},${place.lon}`}>Mở panorama lân cận</a>
        </div>}

        <div className="space-y-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
          {place.address ? (
            <div className="flex items-start gap-2">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
              <span>
                {place.address}{' '}
                <span className="text-[10px] text-slate-400">(địa chỉ ghi nhận)</span>
              </span>
            </div>
          ) : !place.id.startsWith('survey-') ? (
            <div className="flex items-start gap-2 text-slate-400">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-300" />
              <span>Chưa có địa chỉ chi tiết · xem ghim theo tọa độ</span>
            </div>
          ) : null}
          {place.phone && (
            <a href={`tel:${place.phone}`} className="flex items-center gap-2 hover:text-teal-700">
              <Phone className="h-4 w-4 shrink-0 text-slate-400" />
              <span>{place.phone}</span>
            </a>
          )}
          {place.openingHours && (
            <div className="flex items-start gap-2">
              <Clock3 className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
              <span>{place.openingHours}</span>
            </div>
          )}
          {place.website && (
            <a
              href={/^https?:\/\//i.test(place.website) ? place.website : `https://${place.website}`}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-2 break-all text-teal-700 hover:underline"
            >
              <Globe2 className="h-4 w-4 shrink-0 text-slate-400" />
              <span>{place.website}</span>
              <ArrowUpRight className="h-3 w-3 shrink-0" />
            </a>
          )}
          {place.status && (
            <div className="flex items-start gap-2">
              <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
              <span>{place.status}</span>
            </div>
          )}
          {place.note && <p className="rounded-lg bg-slate-50 p-2 text-slate-600">{place.note}</p>}
        </div>

        <div className="grid grid-cols-[1fr_auto_auto] gap-1.5">
          <a
            href={googleMapsUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-2.5 py-2.5 text-xs font-semibold text-white transition hover:bg-teal-800"
          >
            <Navigation className="h-4 w-4" />
            Google Maps
            <ExternalLink className="h-3 w-3" />
          </a>
          <button
            type="button"
            onClick={onShowSatellite}
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 px-2 py-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
            title="Xem ảnh vệ tinh trên bản đồ"
          >
            <Satellite className="h-4 w-4" />
            Vệ tinh
          </button>
          <button
            type="button"
            onClick={() => window.open(googleMapsDirectionsUrl(place), '_blank', 'noopener,noreferrer')}
            className="inline-flex items-center justify-center rounded-lg border border-slate-200 px-2 py-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
            title="Chỉ đường"
          >
            Đường đi
          </button>
        </div>
        {place.address?.trim() && <a href={googleMapsPinUrl(place)} target="_blank" rel="noreferrer" className="-mt-2 inline-flex text-[10px] text-slate-500 underline decoration-dotted hover:text-teal-700">Mở ghim theo tọa độ ({place.lat.toFixed(5)}, {place.lon.toFixed(5)})</a>}

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
          <button
            type="button"
            onClick={() => setShowPhotoForm((value) => !value)}
            className="flex w-full items-center justify-between text-xs font-semibold text-slate-700"
          >
            <span className="inline-flex items-center gap-1.5"><Plus className="h-3.5 w-3.5" /> Thêm ảnh Google Maps</span>
            <Link2 className="h-3.5 w-3.5 text-slate-400" />
          </button>
          {showPhotoForm && (
            <div className="mt-2 space-y-2">
              <textarea
                value={photoUrlInput}
                onChange={(event) => setPhotoUrlInput(event.target.value)}
                rows={3}
                placeholder="Dán URL ảnh trực tiếp, ví dụ https://lh3.googleusercontent.com/... Có thể dán nhiều URL cách nhau bằng dấu cách."
                className="w-full resize-none rounded-md border border-slate-200 bg-white px-2 py-1.5 text-[11px] outline-none focus:border-teal-600"
              />
              {photoFormError && <p className="text-[10px] text-red-600">{photoFormError}</p>}
              <button
                type="button"
                onClick={addPhotoUrls}
                className="w-full rounded-md bg-teal-700 px-2 py-1.5 text-[11px] font-semibold text-white hover:bg-teal-800"
              >
                Lưu ảnh cho địa điểm này
              </button>
            </div>
          )}
        </div>

        <div className="flex items-start justify-between gap-2 border-t border-slate-100 pt-2 text-[10px] text-slate-400">
          {sourceLink ? (
            <a href={sourceLink} target="_blank" rel="noreferrer" className="min-w-0 text-teal-700 hover:underline">
              {sourceLabel} <ExternalLink className="inline h-3 w-3" />
            </a>
          ) : <span className="min-w-0 text-slate-600" title={place.sourceRef}>{sourceLabel}</span>}
          {currentPhoto ? (
            currentPhotoPageUrl ? (
              <a href={currentPhotoPageUrl} target="_blank" rel="noreferrer" className="shrink-0 text-teal-700 hover:underline">
                {currentPhoto.source === 'manual'
                  ? 'Ảnh bạn thêm'
                  : `Nguồn ảnh: ${currentPhoto.sourceName}`} <ExternalLink className="inline h-2.5 w-2.5" />
              </a>
            ) : (
              <span className="shrink-0 text-slate-500">
                {currentPhoto.source === 'manual'
                  ? 'Ảnh bạn thêm'
                  : `Nguồn ảnh: ${currentPhoto.sourceName}`}
              </span>
            )
          ) : (
            <span className="shrink-0">Chưa có ảnh mở xác minh</span>
          )}
        </div>
        {currentPhoto && (
          <p className="-mt-2 line-clamp-2 text-[9.5px] text-slate-400">
            {currentPhoto.source === 'manual'
              ? 'Ảnh do người dùng thêm cục bộ; chưa xác minh tự động.'
              : [currentPhoto.verificationNote, currentPhoto.license].filter(Boolean).join(' · ')}
          </p>
        )}
      </div>
    </section>
  );
};
