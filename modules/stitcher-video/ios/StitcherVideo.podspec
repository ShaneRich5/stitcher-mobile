# Local Expo module (UNVERIFIED: NOT COMPILED YET). Autolinking finds it because it lives in
# the app's modules/ folder; `pod install` (run by EAS Build or `npx expo run:ios`) adds it.
Pod::Spec.new do |s|
  s.name           = 'StitcherVideo'
  s.version        = '1.0.0'
  s.summary        = 'Draws Stitcher video frames with CoreGraphics and encodes H.264 MP4 with AVAssetWriter'
  s.description    = s.summary
  s.author         = 'Shane Richards'
  s.homepage       = 'https://github.com/ShaneRich5/stitcher-mobile'
  s.license        = 'MIT'
  s.platforms      = {
    :ios => '16.4'
  }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'AVFoundation', 'CoreGraphics', 'CoreMedia', 'CoreVideo', 'ImageIO'

  # Swift/Objective-C compatibility
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,swift}"
end
