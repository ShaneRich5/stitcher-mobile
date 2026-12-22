import { File } from 'expo-file-system';
import { Asset, requestPermissionsAsync } from 'expo-media-library';

import { createGifDoc, type GifDoc } from '@/core/gif-doc';

import { exportGif } from './export-gif';
import { cacheDir, deleteDir, freeBytes } from './storage';

jest.mock('expo-file-system', () => ({
  File: jest.fn(),
  FileMode: { WriteOnly: 'write' },
}));
jest.mock('expo-image-manipulator', () => ({}));
jest.mock('expo-media-library', () => ({ Asset: { create: jest.fn() }, requestPermissionsAsync: jest.fn() }));
jest.mock('./storage', () => ({ cacheDir: jest.fn(), deleteDir: jest.fn(), freeBytes: jest.fn() }));

const doc: GifDoc = {
  ...createGifDoc(),
  frames: [{ id: 'frame', imageId: 'photo', name: 'photo.png', naturalWidth: 200, naturalHeight: 200 }],
};

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(cacheDir).mockReturnValue('file:///cache');
  jest.mocked(freeBytes).mockReturnValue(2 ** 30);
  jest.mocked(requestPermissionsAsync).mockResolvedValue({ granted: true } as Awaited<ReturnType<typeof requestPermissionsAsync>>);
});

function run() {
  return exportGif(doc, { photo: 'file:///cache/photo.png' }, jest.fn(), { cancelled: false });
}

test('permission rejection does not start the job', async () => {
  jest.mocked(requestPermissionsAsync).mockRejectedValueOnce(new Error('permission service unavailable'));
  await expect(run()).resolves.toMatchObject({ status: 'failed', retryable: true });
  expect(File).not.toHaveBeenCalled();
  expect(Asset.create).not.toHaveBeenCalled();
});

test('failure opening the GIF file deletes the partial job folder', async () => {
  jest.mocked(File).mockImplementationOnce(() => ({
    create: jest.fn(), open: () => { throw new Error('no space'); },
  }) as unknown as File);
  await expect(run()).resolves.toMatchObject({ status: 'failed', retryable: true });
  expect(deleteDir).toHaveBeenCalledWith(expect.stringContaining('file:///cache/exports/'));
  expect(Asset.create).not.toHaveBeenCalled();
});
