import { useEffect, useState } from 'react'
import { Alert } from 'react-native'
import { GlassCard, InlineNotice, PillButton, SectionTitle } from '../../components/ui'
import type { AppSettings } from '../../types'
import { disablePush, enablePush, pushEnabled, pushAvailable } from './push'

export function PushConsent({ settings }: { settings: AppSettings }) {
    const [enabled,setEnabled] = useState<boolean>()
    const [busy,setBusy] = useState(false)
    const [error,setError] = useState('')
    useEffect(() => {
        let active = true
        void pushEnabled(settings).then(value => { if (active) setEnabled(value) })
            .catch(() => { if (active) setError('Device preferences unavailable.') })
        return () => { active=false }
    },[settings])
    async function change(next: boolean) {
        setBusy(true)
        setError('')
        try {
            if (next) await enablePush(settings)
            else await disablePush(settings)
            setEnabled(next)
        } catch {
            setError(next ? 'Registration failed. Check notification permissions, device support and server availability.'
                : 'Could not unregister. Retry or turn off notifications in device settings.')
        } finally { setBusy(false) }
    }
    if (!pushAvailable) return <InlineNotice tone='info' message='Background notifications are unavailable in this build. Alerts refresh while this screen is open.' />
    return <GlassCard>
        <SectionTitle title='Background alerts' body='Receive a private reminder about failed launches, paused recovery or releases awaiting approval for 30 days.' />
        <PillButton small label={busy?'Updating…':enabled?'Turn off alerts':'Enable alerts on this device'} disabled={busy || enabled===undefined}
            onPress={() => enabled ? void change(false) : Alert.alert('Enable service alerts?',
                'Hanasand stores an encrypted device token and uses Expo and your platform push service. The lock screen shows a generic reminder. You can turn this off here.',
                [{text:'Cancel',style:'cancel'},{text:'Enable',onPress:()=>void change(true)}])} />
        {!!error && <InlineNotice message={error} />}
    </GlassCard>
}
