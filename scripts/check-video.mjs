#!/usr/bin/env node
/**
 * Check an exported video against what it should be. Used for the physical-iPhone checks:
 * AirDrop the exported MP4 to your Mac, then run
 *
 *   node scripts/check-video.mjs ~/Downloads/photo-in-photo.mp4 --width 1080 --height 1920 --fps 30 --frames 120
 *
 * Needs ffprobe (`brew install ffmpeg`). Every flag is optional; only the ones you pass are checked.
 * Exit code 0 means every check passed.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const [file, ...rest] = process.argv.slice(2);
if (!file || !existsSync(file)) {
  console.error('Usage: node scripts/check-video.mjs <file.mp4> [--width N] [--height N] [--fps N] [--frames N] [--codec h264]');
  process.exit(2);
}
const want = {};
for (let i = 0; i < rest.length; i += 2) want[rest[i].replace(/^--/, '')] = rest[i + 1];

let probe;
try {
  probe = JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-print_format', 'json', '-show_streams', '-show_format', file], {
      encoding: 'utf8',
    }),
  );
} catch (e) {
  console.error('ffprobe failed. Is ffmpeg installed (brew install ffmpeg)?\n' + e.message);
  process.exit(2);
}

const video = probe.streams.find((s) => s.codec_type === 'video');
if (!video) {
  console.error('No video stream found.');
  process.exit(1);
}
const [num, den] = (video.avg_frame_rate || '0/1').split('/').map(Number);
const fps = den ? num / den : 0;
const rotation = Number(video.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? video.tags?.rotate ?? 0);
const actual = {
  container: probe.format.format_name,
  codec: video.codec_name,
  width: video.width,
  height: video.height,
  rotation,
  fps: Math.round(fps * 1000) / 1000,
  frames: Number(video.nb_read_frames ?? video.nb_frames),
  durationSec: Number(probe.format.duration),
  pixelFormat: video.pix_fmt,
};
console.log(actual);

const failures = [];
const check = (name, ok, detail) => (ok ? console.log(`  ok   ${name}`) : failures.push(`${name}: ${detail}`));

check('container is MP4/MOV', /mp4|mov/.test(actual.container), actual.container);
check('no rotation flag (pixels are already upright)', actual.rotation === 0, `rotation ${actual.rotation}`);
check('even width and height', actual.width % 2 === 0 && actual.height % 2 === 0, `${actual.width} × ${actual.height}`);
if (want.codec) check(`codec ${want.codec}`, actual.codec === want.codec, actual.codec);
if (want.width) check(`width ${want.width}`, actual.width === Number(want.width), actual.width);
if (want.height) check(`height ${want.height}`, actual.height === Number(want.height), actual.height);
if (want.fps) check(`${want.fps} fps`, Math.abs(actual.fps - Number(want.fps)) < 0.01, actual.fps);
if (want.frames) check(`${want.frames} frames`, actual.frames === Number(want.frames), actual.frames);
if (want.fps && want.frames) {
  const expected = Number(want.frames) / Number(want.fps);
  check(`duration ≈ ${expected.toFixed(3)}s`, Math.abs(actual.durationSec - expected) < 1 / Number(want.fps), actual.durationSec);
}

if (failures.length) {
  console.error('\nFAILED:\n  ' + failures.join('\n  '));
  process.exit(1);
}
console.log('\nAll checks passed.');
