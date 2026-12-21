# Local Expo module (see modules/stitcher-cutout/README.md). Autolinking finds it in ./modules
# and adds this pod to the app on `npx expo prebuild` / EAS Build.
Pod::Spec.new do |s|
  s.name           = 'StitcherCutout'
  s.version        = '1.0.0'
  s.summary        = 'Subject cutouts with Apple Vision for Stitcher'
  s.description    = 'Cuts the subject out of a photo with VNGenerateForegroundInstanceMaskRequest (iOS 17+)'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  # The app's own minimum. The Vision request itself needs iOS 17, which the code checks at runtime.
  s.platforms      = {
    :ios => '16.4'
  }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'Vision', 'CoreImage'

  # Swift/Objective-C compatibility
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift}"
end
