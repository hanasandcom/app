import { CompactTabs } from './CompactControls'
import { useEffect, useRef, useState } from 'react'
import { Text } from './LocalizedText'
import { GlassCard, PillButton } from './ui'
import { SupportDeskInput } from './SupportDeskFilters'
import { useAppTheme } from '../theme/context'

export function SupportAccountEditor({ disabled, active, clearRevision, onDirty, onReview }: {
    disabled: boolean; active: boolean; clearRevision: number; onDirty: () => boolean
    onReview: (field: 'password' | 'email', value: string) => void
}) {
    const theme = useAppTheme(), mounted = useRef(true)
    useEffect(() => () => { mounted.current = false }, [])
    const [tab, setTab] = useState(0)
    const [password, setPassword] = useState(''), [email, setEmail] = useState('')
    useEffect(() => { setPassword(''); setEmail('') }, [active, clearRevision])
    return <GlassCard style={{ gap: 12 }}>
        <CompactTabs labels={['Password', 'Email']} selected={tab} onSelect={next => {
            if (!disabled && tab !== next && onDirty()) { setPassword(''); setEmail(''); setTab(next) }
        }} />
        {tab === 0 ? <>
            <Text style={{ color: theme.textMuted }}>Changing the password signs the customer out.</Text>
            <SupportDeskInput label='New password' value={password} secureTextEntry maxLength={1024}
                editable={!disabled} onChangeText={value => { if (mounted.current && onDirty()) setPassword(value) }} />
            <PillButton label='Review password change' disabled={disabled || !password}
                onPress={() => onReview('password', password)} />
        </> : <>
            <SupportDeskInput label='New email address' value={email} keyboardType='email-address'
                editable={!disabled} maxLength={254} onChangeText={value => { if (mounted.current && onDirty()) setEmail(value) }} />
            <PillButton label='Review email change' disabled={disabled || !email}
                onPress={() => onReview('email', email.trim())} />
        </>}
    </GlassCard>
}
