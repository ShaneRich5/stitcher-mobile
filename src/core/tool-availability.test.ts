import { toolAvailability } from './tool-availability';

const supported = { platform: 'ios', development: true, videoEncoder: true, cutouts: true };

test.each(['web', 'android'])('the %s app exposes no iOS tool routes', (platform) => {
  expect(toolAvailability({ ...supported, platform })).toEqual({
    carousel: false, gif: false, pip: false, collage: false,
  });
});

test('release builds never offer the unfinished Collage editor', () => {
  expect(toolAvailability({ ...supported, development: false })).toEqual({
    carousel: true, gif: true, pip: true, collage: false,
  });
});

test('a development build without native modules offers only Carousel and GIF', () => {
  expect(toolAvailability({ ...supported, videoEncoder: false, cutouts: false })).toEqual({
    carousel: true, gif: true, pip: false, collage: false,
  });
  expect(toolAvailability(supported).collage).toBe(true);
});
