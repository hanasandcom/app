import { useMemo, useRef, useState } from 'react'
import { Expand, Shrink, ZoomIn, ZoomOut, RotateCcw, Plus, Network, LayoutGrid } from 'lucide-react-native'
import { IconAction } from '../../components/CompactControls'
import { IncrementalRows } from '../../components/IncrementalRows'
import { Text } from '../../components/LocalizedText'
import { Pressable, ScrollView, View } from 'react-native'
import Svg, { G, Line, Rect, Text as SvgText } from 'react-native-svg'
import { useAppTheme } from '../../theme/context'
import type { SourceNode } from './api'
import { Actions, ThesisField, ThesisText } from './ui'

export function dependencyNeighborhood(nodes: SourceNode[], selected: string, limit: number) {
    const byId = new Map(nodes.map(node => [node.id, node]))
    const focus = byId.get(selected)
    if (!focus) return { focus: null, dependencies: [], dependents: [], hasMore: false }
    const dependencies = focus.dependencies.map(id => byId.get(id)).filter((node): node is SourceNode => !!node)
    const dependents = nodes.filter(node => node.dependencies.includes(selected))
    return { focus, dependencies: dependencies.slice(0, limit), dependents: dependents.slice(0, limit),
        hasMore: dependencies.length > limit || dependents.length > limit }
}
export function DependencyGraph({ nodes, selected, onSelect }: { nodes: SourceNode[]; selected: string; onSelect: (id: string) => void }) {
    const theme = useAppTheme()
    const [zoom, setZoom] = useState(1), [limit, setLimit] = useState(12), [overview, setOverview] = useState(false), [expanded, setExpanded] = useState(false), [query, setQuery] = useState('')
    const horizontal = useRef<ScrollView>(null), vertical = useRef<ScrollView>(null)
    const model = useMemo(() => dependencyNeighborhood(nodes, selected, limit), [nodes, selected, limit])
    const summary = overview || !model.focus
    const term = query.trim().toLowerCase()
    const matches = term ? nodes.filter(node => (node.title + ' ' + node.file).toLowerCase().includes(term)) : []
    const canExpand = summary ? nodes.length > limit : model.hasMore
    const positioned = summary ? nodes.slice(0, limit).map((node, index) => ({ node, x: (index % 3) * 310 + 10, y: Math.floor(index / 3) * 80 + 20 })) : [
        { node: model.focus!, x: 330, y: 40 },
        ...model.dependents.map((node, i) => ({ node, x: 10, y: i * 80 + 40 })),
        ...model.dependencies.map((node, i) => ({ node, x: 650, y: i * 80 + 40 })),
    ]
    const byId = new Map(positioned.map(node => [node.node.id, node]))
    const height = Math.max(240, ...positioned.map(node => node.y + 90))
    function focus(id: string) { onSelect(id); setOverview(false); setZoom(1); horizontal.current?.scrollTo({ x: 0, animated: false }); vertical.current?.scrollTo({ y: 0, animated: false }) }
    return <View style={{ gap: 10 }}>

        <Actions>
            <IconAction icon={summary ? Network : LayoutGrid} label={summary ? 'Selected connections' : 'Overview'}
                disabled={!model.focus} onPress={() => setOverview(!summary)} />
            <IconAction icon={ZoomOut} label='Zoom out' disabled={zoom <= 0.25} onPress={() => setZoom(z => Math.max(0.25, z / 1.25))} />
            <IconAction icon={ZoomIn} label='Zoom in' disabled={zoom >= 4} onPress={() => setZoom(z => Math.min(4, z * 1.25))} />
            <IconAction icon={RotateCcw} label='Reset zoom' onPress={() => setZoom(1)} />
            <IconAction icon={expanded ? Shrink : Expand} label={expanded ? 'Minimize diagram' : 'Expand diagram'} onPress={() => setExpanded(!expanded)} />
            {canExpand && <IconAction icon={Plus} label='More connections' onPress={() => setLimit(v => v + 12)} />}
        </Actions>
        <ThesisField label='Find source' value={query} onChange={setQuery} />
        {!!term && !matches.length && <ThesisText muted>No matches</ThesisText>}
        {!!term && <IncrementalRows key={term} rows={matches} render={node =>
            <Pressable key={node.id} accessibilityRole='button' style={{ minHeight: 44, justifyContent: 'center', gap: 3 }}
                onPress={() => { focus(node.id); setQuery('') }}>
                <Text style={{ color: theme.text, fontWeight: '600' }}>{node.title}</Text>
                <Text numberOfLines={1} ellipsizeMode='middle' style={{ color: theme.textMuted, fontSize: 12 }}>{node.file}</Text>
            </Pressable>} />}
        <ScrollView ref={vertical} style={{ height: expanded ? 620 : 330 }} nestedScrollEnabled>

            <ScrollView ref={horizontal} horizontal nestedScrollEnabled>

                <Svg
                    width={970 * zoom}
                    height={height * zoom}
                    viewBox={`0 0 970 ${height}`}
                    accessibilityLabel='Source dependency diagram'
                >
                    {positioned.flatMap(from => from.node.dependencies.filter(id => byId.has(id)).map(id => { const to = byId.get(id)!; return <Line
                        key={`${from.node.id}:${id}`}
                        x1={from.x + 140}
                        y1={from.y + 25}
                        x2={to.x + 140}
                        y2={to.y + 25}
                        stroke={theme.accentAlt}
                        strokeWidth={1.5}
                    /> }))}
                    {positioned.map(({ node, x, y }) => <G key={node.id} onPress={() => focus(node.id)} accessibilityLabel={`Select source ${node.title}`}>
                        <Rect
                            x={x}
                            y={y}
                            width={280}
                            height={52}
                            rx={8}
                            fill={theme.surfaceStrong}
                            stroke={selected === node.id ? theme.accent : theme.surfaceBorder}
                        />
                        <SvgText x={x + 10} y={y + 22} fill={theme.text} fontSize={12}>{node.title.slice(0, 35)}</SvgText>
                        <SvgText x={x + 10} y={y + 40} fill={theme.textMuted} fontSize={10}>{node.kind} · {node.dependencies.length} dependencies</SvgText>
                    </G>)}
                </Svg>
            </ScrollView>
        </ScrollView>
    </View>
}
