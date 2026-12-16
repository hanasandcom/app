import { Modal, Pressable, RefreshControl, ScrollView, View } from 'react-native'
import { Text } from './LocalizedText'
import { Check, MoreHorizontal, X } from 'lucide-react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { Organization } from '../lib/profile-api'
import { useAppTheme } from '../theme/context'
import { InlineNotice } from './ui'

export function WorkspacePicker({ open, organizations, selectedId, error, refreshing, onClose, onSelect, onManage, onRefresh }: {
    open: boolean; organizations: Organization[]; selectedId: string; error: string; refreshing: boolean
    onClose: () => void; onSelect: (id: string) => void; onManage: () => void; onRefresh: () => void
}) {
    const theme = useAppTheme()
    const insets = useSafeAreaInsets()
    const options = [{ id: 'personal', name: 'Personal', role: 'Your account' }, ...organizations]
    return <Modal visible={open} transparent animationType='slide' onRequestClose={onClose}>
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: '#0009' }}>
            <Pressable accessibilityLabel='Close workspace selection' style={{ flex: 1 }} onPress={onClose} />
            <View style={{ maxHeight: '75%', padding: 22, paddingBottom: 12 + insets.bottom, gap: 16, borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: theme.backgroundAlt }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text style={{ color: theme.text, fontSize: 22, fontWeight: '700' }}>Switch workspace</Text>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                        <Pressable accessibilityRole='button' accessibilityLabel='Manage organizations' onPress={onManage}
                            style={{ width: 38, height: 38, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.surface }}>
                            <MoreHorizontal color={theme.text} size={20} />
                        </Pressable>
                        <Pressable accessibilityRole='button' accessibilityLabel='Close workspace selection' onPress={onClose}
                            style={{ width: 38, height: 38, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.surface }}>
                            <X color={theme.text} size={19} />
                        </Pressable>
                    </View>
                </View>
                <ScrollView alwaysBounceVertical refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.accent} colors={[theme.accent]} />}>
                    {options.map(item => <Pressable key={item.id} accessibilityRole='button' accessibilityLabel={`Use ${item.name} workspace`} accessibilityState={{ selected: selectedId === item.id }} onPress={() => onSelect(item.id)} style={{ flexDirection: 'row', alignItems: 'center', padding: 16, marginBottom: 8, borderRadius: 16, borderWidth: 1, borderColor: selectedId === item.id ? theme.surfaceBorder : theme.surfaceBorderSoft, backgroundColor: selectedId === item.id ? theme.surfaceStrong : theme.ambientNeutral }}>
                        <View style={{ flex: 1, gap: 5 }}><Text style={{ color: theme.text, fontSize: 15, fontWeight: '700' }}>{item.name}</Text><Text style={{ color: theme.textMuted, fontSize: 12 }}>{item.role || 'Member'}</Text></View>{selectedId === item.id && <Check color={theme.accent} size={18} />}
                    </Pressable>)}</ScrollView>
                {!!error && <InlineNotice message={error} />}
            </View>
        </View>
    </Modal>
}
