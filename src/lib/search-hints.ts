export const searchHint = 'Threat actor, company or CVE'
const examples = ['APT29', 'Microsoft', 'CVE-2021-44228', 'Lazarus Group', 'Apple', 'CVE-2024-3094']

export function* searchHints() {
    yield { text: searchHint, delay: 3000 }
    for (;;) {
        for (const example of examples) {
            for (let i = 1; i <= example.length; i++) yield { text: example.slice(0, i), delay: 55 }
            yield { text: example + '...', delay: 3000 }
            for (let i = example.length; i >= 0; i--) yield { text: example.slice(0, i), delay: 32 }
        }
    }
}
