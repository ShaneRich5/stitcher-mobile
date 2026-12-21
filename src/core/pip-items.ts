/**
 * Photo in Photo on the phone: turning imported photos into timeline items, and the screen's
 * limits. (The web adds items in `pip-maker.tsx`; this is the same rule, made testable.)
 */
import { clampInset, placeInset, type InsetPlacement, type PipItem } from './pip';

/** A transition needs two photos; more than eight gets hard to manage on a phone screen. */
export const PIP_MIN_PHOTOS = 2;
export const PIP_MAX_PHOTOS = 8;

export type PipPhoto = {
  /** Unique per import (the app-copy's MediaRef id): seeds the "varied" window placement. */
  id: string;
  name: string;
  /** Displayed size, EXIF orientation applied. */
  width: number;
  height: number;
};

/**
 * A new item for an imported photo, with its window at the screen's current size and placement.
 * The item's `imageId` is the photo's id, which the screen maps to its file.
 */
export function makePipItem(photo: PipPhoto, window: { scale: number; placement: InsetPlacement }): PipItem {
  return {
    id: photo.id,
    name: photo.name,
    imageId: photo.id,
    naturalWidth: photo.width,
    naturalHeight: photo.height,
    inset: placeInset(clampInset({ x: 0.5, y: 0.5, scale: window.scale }), window.placement, photo.id),
  };
}

/** How many more photos can be added. */
export function photosLeft(current: number): number {
  return Math.max(0, PIP_MAX_PHOTOS - current);
}
