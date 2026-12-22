/** The first release targets iOS. The Collage editor stays in development builds until it can export. */
export function toolAvailability({
  platform,
  development,
  videoEncoder,
  cutouts,
}: {
  platform: string;
  development: boolean;
  videoEncoder: boolean;
  cutouts: boolean;
}) {
  const ios = platform === 'ios';
  return {
    carousel: ios,
    gif: ios,
    pip: ios && videoEncoder,
    collage: ios && development && cutouts,
  };
}
