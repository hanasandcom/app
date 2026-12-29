import {test,expect} from 'bun:test'
import {draftSession,type Saved} from './sharedDraft'
test('restart offline, reconnect, continue on another device with binary attachments, reject stale edits',async()=>{
    type F={name:string;type:string;data:string}
    let cloud={revision:'',body:{text:'',files:[]}}
    const parts=new Map<string,string>()
    let offline=true
    const local=new Map<string,Saved<F>>()
    let warning=''
    let screen:{text:string;files:F[]}={text:'',files:[]}
    const device=(key:string)=>draftSession<F>({
        uuid:()=>crypto.randomUUID(),
        read:async()=>local.get(key),
        write:async value=>{local.set(key,structuredClone(value))},
        warn:text=>{warning=text},
        apply:draft=>{screen=draft},
        encode:async f=>f,decode:async (ref,data)=>({name:ref.name,type:ref.type,data}),
        request:async (suffix,body:any)=>{
            if(offline)throw Error()
            if(suffix.startsWith('?file')){
                if(body)parts.set(suffix,body.data)
                return {revision:'',data:parts.get(suffix)!}
            }
            if(body){
                expect(body.base).toBe(cloud.revision)
                cloud={revision:body.revision,body:{text:body.text,files:body.files}}
            }
            return {...cloud,data:''}
        }
    })
    const draft={text:'unsent',files:[{name:'p.png',type:'image/png',data:'a'.repeat(500000)},{name:'x.pdf',type:'application/pdf',data:'AAEC/w=='}]}
    const wait=()=>new Promise(resolve=>setTimeout(resolve,20))
    const first=device('one')
    first.edit(draft)
    await wait()
    first.close()
    const restart=device('one')
    await wait()
    expect(screen.files).toEqual(draft.files)
    offline=false
    await restart.sync()
    expect(cloud.body.text).toBe('unsent')
    const second=device('two')
    await wait()
    expect(local.get('two')?.files).toEqual(draft.files)
    second.edit({...screen,text:'newer'})
    await second.sync()
    restart.edit({...draft,text:'stale'})
    await restart.sync()
    expect(cloud.body.text).toBe('newer')
    expect(warning).toContain('changed elsewhere')
    expect(local.get('one')?.text).toBe('stale')
    first.close()
    restart.close()
    second.close()
})
