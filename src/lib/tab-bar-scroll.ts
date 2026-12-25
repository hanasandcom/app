// iOS reports negative offsets while rubber-banding. Returning to zero is
// still at the top, even if the last scroll event was a large jump.
export function tabBarCollapseChange(previous: number | null, offset: number, inverted: boolean) {
    if (!inverted && offset <= 12) return false
    if (previous === null) return
    const delta = inverted ? previous - offset : offset - Math.max(0, previous)
    if (delta > 7) return true
    if (delta < -7) return false
}
