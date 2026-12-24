import { Pressable } from 'react-native'
import { UserRound } from 'lucide-react-native'
import { useAppTheme } from '../theme/context'

export function ProfileButton({ label, onPress }: { label: string; onPress: () => void }) {
    const theme = useAppTheme()
    return <Pressable accessibilityRole='button' accessibilityLabel={label} hitSlop={6} onPress={onPress} style={{
        width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: theme.surfaceBorder,
        alignItems: 'center', justifyContent: 'center', backgroundColor: 'transparent',
    }}>
        <UserRound size={20} color={theme.text} />
    </Pressable>
}
