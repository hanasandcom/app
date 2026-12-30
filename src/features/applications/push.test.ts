import { expect, mock, test } from 'bun:test'
import type { AppSettings } from '../../types'

let saved = ''
let granted = false
let receive: (event: unknown) => void = () => {}
const calls: { url: string; body: Record<string,unknown> }[] = []
const account = { userId:'owner',authToken:'mock',apiBaseUrl:'https://api.hanasand.com/api' } as AppSettings
mock.module('expo-notifications',()=>({
    requestPermissionsAsync:async()=>({granted}),
    getExpoPushTokenAsync:async()=>({data:'ExponentPushToken[synthetic_0123456789]'}),
    addNotificationResponseReceivedListener:(cb: typeof receive)=>{receive=cb;return {remove:()=>{}}},
    getLastNotificationResponse:()=>null, clearLastNotificationResponse:()=>{}, DEFAULT_ACTION_IDENTIFIER:'open',
}))
mock.module('expo-constants',()=>({default:{expoConfig:{extra:{servicePush:{ios:true},eas:{projectId:'project'}}}}}))
mock.module('react-native',()=>({Platform:{OS:'ios'}}))
mock.module('expo-crypto',()=>({randomUUID:()=>'synthetic-device'}))
mock.module('expo-secure-store',()=>({
    getItemAsync:async()=>saved, setItemAsync:async (_: string,value: string)=>{saved=value}, deleteItemAsync:async()=>{saved=''},
}))
mock.module('../../lib/api',()=>({apiFetch:async (_: unknown,url: string,init: RequestInit)=>{
    calls.push({url,body:JSON.parse(String(init.body))})
    return Response.json({ok:true})
}}))
const {enablePush,disablePush,pushEnabled,listenPush} = await import('./push')

test('explicit opt-in gates registration and matching generic alerts open a read-only inbox once',async()=>{
    expect(await pushEnabled(account)).toBe(false)
    await expect(enablePush(account)).rejects.toThrow()
    granted=true
    await expect(enablePush({...account,impersonatingUserId:'someone'})).rejects.toThrow()
    expect(calls.length).toBe(0)
    await enablePush(account)
    expect(calls[0].body.consent).toBe(true)
    expect(await pushEnabled(account)).toBe(true)
    expect(await pushEnabled({...account,userId:'another'})).toBe(false)
    expect(saved).not.toContain('ExponentPushToken')
    let opened=0
    const stop=listenPush(account,()=>opened++)
    const tap = (identifier: string,device: string) => receive({actionIdentifier:'open',notification:{
        request:{identifier,content:{data:{kind:'service-alert',device,url:'https://example.test'}}},
    }})
    tap('foreign','other')
    tap('valid','synthetic-device')
    tap('valid','synthetic-device')
    await new Promise(resolve=>setTimeout(resolve,0))
    expect(opened).toBe(1)
    stop?.()
    await disablePush(account)
    expect(calls[1]).toEqual({url:'https://api.hanasand.com/api/mobile-push/remove',body:{device:'synthetic-device'}})
    expect(await pushEnabled(account)).toBe(false)
})
