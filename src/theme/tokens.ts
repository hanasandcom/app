export const themeVariants = {
    obsidian: {
        cursor: { start: '#494947', end: '#171719', edge: '#fffaf0', glow: '#ffefce' },
        isLight: false,
        background: '#0b0c0b',
        backgroundAlt: '#121311',
        backgroundRaised: '#181917',
        surface: '#20211f',
        surfaceStrong: '#292a27',
        surfaceBorder: '#444640',
        surfaceBorderSoft: '#383a35',
        text: '#f1f3ee',
        textMuted: 'rgba(241,243,238,0.72)',
        textSoft: 'rgba(241,243,238,0.46)',
        accent: '#e25b61',
        accentSoft: 'rgba(241,243,238,0.06)',
        accentAlt: '#74806e',
        success: '#87a37a',
        warning: '#c7b777',
        danger: '#d56b6f',
        grid: 'rgba(241,243,238,0.032)',
        ambientPrimary: 'rgba(79,132,105,0.08)',
        ambientSecondary: 'rgba(241,243,238,0.025)',
        ambientNeutral: 'rgba(241,243,238,0.04)',
        shadow: 'rgba(0,0,0,0.42)',
    },
    graphite: {
        cursor: { start: '#505967', end: '#171b23', edge: '#f3f5f8', glow: '#c7deff' },
        isLight: false,
        background: '#101112',
        backgroundAlt: '#17181a',
        backgroundRaised: '#1f2023',
        surface: '#232528',
        surfaceStrong: '#2c2f33',
        surfaceBorder: '#45484e',
        surfaceBorderSoft: '#36393f',
        text: '#f3f5f8',
        textMuted: 'rgba(243,245,248,0.72)',
        textSoft: 'rgba(243,245,248,0.46)',
        accent: '#e25b61',
        accentSoft: 'rgba(243,245,248,0.06)',
        accentAlt: '#8e9695',
        success: '#8ca88e',
        warning: '#c9bc80',
        danger: '#d56b6f',
        grid: 'rgba(243,245,248,0.032)',
        ambientPrimary: 'rgba(120,135,170,0.08)',
        ambientSecondary: 'rgba(155,165,181,0.06)',
        ambientNeutral: 'rgba(243,245,248,0.04)',
        shadow: 'rgba(0,0,0,0.42)',
    },
    light: {
        cursor: { start: '#ffffff', end: '#e3e5e7', edge: '#24262a', glow: '#fff4d6' },
        isLight: true,
        background: '#e3e5e7',
        backgroundAlt: '#e9ebed',
        backgroundRaised: '#f0f1f2',
        surface: '#f5f5f4',
        surfaceStrong: '#e0e2e5',
        surfaceBorder: '#c5c8cc',
        surfaceBorderSoft: '#d5d7da',
        text: '#24262a',
        textMuted: 'rgba(36,38,42,0.72)',
        textSoft: 'rgba(36,38,42,0.50)',
        accent: '#e25b61',
        accentSoft: 'rgba(36,38,42,0.055)',
        accentAlt: '#56645d',
        success: '#38734a',
        warning: '#806b2f',
        danger: '#b53f45',
        grid: 'rgba(36,38,42,0.035)',
        ambientPrimary: 'rgba(95,124,104,0.055)',
        ambientSecondary: 'rgba(36,38,42,0.025)',
        ambientNeutral: 'rgba(36,38,42,0.025)',
        shadow: 'rgba(24,27,30,0.12)',
    },
} as const

export type ThemeMode = 'obsidian' | 'graphite' | 'light'
export type ThemePalette = (typeof themeVariants)[ThemeMode]

export const palette = themeVariants.obsidian

export function getThemePalette(mode: ThemeMode = 'obsidian') {
    return themeVariants[mode] || themeVariants.obsidian
}

export const spacing = {
    xs: 8,
    sm: 12,
    md: 16,
    lg: 20,
    xl: 24,
    xxl: 32,
}

export const radius = {
    sm: 14,
    md: 20,
    lg: 28,
    pill: 999,
}
