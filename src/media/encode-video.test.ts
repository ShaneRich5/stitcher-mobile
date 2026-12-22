import { File } from 'expo-file-system';
import { Asset, requestPermissionsAsync } from 'expo-media-library';

import type { VideoSpec } from '@/core/video-spec';

import { exportVideo, type VideoEncoder } from './encode-video';
import { cacheDir, deleteDir, ensureDir, freeBytes } from './storage';

jest.mock('../../modules/stitcher-video', () => ({ __esModule: true, default: null }));
jest.mock('expo-file-system', () => ({ File: jest.fn(() => ({ write: jest.fn() })) }));
jest.mock('expo-media-library', () => ({ Asset: { create: jest.fn() }, requestPermissionsAsync: jest.fn() }));
jest.mock('./storage', () => ({ cacheDir: jest.fn(), freeBytes: jest.fn(), ensureDir: jest.fn(), deleteDir: jest.fn() }));

const spec: VideoSpec = {
  version: 1, width: 1080, height: 1920, fps: 30, bitRate: 1_000_000,
  frameCount: 1, images: [], runs: [],
};
const encoder: jest.Mocked<VideoEncoder> = { encode: jest.fn(), cancel: jest.fn() };
const permission = jest.mocked(requestPermissionsAsync);

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(File).mockImplementation(() => ({ write: jest.fn() }) as unknown as File);
  jest.mocked(cacheDir).mockReturnValue('file:///cache');
  jest.mocked(freeBytes).mockReturnValue(2 ** 30);
  permission.mockResolvedValue({ granted: true } as Awaited<ReturnType<typeof requestPermissionsAsync>>);
  encoder.encode.mockResolvedValue({ frameCount: 1 });
  jest.mocked(Asset.create).mockResolvedValue({ id: 'asset' } as Asset);
});

function run(cancel = { cancelled: false }) {
  return exportVideo(spec, 'video.mp4', jest.fn(), cancel, encoder);
}

test('a rejected Photos permission request returns a retryable outcome without creating files', async () => {
  permission.mockRejectedValue(new Error('permission service unavailable'));
  await expect(run()).resolves.toMatchObject({ status: 'failed', retryable: true });
  expect(permission).toHaveBeenCalledWith(true);
  expect(ensureDir).not.toHaveBeenCalled();
  expect(encoder.encode).not.toHaveBeenCalled();
});

test('denied permission and low disk space both skip the encoder', async () => {
  permission.mockResolvedValue({ granted: false } as Awaited<ReturnType<typeof requestPermissionsAsync>>);
  await expect(run()).resolves.toEqual({ status: 'no-permission' });
  jest.mocked(freeBytes).mockReturnValue(1);
  await expect(run()).resolves.toMatchObject({ status: 'failed', retryable: true });
  expect(permission).toHaveBeenCalledTimes(1);
  expect(encoder.encode).not.toHaveBeenCalled();
});

test('a failed Photos save cleans up the job and allows a new attempt', async () => {
  jest.mocked(Asset.create).mockRejectedValueOnce(new Error('save failed'));
  await expect(run()).resolves.toMatchObject({ status: 'failed', retryable: true });
  const firstDirectory = jest.mocked(ensureDir).mock.calls[0][0];
  expect(deleteDir).toHaveBeenCalledWith(firstDirectory);
  await expect(run()).resolves.toEqual({ status: 'saved', assetId: 'asset', frameCount: 1 });
  const secondDirectory = jest.mocked(ensureDir).mock.calls[1][0];
  expect(secondDirectory).not.toBe(firstDirectory);
  expect(deleteDir).toHaveBeenCalledWith(secondDirectory);
});

test('cancelling after encoding skips Photos and cleans the job', async () => {
  const cancel = { cancelled: false };
  encoder.encode.mockImplementationOnce(async () => {
    cancel.cancelled = true;
    return { frameCount: 1 };
  });
  await expect(run(cancel)).resolves.toEqual({ status: 'cancelled' });
  expect(Asset.create).not.toHaveBeenCalled();
  expect(deleteDir).toHaveBeenCalledWith(jest.mocked(ensureDir).mock.calls[0][0]);
});
