import { readFileSync } from 'node:fs';
import * as ImagePicker from 'expo-image-picker';

import { importFile, pickPhoto } from './import-photo';
import { cacheDir, copyFile, deleteFile, readHead } from './storage';

jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn(), UIImagePickerPreferredAssetRepresentationMode: { Current: 'current' } }));
jest.mock('expo-image-manipulator', () => ({}));
jest.mock('./storage', () => ({ cacheDir: jest.fn(), copyFile: jest.fn(), deleteFile: jest.fn(), readHead: jest.fn() }));

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(cacheDir).mockReturnValue('file:///cache');
});

test('picker rejection is actionable', async () => {
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockRejectedValueOnce(new Error('unavailable'));
  await expect(pickPhoto()).resolves.toMatchObject({ ok: false, reason: expect.stringContaining('Try again') });
});

test('a rejected import deletes its app copy and preserves the picked original', async () => {
  jest.mocked(readHead).mockResolvedValueOnce(new Uint8Array(readFileSync('fixtures/media/not-an-image.jpg')));
  await expect(importFile('file:///picker/photo.jpg', 'photo.jpg')).resolves.toMatchObject({ ok: false });
  const copyUri = jest.mocked(copyFile).mock.calls[0][1];
  expect(deleteFile).toHaveBeenCalledWith(copyUri);
  expect(deleteFile).not.toHaveBeenCalledWith('file:///picker/photo.jpg');
});

test('an accepted photo keeps its app copy', async () => {
  jest.mocked(readHead).mockResolvedValueOnce(new Uint8Array(readFileSync('fixtures/media/landscape-600x400.jpg')));
  await expect(importFile('file:///picker/photo.jpg', 'photo.jpg')).resolves.toMatchObject({ ok: true });
  expect(deleteFile).not.toHaveBeenCalled();
});
