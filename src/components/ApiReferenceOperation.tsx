import { useMemo, useState, type ReactNode } from 'react'
import { Platform, Pressable, View } from 'react-native'
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react-native'
import { Text } from './LocalizedText'
import { GlassCard } from './ui'
import { useAppTheme } from '../theme/context'
import { jsonChunks, object, referencedSchemas, resolveReference, securityLabel, text, type ApiDocument, type ReferenceOperation } from '../lib/api-reference'
import { responseExamples } from '../data/api-reference-data'

const mono = Platform.OS === 'ios' ? 'Menlo' : 'monospace'

export function ApiDisclosure({ title, method, summary, expanded, toggle, children }: {
    title: string; method?: string; summary?: string; expanded: boolean; toggle: () => void; children: ReactNode
}) {
    const theme = useAppTheme()
    const Chevron = expanded ? ChevronDown : ChevronRight
    const color = method === 'GET' ? theme.success : method === 'DELETE' ? theme.danger : theme.warning
    return <GlassCard style={{ padding: 0, borderRadius: 18, overflow: 'hidden' }}>
        <Pressable accessibilityRole='button' accessibilityState={{ expanded }} onPress={toggle}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', padding: 16, gap: 10, backgroundColor: pressed ? theme.surfaceStrong : 'transparent' })}>
            <View style={{ flex: 1, gap: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
                    {!!method && <Text style={{ color, fontSize: 12, fontWeight: '700' }}>{method}</Text>}
                    <Text style={{ flex: 1, color: theme.text, fontFamily: mono, fontSize: 14, lineHeight: 20 }}>{title}</Text>
                </View>
                {!!summary && <Text style={{ color: theme.textMuted, fontSize: 14, lineHeight: 20 }}>{summary}</Text>}
            </View>
            <Chevron size={18} color={theme.textMuted} />
        </Pressable>
        {expanded && <View style={{ marginHorizontal: 16, paddingVertical: 16, gap: 18, borderTopWidth: 1, borderColor: theme.surfaceBorderSoft }}>
            {children}
        </View>}
    </GlassCard>
}

export function ApiReferenceJson({ value }: { value: unknown }) {
    const theme = useAppTheme()
    const pages = useMemo(() => jsonChunks(value), [value])
    const [page, setPage] = useState(0)
    const current = Math.min(page, pages.length - 1)
    return <View style={{ backgroundColor: theme.backgroundAlt, borderRadius: 12, padding: 12, gap: 8 }}>
        {pages.length > 1 && <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Pressable accessibilityRole='button' accessibilityLabel='Previous JSON page' disabled={!current} onPress={() => setPage(current - 1)} style={{ padding: 10 }}>
                <ChevronLeft size={18} color={current ? theme.text : theme.textSoft} />
            </Pressable>
            <Text style={{ color: theme.textMuted }}>{current + 1} / {pages.length}</Text>
            <Pressable accessibilityRole='button' accessibilityLabel='Next JSON page' disabled={current === pages.length - 1} onPress={() => setPage(current + 1)} style={{ padding: 10 }}>
                <ChevronRight size={18} color={current === pages.length - 1 ? theme.textSoft : theme.text} />
            </Pressable>
        </View>}
        <Text selectable selectionColor={theme.accent} style={{ color: theme.text, fontFamily: mono, fontSize: 12, lineHeight: 18 }}>{pages[current]}</Text>
    </View>
}

function Section({ title, children }: { title: string; children: ReactNode }) {
    const theme = useAppTheme()
    return <View style={{ gap: 8 }}>
        <Text accessibilityRole='header' style={{ color: theme.text, fontSize: 16, fontWeight: '600' }}>{title}</Text>
        {children}
    </View>
}

function ReferenceValue({ document, value, label, follow = true }: { document: ApiDocument; value: unknown; label: string; follow?: boolean }) {
    const theme = useAppTheme()
    const [open, setOpen] = useState(false)
    const Chevron = open ? ChevronDown : ChevronRight
    const resolved = resolveReference(document, value)
    const item = object(resolved.value) ? resolved.value : {}
    const type = object(item.schema) ? text(item.schema.type) : text(item.type)
    const meta = [text(item.in), type, item.required === true && 'Required'].filter(Boolean).join(' · ')
    const description = text(item.description)
    return <View style={{ gap: 8 }}>
        <Pressable accessibilityRole='button' accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 12, backgroundColor: theme.backgroundRaised }}>
            <View style={{ flex: 1, gap: 4 }}>
                <Text style={{ color: theme.text, fontFamily: mono, fontSize: 13 }}>{label}</Text>
                {!!meta && <Text style={{ color: theme.textMuted, fontSize: 13 }}>{meta}</Text>}
                {!!description && <Text style={{ color: theme.textMuted, lineHeight: 20 }}>{description}</Text>}
                {!resolved.resolved && <Text style={{ color: theme.warning }}>Unresolved reference</Text>}
            </View>
            <Chevron size={16} color={theme.textMuted} />
        </Pressable>
        {open && <>
            {!!resolved.reference && <Text selectable style={{ color: theme.textMuted, fontSize: 12 }}>{resolved.reference}</Text>}
            <ApiReferenceJson value={resolved.value} />
            {follow && referencedSchemas(resolved.value).filter(ref => ref !== resolved.reference).map(ref =>
                <ReferenceValue key={ref} document={document} label={ref.split('/').pop() || ref} value={{ $ref: ref }} follow={false} />)}
        </>}
    </View>
}

export function ApiReferenceOperation({ document, row, application = false }: {
    document: ApiDocument; row: ReferenceOperation; application?: boolean
}) {
    const theme = useAppTheme()
    const [expanded, setExpanded] = useState(false)
    const operation = row.operation
    const body = resolveReference(document, operation.requestBody).value
    const responses = object(operation.responses) ? Object.entries(operation.responses) : []
    const example = responseExamples[`${row.method} ${row.path}`]
    const security = application ? undefined : operation.security ?? document.security
    const schemes = object(document.components) && object(document.components.securitySchemes) ? document.components.securitySchemes : {}
    const names = Array.isArray(security) ? [...new Set(security.flatMap(item => object(item) ? Object.keys(item) : []))] : []
    const detail = { color: theme.textMuted, fontSize: 14, lineHeight: 21 }
    return <ApiDisclosure title={row.path} method={row.method} summary={text(operation.summary) || text(operation.operationId)}
        expanded={expanded} toggle={() => setExpanded(!expanded)}>
        {!!text(operation.description) && <Text selectable style={detail}>{text(operation.description)}</Text>}
        <Section title='Authentication'>
            <Text selectable style={detail}>{application ? 'Application authentication applies. Access rules may vary.' : securityLabel(document, operation)}</Text>
            {names.map(name => <ReferenceValue key={name} label={name} document={document} value={schemes[name] ?? { unavailable: name }} />)}
        </Section>
        {Array.isArray(operation.parameters) && operation.parameters.length > 0 && <Section title='Parameters'>
            {operation.parameters.map((parameter, index) => {
                const resolved = resolveReference(document, parameter)
                const name = object(resolved.value) && text(resolved.value.name)
                return <ReferenceValue key={index} label={name || resolved.reference || `Parameter ${index + 1}`} document={document} value={parameter} />
            })}
        </Section>}
        {object(body) && <Section title={body.required === true ? 'Request body · Required' : 'Request body'}>
            {!!text(body.description) && <Text selectable style={detail}>{text(body.description)}</Text>}
            {object(body.content) ? Object.entries(body.content).map(([media, content]) =>
                <ReferenceValue key={media} label={media} document={document} value={object(content) ? content.schema ?? content : content} />)
                : <ReferenceValue label='Body' document={document} value={operation.requestBody} />}
        </Section>}
        <Section title='Responses'>
            {!responses.length && <Text style={detail}>Response schema not specified in this documentation snapshot.</Text>}
            {responses.map(([status, value]) => <ReferenceValue key={status} label={status} document={document} value={value} />)}
        </Section>
        {example && <Section title={`Fictional example · HTTP ${example.status}`}>
            <ApiReferenceJson value={example.body} />
        </Section>}
    </ApiDisclosure>
}
