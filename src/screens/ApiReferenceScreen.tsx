import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppState, Pressable, useWindowDimensions, type ScrollView, View } from 'react-native'
import { Braces, Search, X } from 'lucide-react-native'
import { VoiceTextInput } from '../components/VoiceTextInput'
import { Text } from '../components/LocalizedText'
import { useFocusEffect } from '@react-navigation/native'
import type { AppSettings } from '../types'
import { InlineNotice, PillButton, Screen } from '../components/ui'
import { ApiDisclosure, ApiReferenceJson, ApiReferenceOperation } from '../components/ApiReferenceOperation'
import { useAppTheme } from '../theme/context'
import { applicationEndpoints } from '../data/api-reference-data'
import { loadOpenApi, object, operations, operationMatches, referenceScope, ReferenceRequests, type ApiDocument } from '../lib/api-reference'

type Props = { settings: AppSettings; mode: 'reference' | 'json'; onOpenJson: () => void; onOpenGuide: () => void; transport?: typeof fetch }
type Section = 'Public API' | 'Application API' | 'Schemas'
export function ApiReferenceScreen(props: Props) {
    return <Reference key={referenceScope(props.settings, props.mode)} {...props} />
}
function Reference({ settings, mode, onOpenJson, transport }: Props) {
    const theme = useAppTheme()
    const { width } = useWindowDimensions()
    const [document, setDocument] = useState<ApiDocument | null>(null)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [searchOpen, setSearchOpen] = useState(false)
    const [query, setQuery] = useState('')
    const [section, setSection] = useState<Section>('Public API')
    const [shown, setShown] = useState(30)
    const [schema, setSchema] = useState('')
    const scroll = useRef<ScrollView>(null)
    const requests = useRef(new ReferenceRequests())
    const mounted = useRef(true), focused = useRef(false), foreground = useRef(AppState.currentState === 'active')
    const running = useRef(false)
    const visible = () => mounted.current && focused.current && foreground.current
    function hide() { requests.current.invalidate(); running.current = false; setBusy(false) }
    async function refresh() {
        if (!visible() || running.current) return
        const operation = requests.current.start()
        running.current = true; setBusy(true); setError('')
        try {
            const result = await loadOpenApi(settings.siteBaseUrl, operation.controller.signal, transport)
            if (requests.current.canApply(operation, visible())) setDocument(result)
        } catch (cause) {
            if (requests.current.canApply(operation, visible())) setError(cause instanceof Error ? cause.message : 'API documentation is unavailable. Reopen this page to try again.')
        } finally {
            if (requests.current.canApply(operation, visible())) { running.current = false; setBusy(false) }
        }
    }
    useFocusEffect(useCallback(() => {
        mounted.current = true; focused.current = true
        if (foreground.current) void refresh()
        return () => { focused.current = false; hide() }
    }, []))
    useEffect(() => {
        mounted.current = true
        const subscription = AppState.addEventListener('change', (state) => {
            const returning = !foreground.current && state === 'active'
            foreground.current = state === 'active'
            if (!foreground.current) hide()
            else if (returning && focused.current) void refresh()
        })
        return () => { mounted.current = false; requests.current.invalidate(); subscription.remove() }
    }, [])
    const publicOperations = useMemo(() => document ? operations(document) : [], [document])
    const appOperations = useMemo(() => applicationEndpoints.map(({ method, path, ...operation }) => ({ method, path, operation })), [])
    const schemas = document && object(document.components) && object(document.components.schemas) ? document.components.schemas : {}
    const needle = query.trim().toLowerCase()
    const rows = (section === 'Application API' ? appOperations : publicOperations).filter((row) => operationMatches(row, query))
    const schemaRows = Object.entries(schemas).filter(([name, value]) => `${name} ${JSON.stringify(value)}`.toLowerCase().includes(needle)).sort(([a], [b]) => a.localeCompare(b))
    const label = { color: theme.textMuted }
    function search(next: string) {
        setQuery(next)
        setShown(30)
        setSchema('')
        scroll.current?.scrollTo({ y: 0, animated: false })
    }
    const button = { width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: theme.surfaceBorder, alignItems: 'center', justifyContent: 'center' } as const
    const actions = mode === 'reference' && <View style={{ flexDirection: 'row', gap: 10 }}>
        <Pressable accessibilityRole='button' accessibilityLabel={searchOpen ? 'Close search' : 'Search endpoints and schemas'}
            accessibilityState={{ expanded: searchOpen }} style={button} hitSlop={5}
            onPress={() => { if (searchOpen) search(''); setSearchOpen(!searchOpen) }}>
            {searchOpen ? <X size={20} color={theme.text} /> : <Search size={20} color={theme.text} />}
        </Pressable>
        <Pressable accessibilityRole='button' accessibilityLabel='OpenAPI JSON' style={button} hitSlop={5} onPress={onOpenJson}>
            <Braces size={20} color={theme.text} />
        </Pressable>
    </View>
    const field = searchOpen && <View style={{ marginHorizontal: 20, marginBottom: 12 }}>
        <VoiceTextInput autoFocus accessibilityLabel='Search endpoints and schemas' value={query} onChangeText={search}
            autoCapitalize='none' autoCorrect={false} placeholder='Search…' placeholderTextColor={theme.textSoft}
            style={{ paddingHorizontal: 16, paddingVertical: 14, color: theme.text, borderRadius: 16, borderWidth: 1,
                borderColor: theme.surfaceBorderSoft, backgroundColor: theme.backgroundRaised }} />
    </View>
    return <Screen compactHeader={width < 380} scrollViewRef={scroll} title={mode === 'json' ? 'OpenAPI JSON' : 'API Documentation'} right={actions} belowHeader={field}>
        <InlineNotice message={error} />
        {document && <>
            {mode === 'json' ? <ApiReferenceJson value={document} /> : <>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {(['Public API', 'Application API', 'Schemas'] as Section[]).map((item) => <PillButton key={item} small label={item} tone={section === item ? 'accent' : 'default'} onPress={() => { setSection(item); setShown(30); setSchema('') }} />)}
                </View>
                {section === 'Application API' && <InlineNotice tone='info' message='Examples use fictional data.' />}
                <Text style={label}>{section === 'Schemas' ? schemaRows.length : rows.length} matching {section === 'Schemas' ? 'schemas' : 'operations'}</Text>
                {section !== 'Schemas' && rows.slice(0, shown).map((row) => <ApiReferenceOperation key={`${section}:${row.method}:${row.path}`} document={document} row={row} application={section === 'Application API'} />)}
                {section === 'Schemas' && schemaRows.slice(0, shown).map(([name, value]) => <ApiDisclosure key={name} title={name}
                    expanded={schema === name} toggle={() => setSchema(schema === name ? '' : name)}>
                    {schema === name && <ApiReferenceJson value={value} />}
                </ApiDisclosure>)}
                {(section === 'Schemas' ? schemaRows.length : rows.length) === 0 && <InlineNotice tone='info' message='No matching documentation entries.' />}
                {(section === 'Schemas' ? schemaRows.length : rows.length) > shown && <PillButton label='Show 30 more entries' onPress={() => setShown(shown + 30)} />}
            </>}
        </>}
        {!document && !busy && !error && <InlineNotice tone='info' message='API documentation is temporarily unavailable. Reopen this page to try again.' />}
    </Screen>
}
