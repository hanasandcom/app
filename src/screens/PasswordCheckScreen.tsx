import { useCallback, useEffect, useRef, useState } from 'react'
import { useFocusEffect } from '@react-navigation/native'
import { Hash, RectangleEllipsis, X } from 'lucide-react-native'
import { appText } from '../lib/localization'
import { AppState, Keyboard, Pressable, View } from 'react-native'
import { Text, TextInput } from '../components/LocalizedText'
import type { AppSettings } from '../types'
import { checkPasswordHash, localPasswordHash, normalizePasswordHash } from '../lib/password-check'
import { threatAccountKey } from '../lib/threat-search'
import type { BreachFile } from '../lib/pwned-prefix'
import { GlassCard, InlineNotice, PillButton, Screen } from '../components/ui'
import { useAppTheme } from '../theme/context'

export function PasswordCheckScreen({ settings }: { settings: AppSettings }) {
    return <AccountPasswordCheck key={threatAccountKey(settings)} settings={settings} />
}
function AccountPasswordCheck({ settings }: { settings: AppSettings }) {
    const theme = useAppTheme()
    const password = useRef('')
    const field = useRef<TextInput>(null)
    const [hasPassword, setHasPassword] = useState(false)
    const [hashMode, setHashMode] = useState(false)
    const [draftHash, setDraftHash] = useState('')
    const [hash, setHash] = useState('')
    const [result, setResult] = useState<{ count: number; files: BreachFile[] } | null>(null)
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)
    const attempt = useRef(0)
    const request = useRef<AbortController | null>(null)
    const discardPassword = useCallback(() => {
        password.current = ''
        field.current?.clear()
        setHasPassword(false)
    }, [])
    const clear = useCallback(() => {
        attempt.current++
        request.current?.abort(); request.current = null
        discardPassword(); setDraftHash(''); setHash(''); setResult(null); setError(''); setBusy(false)
    }, [discardPassword])
    useFocusEffect(useCallback(() => {
        const listener = AppState.addEventListener('change', state => { if (state !== 'active') clear() })
        return () => { listener.remove(); clear() }
    }, [clear]))

    const populated = !!hash || (hashMode ? !!draftHash.trim() : hasPassword)
    function check() {
        if (request.current || (!hash && !(hashMode ? draftHash.trim() : password.current))) return
        if (hashMode && !hash) {
            try { setHash(normalizePasswordHash(draftHash)) }
            catch { setError('Enter a complete 40-character SHA-1 hash.'); return }
            setDraftHash('')
        }
        Keyboard.dismiss()
        const id = ++attempt.current
        request.current = new AbortController()
        setBusy(true); setResult(null); setError('')
        if (hash || hashMode) return
        const digest = localPasswordHash(password.current)
        discardPassword()
        void digest.then(value => {
            if (attempt.current === id) setHash(value)
        }).catch(() => {
            if (attempt.current !== id) return
            clear()
            setError('Could not check this password. Try again.')
        })
    }

    // Start the prefix lookup only after the masked field has been replaced.
    useEffect(() => {
        const controller = request.current
        if (!busy || !hash || !controller) return
        const timeout = setTimeout(() => controller.abort(), 30000)
        let active = true
        void checkPasswordHash({ siteBaseUrl: settings.siteBaseUrl }, hash, controller.signal).then(next => {
            if (active && request.current === controller) setResult(next)
        }).catch(cause => {
            if (!active || request.current !== controller) return
            setError(controller.signal.aborted ? 'The check took too long. Try again.' : cause instanceof Error ? cause.message : 'Unable to check this hash.')
        }).finally(() => {
            clearTimeout(timeout)
            if (active && request.current === controller) { request.current = null; setBusy(false) }
        })
        return () => { active = false; clearTimeout(timeout) }
    }, [busy, hash, settings.siteBaseUrl])
    const text = { color: theme.textMuted, fontSize: 14, lineHeight: 21 }
    return <Screen title='Check password'>
        <GlassCard style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48, borderWidth: 1, borderColor: theme.surfaceBorderSoft, borderRadius: 14, paddingLeft: 14 }}>
                {hash ? <Text accessibilityLabel='SHA-1 hash' style={{ flex: 1, color: theme.text, fontFamily: 'monospace', fontSize: 14, lineHeight: 20, paddingVertical: 10 }}>
                    {hash.slice(0, 20)}{'\n'}{hash.slice(20)}
                </Text> : <TextInput key={hashMode ? 'hash' : 'password'} ref={field}
                    accessibilityLabel={hashMode ? 'SHA-1 hash' : 'Password'} placeholder={hashMode ? 'SHA-1 hash' : 'Password'}
                    secureTextEntry={!hashMode} editable={!busy} placeholderTextColor={theme.textSoft}
                    onChangeText={value => {
                        if (request.current) return
                        setError('')
                        if (hashMode) setDraftHash(value)
                        else { password.current = value; setHasPassword(!!value) }
                    }}
                    autoCapitalize='none' autoCorrect={false} spellCheck={false} textContentType='none' autoComplete='off'
                    importantForAutofill='no' returnKeyType='go' onSubmitEditing={check} style={{ flex: 1, minHeight: 48, color: theme.text }} />}
                {populated && <Pressable accessibilityRole='button' accessibilityLabel={appText('Clear', settings.language)}
                    onPress={clear} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                    <X size={18} color={theme.textMuted} />
                </Pressable>}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Pressable accessibilityRole='button' accessibilityLabel={appText(hashMode ? 'Enter password' : 'Enter SHA-1 hash', settings.language)}
                    onPress={() => { Keyboard.dismiss(); clear(); setHashMode(value => !value) }}
                    style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                    {hashMode ? <RectangleEllipsis size={20} color={theme.textMuted} /> : <Hash size={18} color={theme.textMuted} />}
                </Pressable>
                <View style={{ flex: 1 }}>
                    <PillButton label={busy ? 'Checking…' : 'Check'} tone='accent' disabled={busy || !populated} onPress={check} />
                </View>
            </View>
            {!!error && <InlineNotice message={error} />}
        </GlassCard>
        {result && <GlassCard style={{ gap: 12 }}>
            <Text accessibilityRole='header' style={{ color: result.count ? theme.danger : theme.success, fontSize: 18, fontWeight: '700' }}>{result.count ? 'Found in leaked records' : 'No match found'}</Text>
            <Text style={text}>{result.count ? `${result.count.toLocaleString()} occurrences in the checked records. If this is your password, replace it wherever you use it.` : 'No match was found in the checked records. This result does not establish that a password is safe.'}</Text>
            {result.files.map(file => <View key={file.file} style={{ gap: 4 }}>
                <Text selectable style={{ color: theme.text, fontWeight: '600' }}>{file.file}</Text>
                <Text style={text}>{file.count.toLocaleString()} occurrences · Lines {file.lineRanges.map(([first, last]) => first === last ? first : `${first}–${last}`).join(', ')}</Text>
            </View>)}
        </GlassCard>}
    </Screen>
}
