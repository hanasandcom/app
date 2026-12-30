// Expo's default notification plugin adds APNs even when omitted from config.plugins.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- Expo loads CommonJS config plugins
const { withEntitlementsPlist } = require('expo/config-plugins')

module.exports = (config) => withEntitlementsPlist(config, (mod) => {
    delete mod.modResults['aps-environment']
    return mod
})
