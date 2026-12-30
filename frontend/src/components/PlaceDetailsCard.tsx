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
import type { SelectedMapPlace } from '../types/gis';

interface PlacePhoto {
  title?: string;
  thumbUrl: string;
  pageUrl: string;
  author?: string;
  license?: string;
  source?: 'streetview' | 'manual';
}

interface PlaceDetailsCardProps {
  place: SelectedMapPlace;
  onClose: () => void;
  onShowSatellite: () => void;
}

function photoStorageKey(place: SelectedMapPlace): string {
  return `hue-place-google-photos:${place.id}:${place.name}:${place.wardName || ''}`.toLowerCase();
}

function buildStreetViewPhoto(place: SelectedMapPlace): PlacePhoto {
  const embedUrl = `https://www.google.com/maps?layer=c&cbll=${place.lat},${place.lon}&cbp=11,0,0,0,0&output=svembed`;
  return {
    title: `Google Street View ${place.name}`,
    thumbUrl: embedUrl,
    pageUrl: `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${place.lat},${place.lon}`,
    author: 'Google Maps Street View',
    license: 'Xem thực tế 360° theo tọa độ địa điểm',
    source: 'streetview',
  };
}

function readManualPhotos(place: SelectedMapPlace): PlacePhoto[] {
  const streetViewPhoto = buildStreetViewPhoto(place);
  try {
    const raw = window.localStorage.getItem(photoStorageKey(place));
    if (!raw) return [streetViewPhoto];
    const urls = JSON.parse(raw);
    if (!Array.isArray(urls)) return [streetViewPhoto];
    const manualPhotos = urls.filter((url): url is string => typeof url === 'string' && /^https?:\/\//i.test(url))
      .map((url, index): PlacePhoto => ({
        title: `Ảnh Google Maps ${index + 1}`,
        thumbUrl: url,
        pageUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${place.name} ${place.lat}, ${place.lon}`)}`,
        author: 'Google Maps',
        license: 'Nguồn ảnh Google Maps',
        source: 'manual',
      }));
    return [streetViewPhoto, ...manualPhotos];
  } catch {
    return [streetViewPhoto];
  }
}

function placeTypeLabel(place: SelectedMapPlace): string {
  if (place.kind === 'company') return place.industry || 'Doanh nghiệp';
  if (place.kind === 'competitor') return `Đối thủ · ${place.categoryLabel || place.category || 'Cùng ngành'}`;
  if (place.kind === 'tourism') return 'Điểm du lịch';
  return place.categoryLabel || 'Địa điểm';
}

export const PlaceDetailsCard: React.FC<PlaceDetailsCardProps> = ({ place, onClose, onShowSatellite }) => {
  const [photos, setPhotos] = useState<PlacePhoto[]>(() => readManualPhotos(place));
  const [photoIndex, setPhotoIndex] = useState(0);
  const [photoLoadError, setPhotoLoadError] = useState(false);
  const [showPhotoForm, setShowPhotoForm] = useState(false);
  const [photoUrlInput, setPhotoUrlInput] = useState('');
  const [photoFormError, setPhotoFormError] = useState('');

  useEffect(() => {
    setPhotos(readManualPhotos(place));
    setPhotoIndex(0);
    setPhotoLoadError(false);
    setShowPhotoForm(false);
    setPhotoUrlInput('');
    setPhotoFormError('');
  }, [place.id, place.name, place.wardName]);

  const googleMapsUrl = useMemo(() => {
    const query = `${place.name} ${place.lat}, ${place.lon}`;
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
  }, [place.lat, place.lon, place.name]);

  const currentPhoto = photos[photoIndex];

  const changePhotoIndex = (nextIndex: number) => {
    setPhotoIndex(nextIndex);
    setPhotoLoadError(false);
  };

  const savePhotoUrls = (urls: string[]) => {
    window.localStorage.setItem(photoStorageKey(place), JSON.stringify(urls));
    setPhotos(readManualPhotos(place));
    setPhotoIndex(0);
    setPhotoLoadError(false);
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
    const existing = photos.filter((photo) => photo.source === 'manual').map((photo) => photo.thumbUrl);
    savePhotoUrls(Array.from(new Set([...existing, ...urls])));
    setPhotoUrlInput('');
    setPhotoFormError('');
    setShowPhotoForm(false);
  };

  const removeCurrentPhoto = () => {
    if (currentPhoto?.source !== 'manual') return;
    const urls = photos.slice(1).map((photo) => photo.thumbUrl).filter((_, index) => index !== photoIndex - 1);
    savePhotoUrls(urls);
  };

  return (
    <section
      className="place-details-card w-[min(360px,calc(100vw-24px))] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      aria-label={`Thông tin ${place.name}`}
    >
      <div className="relative h-[154px] bg-slate-100">
        {currentPhoto?.source === 'streetview' ? (
          <iframe
            src={currentPhoto.thumbUrl}
            title={`Google Street View ${place.name}`}
            className="h-full w-full border-0"
            loading="lazy"
            allowFullScreen
          />
        ) : currentPhoto && !photoLoadError ? (
          <img
            src={currentPhoto.thumbUrl}
            alt={currentPhoto.title}
            className="h-full w-full object-cover"
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setPhotoLoadError(true)}
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-slate-100 to-slate-200 text-slate-500">
            <Camera className="h-8 w-8" />
            <span className="text-xs font-medium">
              {photoLoadError ? 'Không tải được ảnh Google Maps' : 'Chưa có ảnh Google Maps'}
            </span>
            <span className="max-w-[270px] text-center text-[10px] text-slate-400">
              Google Street View tự động hiển thị theo tọa độ. Nếu không có hình, mở Google Maps để xem vị trí.
            </span>
          </div>
        )}
        <button
          type="button"
          aria-label="Đóng thông tin địa điểm"
          onClick={onClose}
          className="absolute right-2 top-2 rounded-full bg-white/95 p-2 text-slate-700 shadow hover:bg-white"
        >
          <X className="h-4 w-4" />
        </button>
        {photos.length > 1 && (
          <div className="absolute bottom-2 right-2 flex items-center gap-1 rounded-full bg-slate-950/70 p-1 text-white">
            <button
              type="button"
              aria-label="Ảnh trước"
              onClick={() => changePhotoIndex((photoIndex - 1 + photos.length) % photos.length)}
              className="rounded-full p-1 hover:bg-white/20"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="min-w-8 text-center text-[10px] tabular-nums">{photoIndex + 1}/{photos.length}</span>
            <button
              type="button"
              aria-label="Ảnh tiếp theo"
              onClick={() => changePhotoIndex((photoIndex + 1) % photos.length)}
              className="rounded-full p-1 hover:bg-white/20"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}
        {currentPhoto?.source === 'manual' && (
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

      <div className="space-y-3 p-4">
        <div className="space-y-1">
          <div className="inline-flex rounded-full bg-teal-50 px-2.5 py-1 text-[10px] font-semibold text-teal-800">
            {placeTypeLabel(place)}
          </div>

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
          <h2 className="text-base font-semibold leading-snug text-slate-900">{place.name}</h2>
          {place.wardName && <p className="text-xs text-slate-500">{place.wardName}, Thành phố Huế</p>}
        </div>

        <div className="space-y-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
          {place.address && (
            <div className="flex items-start gap-2">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
              <span>{place.address}</span>
            </div>
          )}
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
            onClick={() => window.open(`https://www.google.com/maps/dir/?api=1&destination=${place.lat},${place.lon}`, '_blank', 'noopener,noreferrer')}
            className="inline-flex items-center justify-center rounded-lg border border-slate-200 px-2 py-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
            title="Chỉ đường"
          >
            Đường đi
          </button>
        </div>

        <div className="flex items-start justify-between gap-2 border-t border-slate-100 pt-2 text-[10px] text-slate-400">
          <span className="min-w-0">Dữ liệu: {place.source || 'OpenStreetMap'}</span>
          {currentPhoto ? (
            <a href={currentPhoto.pageUrl} target="_blank" rel="noreferrer" className="shrink-0 text-teal-700 hover:underline">
              {currentPhoto.source === 'streetview' ? 'Google Street View · 360° thực tế' : `Google Maps · ${currentPhoto.license}`}
            </a>
          ) : (
            <span className="shrink-0">Ảnh thủ công từ Google Maps</span>
          )}
        </div>
        {currentPhoto && (
          <p className="-mt-2 line-clamp-2 text-[9px] text-slate-400">
            {currentPhoto.source === 'streetview'
              ? 'Google Street View được tạo tự động theo đúng tọa độ. Kéo trái/phải hoặc quay để xem xung quanh.'
              : 'Ảnh được bạn cung cấp từ Google Maps; mở Google Maps để xem địa điểm và nguồn ảnh gốc.'}
          </p>
        )}
      </div>
    </section>
  );
};
