export function pageSwipe(start: number, dx: number, dy: number) {
    if (Math.abs(dx) < 68 || Math.abs(dx) < Math.abs(dy) * 2.5) return null
    if (start <= 32 && dx > 0) return 'back'
    return dx > 0 ? -1 : 1
}
