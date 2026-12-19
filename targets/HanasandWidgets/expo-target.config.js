module.exports = {
  type: 'widget',
  name: 'HanasandWidgets',
  bundleIdentifier: '.widgets',
  deploymentTarget: '17.0',
  frameworks: ['SwiftUI', 'WidgetKit', 'AppIntents'],
  entitlements: { 'com.apple.security.application-groups': ['group.com.hanasand.app.widgets'] },
}
