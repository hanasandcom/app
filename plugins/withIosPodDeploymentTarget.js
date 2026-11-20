const { withPodfile } = require('expo/config-plugins')

module.exports = function withIosPodDeploymentTarget(config) {
  return withPodfile(config, config => {
    const source = config.modResults.contents
    const anchor = '    )\n  end\nend'
    const position = source.lastIndexOf(anchor)
    if (position < 0 || !source.includes('  post_install do |installer|')) {
      throw new Error('Could not find the CocoaPods post_install block')
    }
    const override = `    )
    installer.pods_project.targets.each do |target|
      target.build_configurations.each do |build_config|
        version = build_config.build_settings['IPHONEOS_DEPLOYMENT_TARGET']
        if version && Gem::Version.new(version) < Gem::Version.new('15.1')
          build_config.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] = '15.1'
        end
      end
    end
  end
end`
    config.modResults.contents = source.slice(0, position) + override + source.slice(position + anchor.length)
    return config
  })
}
