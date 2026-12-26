import { expect, test } from 'bun:test'
import { assistantNavigation } from './assistant-navigation'

test('the shortcut and main chat navigate locally and preserve Intel queries', () => {
    expect(assistantNavigation('Go to the images tab')).toEqual({ page: 'Images' })
    expect(assistantNavigation('Go to the AI page')).toEqual({ page: 'Home' })
    expect(assistantNavigation('Åpne bilder')).toEqual({ page: 'Images' })
    for (const command of ['Look up APT29', 'Can you look up APT29?', 'Slå opp APT29', 'Find APT29 in Intel']) {
        expect(assistantNavigation(command)).toEqual({ page: 'Intelligence', query: 'APT29' })
    }
})

test('mail, service and VM tasks stay in chat for tool execution', () => {
    for (const command of ['Show me the photoshoot mail', 'Look up the email about photos', 'Look up the photoshoot mail', 'Start VM Alpha',
        'Look up service foo', 'Open the latest attachment', 'Search my mail', 'Add these images to my library']) {
        expect(assistantNavigation(command)).toBeUndefined()
    }
})

test('real workspaces open directly and old dashboard requests lead to Menu', () => {
    expect(assistantNavigation('Open Studio')).toEqual({ page: 'studio' })
    expect(assistantNavigation('Open projects')).toEqual({ page: 'projects' })
    expect(assistantNavigation('Open repositories')).toEqual({ page: 'projects' })
    expect(assistantNavigation('Open dashboard')).toEqual({ page: 'Explore' })
})
