Pod::Spec.new do |s|
  s.name           = 'HolySicNotify'
  s.version        = '1.0.0'
  s.summary        = 'HolySic: song-change banner (local notification with the cover)'
  s.description    = 'Posts a small banner with the cover when the song changes while another app is in front.'
  s.author         = 'HolySic'
  s.homepage       = 'https://github.com/Hthancder/ArenaAIWorkspace-2'
  s.license        = 'GPL-3.0-only'
  s.platforms      = { :ios => '15.1' }
  s.source         = { git: '' }
  s.static_framework = true
  s.swift_version  = '5.9'

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES'
  }

  s.source_files = '**/*.{h,m,mm,swift}'
end
