// Generic verbs belong to the shared assistant. Only explicit device requests leave the app.
export function desktopControlPromptFromText(value: string) {
    const prompt = value.trim()
    const command = /^(?:mac\s+codex\s*:|codex(?:\s*:|\s+))\s*(.+)$/is.exec(prompt)
    if (command) return command[1].trim()
    return /\bon (?:my pc|(?:this|the|my) mac)[.!?]*$/i.test(prompt) ? prompt : ''
}
