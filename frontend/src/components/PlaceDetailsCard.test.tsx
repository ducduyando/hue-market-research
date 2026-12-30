import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PlaceDetailsCard, googleMapsLookupTarget } from './PlaceDetailsCard';
import type { PlacePhotoItem, SelectedMapPlace } from '../types/gis';

const apiMocks = vi.hoisted(() => ({
  getPlacePhotos: vi.fn(),
}));

vi.mock('../services/api', () => ({ api: apiMocks }));

const basePlace: SelectedMapPlace = {
  id: 'poi-1',
  kind: 'poi',
  name: 'Cafe Lotus',
  category: 'Ẩm thực',
  categoryLabel: 'Ẩm thực',
  lat: 16.4674,
  lon: 107.5905,
  wardName: 'Phường Thuận Hóa',
};

const bambooPlace: SelectedMapPlace = {
  id: 'poi_ovt_bamboo',
  kind: 'poi',
  name: 'Bamboo Homestay Hue',
  category: 'Lưu trú',
  categoryLabel: 'Lưu trú',
  address: '56B Đường Điện Biên Phủ',
  lat: 16.4532,
  lon: 107.5819,
  wardName: 'Phường Trường An',
};

const verifiedPhotoFixture: PlacePhotoItem = {
  title: 'Bamboo Homestay Hue - Mặt tiền',
  thumb_url: 'https://khamphahue.com.vn/Portals/0/images/bamboo-homestay.jpg',
  page_url: 'https://khamphahue.com.vn/diem-luu-tru/bamboo-homestay-hue',
  source_name: 'Khám phá Huế',
  author: 'Khám phá Huế',
  license: 'Ghi nguồn Khám phá Huế',
  match_method: 'name_address_exact',
  verification_note: 'Khớp địa chỉ 56B Đường Điện Biên Phủ',
};

const secondVerifiedPhotoFixture: PlacePhotoItem = {
  title: 'Bamboo Homestay Hue - Sảnh chính',
  thumb_url: 'https://upload.wikimedia.org/wikipedia/commons/bamboo-lobby.jpg',
  page_url: 'https://commons.wikimedia.org/wiki/File:Bamboo_lobby.jpg',
  source_name: 'Wikimedia Commons',
  author: 'Nguyen Van A',
  license: 'CC BY-SA 4.0',
  match_method: 'name_geo',
  verification_note: 'Khớp tọa độ trong phạm vi 50m',
};

describe('PlaceDetailsCard Google Maps lookup', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    apiMocks.getPlacePhotos.mockResolvedValue({
      place_id: '',
      has_verified_photo: false,
      photos: [],
    });
  });

  it('keeps useful business names and addresses in the search target', () => {
    expect(googleMapsLookupTarget({ ...basePlace, address: '12 Lê Lợi' }))
      .toBe('Cafe Lotus, 12 Lê Lợi, Phường Thuận Hóa, Huế, Vietnam');
  });

  it.each([
    { id: 'poi-generic', name: 'Địa điểm', category: 'leisure', categoryLabel: 'Leisure' },
    { id: 'poi-osm', name: 'Leisure (playground)', category: 'leisure', categoryLabel: 'Leisure' },
    { id: 'survey-16.46740-107.59050', name: 'Điểm khảo sát', category: 'survey', categoryLabel: 'Điểm khảo sát' },
  ])('opens coordinates for unnamed, generated-category, and survey pins ($id)', (override) => {
    const place = { ...basePlace, address: 'N/A', ...override };
    expect(googleMapsLookupTarget(place)).toBe('');
    render(<PlaceDetailsCard place={place} onClose={vi.fn()} onShowSatellite={vi.fn()} />);
    const mapsLink = screen.getByRole('link', { name: /Google Maps/ });
    expect(decodeURIComponent(mapsLink.getAttribute('href') || '')).toContain('query=16.4674,107.5905');
  });

  it('uses a useful address when the record has no venue name', () => {
    expect(googleMapsLookupTarget({ ...basePlace, name: 'POI', address: '22 Trần Hưng Đạo' }))
      .toBe('22 Trần Hưng Đạo, Phường Thuận Hóa, Huế, Vietnam');
  });
});

describe('PlaceDetailsCard verified photos', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    apiMocks.getPlacePhotos.mockResolvedValue({
      place_id: '',
      has_verified_photo: false,
      photos: [],
    });
  });

  it('renders verified photo image, source badge, attribution link, and verification note', async () => {
    apiMocks.getPlacePhotos.mockResolvedValueOnce({
      place_id: bambooPlace.id,
      has_verified_photo: true,
      photos: [verifiedPhotoFixture],
    });

    render(<PlaceDetailsCard place={bambooPlace} onClose={vi.fn()} onShowSatellite={vi.fn()} />);

    const img = await screen.findByRole('img', { name: verifiedPhotoFixture.title });
    expect(img.getAttribute('src')).toBe(verifiedPhotoFixture.thumb_url);
    expect(screen.getByText('Khám phá Huế')).toBeTruthy();

    const attributionLink = screen.getByRole('link', { name: /Nguồn ảnh: Khám phá Huế/ });
    expect(attributionLink.getAttribute('href')).toBe(verifiedPhotoFixture.page_url);
    expect(screen.getByText(/Khớp địa chỉ 56B Đường Điện Biên Phủ/)).toBeTruthy();
    expect(apiMocks.getPlacePhotos).toHaveBeenCalledWith(bambooPlace.id, expect.any(AbortSignal));
  });

  it('does not render an unsafe page_url as a clickable attribution link and ignores invalid thumb_url', async () => {
    apiMocks.getPlacePhotos.mockResolvedValueOnce({
      place_id: bambooPlace.id,
      has_verified_photo: true,
      photos: [
        { ...verifiedPhotoFixture, thumb_url: 'javascript:alert(1)' },
        { ...verifiedPhotoFixture, page_url: 'javascript:alert(1)' },
      ],
    });

    render(<PlaceDetailsCard place={bambooPlace} onClose={vi.fn()} onShowSatellite={vi.fn()} />);

    const img = await screen.findByRole('img', { name: verifiedPhotoFixture.title });
    expect(img.getAttribute('src')).toBe(verifiedPhotoFixture.thumb_url);
    expect(screen.queryByRole('link', { name: /Nguồn ảnh: Khám phá Huế/ })).toBeNull();
    expect(screen.getByText('Nguồn ảnh: Khám phá Huế')).toBeTruthy();
  });

  it('collapses to a compact empty bar when no verified photo exists while keeping Street View and manual form usable', async () => {
    const { container } = render(
      <PlaceDetailsCard place={bambooPlace} onClose={vi.fn()} onShowSatellite={vi.fn()} />,
    );

    expect(await screen.findByText('Chưa có ảnh xác minh')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
    expect(container.querySelector('.h-\\[156px\\]')).toBeNull();

    // Street View toggle still works
    fireEvent.click(screen.getByRole('button', { name: /Street View gần đây/ }));
    expect(screen.getByRole('link', { name: 'Mở panorama lân cận' })).toBeTruthy();

    // Manual add-photo form still works
    fireEvent.click(screen.getByRole('button', { name: /Thêm ảnh Google Maps/ }));
    const input = screen.getByPlaceholderText(/Dán URL ảnh trực tiếp/);
    fireEvent.change(input, { target: { value: 'https://www.google.com/maps/place/foo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu ảnh cho địa điểm này' }));
    expect(screen.getByText(/không phải trang Google Maps/)).toBeTruthy();
  });

  it('skips broken image to the next valid photo, and collapses if no valid photo remains', async () => {
    apiMocks.getPlacePhotos.mockResolvedValueOnce({
      place_id: bambooPlace.id,
      has_verified_photo: true,
      photos: [verifiedPhotoFixture, secondVerifiedPhotoFixture],
    });

    render(<PlaceDetailsCard place={bambooPlace} onClose={vi.fn()} onShowSatellite={vi.fn()} />);

    const firstImg = await screen.findByRole('img', { name: verifiedPhotoFixture.title });
    expect(screen.getByText('1/2')).toBeTruthy();

    fireEvent.error(firstImg);

    const secondImg = await screen.findByRole('img', { name: secondVerifiedPhotoFixture.title });
    expect(secondImg.getAttribute('src')).toBe(secondVerifiedPhotoFixture.thumb_url);
    expect(screen.getByText('Wikimedia Commons')).toBeTruthy();
    expect(screen.queryByText('1/2')).toBeNull();

    fireEvent.error(secondImg);

    expect(await screen.findByText('Không tải được ảnh đã lưu')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('adds a manual photo to localStorage and deletes only the manual photo without affecting verified photos', async () => {
    apiMocks.getPlacePhotos.mockResolvedValueOnce({
      place_id: bambooPlace.id,
      has_verified_photo: true,
      photos: [verifiedPhotoFixture],
    });

    render(<PlaceDetailsCard place={bambooPlace} onClose={vi.fn()} onShowSatellite={vi.fn()} />);
    await screen.findByRole('img', { name: verifiedPhotoFixture.title });

    const manualUrl = 'https://lh3.googleusercontent.com/p/manual-photo-1';
    fireEvent.click(screen.getByRole('button', { name: /Thêm ảnh Google Maps/ }));
    fireEvent.change(screen.getByPlaceholderText(/Dán URL ảnh trực tiếp/), {
      target: { value: manualUrl },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu ảnh cho địa điểm này' }));

    const manualImg = await screen.findByRole('img', { name: 'Ảnh người dùng thêm 1' });
    expect(manualImg.getAttribute('src')).toBe(manualUrl);
    expect(screen.getAllByText('Ảnh bạn thêm').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('1/2')).toBeTruthy();

    const storageKey = `hue-place-google-photos:${bambooPlace.id}:${bambooPlace.name}:${bambooPlace.wardName}`.toLowerCase();
    expect(JSON.parse(window.localStorage.getItem(storageKey) || '[]')).toEqual([manualUrl]);

    fireEvent.click(screen.getByRole('button', { name: 'Xóa ảnh hiện tại' }));

    await waitFor(() => {
      expect(JSON.parse(window.localStorage.getItem(storageKey) || '[]')).toEqual([]);
    });
    const verifiedImg = await screen.findByRole('img', { name: verifiedPhotoFixture.title });
    expect(verifiedImg.getAttribute('src')).toBe(verifiedPhotoFixture.thumb_url);
    expect(screen.getByText('Khám phá Huế')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Xóa ảnh hiện tại' })).toBeNull();
  });

  it('does not call getPlacePhotos for survey pins', () => {
    const surveyPlace: SelectedMapPlace = {
      ...basePlace,
      id: 'survey-16.46740-107.59050',
      name: 'Điểm khảo sát',
    };

    render(<PlaceDetailsCard place={surveyPlace} onClose={vi.fn()} onShowSatellite={vi.fn()} />);

    expect(apiMocks.getPlacePhotos).not.toHaveBeenCalled();
    expect(screen.getByText('Chưa có ảnh xác minh')).toBeTruthy();
  });

  it('aborts the in-flight getPlacePhotos request on unmount', () => {
    let capturedSignal: AbortSignal | undefined;
    apiMocks.getPlacePhotos.mockImplementationOnce((_placeId: string, signal?: AbortSignal) => {
      capturedSignal = signal;
      return new Promise(() => {});
    });

    const { unmount } = render(
      <PlaceDetailsCard place={bambooPlace} onClose={vi.fn()} onShowSatellite={vi.fn()} />,
    );

    expect(capturedSignal).toBeDefined();
    expect(capturedSignal?.aborted).toBe(false);
    unmount();
    expect(capturedSignal?.aborted).toBe(true);
  });
});
