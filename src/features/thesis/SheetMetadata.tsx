import { ScrollMore } from '../../components/ScrollMore'
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { tables, type Sheet } from './workspace'
import { ThesisText } from './ui'

export function SheetMetadata({ sheet }: { sheet: Sheet }) {
    const [limit, setLimit] = useState(100)
    const [details, setDetails] = useState(false)
    return (
        <View style={{ gap: 8 }}>
            <Pressable accessibilityRole='button' accessibilityState={{ expanded: details }} onPress={() => setDetails(!details)} style={{ paddingVertical: 10 }}>
                <ThesisText muted>{details ? 'Hide sheet settings' : 'Sheet settings'}</ThesisText>
            </Pressable>
            {details && <>
                <ThesisText muted>Tables {sheet.settings?.insertTable !== false ? 'on' : 'off'} · History {sheet.settings?.history !== false ? 'on' : 'off'} · Code review {(sheet.settings?.codeReview ?? sheet.name?.toLowerCase() === 'code') ? 'on' : 'off'}</ThesisText>
                {tables(sheet.body).map((table, index) => (
                    <ThesisText key={index} muted>Table {index + 1} · Widths {table.data.widths.join(', ') || 'auto'} · Heights {table.data.heights.join(', ') || 'auto'}</ThesisText>
                ))}
            </>}
            {sheet.activityLog && <>
                <ThesisText heading>Activity · {sheet.activityLog.activities.length}</ThesisText>
                {sheet.activityLog.activities.slice(0, limit).map(activity => (
                    <View key={activity.id} style={{ gap: 4 }}>
                        <ThesisText>{activity.date} · {activity.hours} h · {activity.category}</ThesisText>
                        <ThesisText>{activity.description}</ThesisText>
                    </View>
                ))}
                {sheet.activityLog.activities.length > limit && <ScrollMore load={() => setLimit(limit + 100)} />}
            </>}
        </View>
    )
}
