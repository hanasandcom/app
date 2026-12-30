// Each target requires its own signed provider setup. Keep unprovisioned builds usable.
module.exports = ({ config }) => {
    const ios = process.env.HANASAND_IOS_PUSH === '1'
    const android = process.env.HANASAND_ANDROID_PUSH === '1'
    const googleServicesFile = process.env.GOOGLE_SERVICES_JSON
    if (android && !googleServicesFile) throw Error('Android push requires GOOGLE_SERVICES_JSON.')
    return {
        ...config,
        android: { ...config.android, ...(android ? { googleServicesFile } : {}) },
        extra: { ...config.extra, servicePush: { ios, android } },
        plugins: [
            ...config.plugins,
            ...(ios || android ? [['expo-notifications', { mode: 'production', defaultChannel: 'services' }]] : []),
            ...(!ios ? ['./plugins/withoutPushEntitlement'] : []),
        ],
    }
}
