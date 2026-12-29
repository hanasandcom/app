import {useEffect,useRef,useState} from 'react'

type BlobRef={id:string;name:string;type:string;parts:number}
type Draft<F>={text:string;files:F[]}
export type Saved<F>=Draft<F>&{revision:string;base:string;dirty:boolean;refs?:BlobRef[]}
type Port<F>={
    uuid:()=>string
    read:()=>Promise<Saved<F>|undefined>
    write:(draft:Saved<F>)=>Promise<void>
    request:(suffix:string,body?:unknown)=>Promise<{revision:string;data:string;body?:{files:BlobRef[];text:string}}>
    encode:(file:F)=>Promise<{data:string;name:string;type:string}>
    decode:(ref:BlobRef,data:string)=>Promise<F>
    apply:(value:Draft<F>)=>void
    warn?:(text:string)=>void
}
const size=393216
export function draftSession<F>(port:Port<F>) {
    let current:Saved<F>|undefined
    let stopped=false, running=false, changed=false
    let rerun=false
    let writes=Promise.resolve()
    let timer:ReturnType<typeof setTimeout>
    const store=(value:Saved<F>)=>{
        current=value
        writes=writes.catch(()=>{}).then(()=>port.write(value))
        void writes.catch(()=>port.warn?.('Draft storage failed. Keep this window open.'))
    }
    const ready=port.read().then(saved=>{
        if(!changed && !stopped && saved){
            current=saved
            port.apply(saved)
        }
    }).catch(()=>port.warn?.('Could not restore the local draft.'))
    async function sync(){
        if(running){rerun=true;return}
        running=true
        try{
            clearTimeout(timer)
            await ready
            await writes
            if(stopped && !current?.dirty)return
            const start=current
            const remote=await port.request(start?'?since='+encodeURIComponent(start.base):'')
            if(start!==current)return
            if(start?.dirty){
                if(remote.revision!==start.base && remote.revision!==start.revision){
                    if(!stopped)port.warn?.('Draft changed elsewhere. Your edits are saved locally. Edit again to replace the remote draft.')
                    // Only a further explicit edit can supersede the other device.
                    conflict=remote.revision
                    return
                }
                const refs:BlobRef[]=[]
                if(remote.revision!==start.revision){
                    for(const [i,file] of start.files.entries()){
                        if(start.refs?.[i]) { refs.push(start.refs[i]);continue }
                        const {name,type,data}=await port.encode(file)
                        const id=start.revision+'-'+i
                        const parts=Math.max(1,Math.ceil(data.length/size))
                        for(let part=0;part<parts;part++){
                            if(current?.files!==start.files)return
                            await port.request('?file='+id+'&part='+part,{data:data.slice(part*size,(part+1)*size)})
                        }
                        refs.push({name,type,id,parts})
                    }
                    if(current!==start){
                        if(current?.files===start.files)current.refs=refs
                        return
                    }
                    await port.request('',{base:start.base,revision:start.revision,text:start.text,files:refs})
                }
                if(!stopped)port.warn?.('')
                if(current===start)store({...start,base:start.revision,dirty:false,refs:refs.length?refs:undefined})
                else if(current)store({...current,base:start.revision,refs:current.files===start.files?refs:undefined})
            }else if(remote.body && !stopped){
                const files:F[]=[]
                for(const ref of remote.body.files as BlobRef[]){
                    let data=''
                    for(let part=0;part<ref.parts;part++){
                        if(stopped || changed && current!==start)return
                        data+=(await port.request('?file='+encodeURIComponent(ref.id)+'&part='+part)).data
                    }
                    files.push(await port.decode(ref,data))
                }
                if(current!==start || stopped)return
                if(!start && !remote.revision)return
                const restored={files,text:remote.body.text,base:remote.revision,revision:remote.revision,dirty:false,refs:remote.body.files}
                store(restored)
                port.apply(restored)
            }
        }catch{
            if(!stopped && current?.dirty)port.warn?.('Draft saved locally. Retrying sync.')
        }finally{
            running=false
            if(rerun){rerun=false;void sync()}
            else if(!stopped)timer=setTimeout(sync,current?.dirty?1500:3500)
        }
    }
    let conflict:string|undefined
    void sync()
    return {
        edit(value:Draft<F>){
            changed=true
            const same=current && current.files.length===value.files.length && current.files.every((f,i)=>f===value.files[i])
            store({...value,files:same?current!.files:value.files,refs:same?current!.refs:undefined,
                dirty:true,revision:port.uuid(),base:conflict??current?.base??''})
            conflict=undefined
            clearTimeout(timer)
            timer=setTimeout(sync,350)
        },
        close(){stopped=true;clearTimeout(timer);if(current?.dirty)void sync()},
        sync,
    }
}

export function useSharedDraft<F>(key:string,port:Port<F>){
    const session=useRef<ReturnType<typeof draftSession<F>>|null>(null)
    const [warning,warn]=useState('')
    useEffect(()=>{
        warn('')
        if(!key)return
        const instance=draftSession({...port,warn})
        session.current=instance
        return ()=>{session.current=null;instance.close()}
    },[key])
    return {warning,edit:(text:string,files:F[])=>session.current?.edit({text,files})}
}
