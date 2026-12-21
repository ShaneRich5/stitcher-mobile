import { clampInset, placeInset } from './pip';
import { makePipItem, photosLeft, PIP_MAX_PHOTOS } from './pip-items';

describe('makePipItem', () => {
  const photo = { id: '20261220-101403-k3f9', name: 'IMG_0001.HEIC', width: 3024, height: 4032 };

  it('uses the photo id for the item and its image, and its displayed size', () => {
    const item = makePipItem(photo, { scale: 0.14, placement: 'center' });
    expect(item).toMatchObject({ id: photo.id, imageId: photo.id, name: photo.name, naturalWidth: 3024, naturalHeight: 4032 });
    expect(item.inset).toEqual({ x: 0.5, y: 0.5, scale: 0.14 });
  });

  it('places the window like the web does, seeded by the id', () => {
    const item = makePipItem(photo, { scale: 0.22, placement: 'varied' });
    expect(item.inset).toEqual(placeInset({ x: 0.5, y: 0.5, scale: 0.22 }, 'varied', photo.id));
    expect(makePipItem(photo, { scale: 0.22, placement: 'varied' }).inset).toEqual(item.inset);
  });

  it('keeps the window a valid size', () => {
    expect(makePipItem(photo, { scale: 5, placement: 'center' }).inset).toEqual(clampInset({ x: 0.5, y: 0.5, scale: 5 }));
  });
});

describe('photosLeft', () => {
  it('counts down to the limit and never below zero', () => {
    expect(photosLeft(0)).toBe(PIP_MAX_PHOTOS);
    expect(photosLeft(3)).toBe(PIP_MAX_PHOTOS - 3);
    expect(photosLeft(20)).toBe(0);
  });
});
