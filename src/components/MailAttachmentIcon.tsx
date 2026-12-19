import { File, FileArchive, FileSpreadsheet, FileText, Files, Image, Music, Video } from 'lucide-react-native'
import Svg, { Path, Text } from 'react-native-svg'
import type { attachmentKind } from '../lib/mail-attachment-kind'

const icons = { image: Image, archive: FileArchive, audio: Music, video: Video, sheet: FileSpreadsheet, document: FileText, mixed: Files, file: File }

export function MailAttachmentIcon({ kind, color }: { kind: NonNullable<ReturnType<typeof attachmentKind>>; color: string }) {
    if (kind === 'pdf') return <Svg width={23} height={23} viewBox='0 0 24 24'>
        <Path d='M5 11V4Q5 2 7 2H14L19 7V11M14 2V7H19M5 20Q5 22 7 22H17Q19 22 19 20' fill='none' stroke={color} strokeWidth={1.8} strokeLinejoin='round' strokeLinecap='round' />
        <Text x={12} y={18} textAnchor='middle' fontWeight='700' fontSize={8} fill={color}>PDF</Text>
    </Svg>
    const Icon = icons[kind]
    return <Icon size={20} color={color} />
}
