Pod::Spec.new do |s|
  s.name           = 'HolySicCoverDepth'
  s.version        = '1.0.0'
  s.summary        = 'HolySic: on-device, static foreground accents for full-screen covers'
  s.author         = 'HolySic'
  s.homepage       = 'https://github.com/Hthancder/ArenaAIWorkspace-2'
  s.license        = 'GPL-3.0-only'
  s.platforms      = { :ios => '15.1' }
  s.source         = { git: '' }
  s.static_framework = true
  s.swift_version  = '5.9'
  s.frameworks     = 'Vision', 'ImageIO', 'CoreVideo', 'CoreGraphics', 'CryptoKit', 'UIKit'
  s.dependency 'ExpoModulesCore'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files = '**/*.{h,c,swift}'
end
