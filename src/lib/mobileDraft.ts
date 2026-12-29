import {File,Directory,Paths} from 'expo-file-system'
import {randomUUID} from 'expo-crypto'
import type {AppSettings} from '../types'
import {draftRequest,type AiPromptImage} from './ai-workspace'
import {useSharedDraft,type Saved} from './sharedDraft'
import {useRef} from 'react'

export function useMobileDraft(settings:AppSettings,scope:string,chat:string,apply:(text:string,files:AiPromptImage[])=>void) {
    const latest=useRef(settings)
    latest.current=settings
    const key=chat && settings.userId && !settings.impersonationToken ? JSON.stringify([scope,chat]) : ''
    function folder(){
        const dir=new Directory(Paths.document,'ai-drafts-v1')
        dir.create({intermediates:true,idempotent:true})
        return dir
    }
    function read(){
        const rows=folder().list().filter(f=>f.name.endsWith('.json'))
        return rows.map(f=>({file:f,...JSON.parse(new File(f.uri).textSync()) as {key:string;at:number;draft:Saved<AiPromptImage>}}))
            .filter(row=>row.key===key).sort((a,b)=>b.at-a.at)
    }
    return useSharedDraft<AiPromptImage>(key,{
        uuid:randomUUID,
        request:(suffix,body)=>draftRequest(latest.current.userId===settings.userId?latest.current:settings,chat,suffix,body),
        read:async()=>read()[0]?.draft,
        write:async draft=>{
            const previous=read()
            const temp=new File(folder(),randomUUID()+'.tmp')
            const files=draft.files.map(({dataUrl,preview,...item})=>({...item,dataUrl:''}))
            temp.write(JSON.stringify({key,at:Date.now(),draft:{...draft,files}}))
            temp.move(new File(folder(),randomUUID()+'.json'))
            for(const row of previous){
                row.file.delete()
                for(const old of row.draft.files)if(old.uri && old.uri.startsWith(folder().uri) && !files.some(f=>f.uri===old.uri)){
                    const file=new File(old.uri)
                    if(file.exists)file.delete()
                }
            }
        },
        encode:async f=>({name:f.name,type:f.mimeType,data:new File(f.uri!).base64Sync()}),
        decode:async(ref,data)=>{
            const file=new File(folder(),randomUUID()+'.bin')
            file.write(data,{encoding:'base64'})
            return {name:ref.name,mimeType:ref.type||'application/octet-stream',uri:file.uri,size:file.size,dataUrl:''}
        },
        apply:value=>apply(value.text,value.files),
    })
}

export function keepDraftFile(image:AiPromptImage){
    const dir=new Directory(Paths.document,'ai-drafts-v1')
    dir.create({intermediates:true,idempotent:true})
    const file=new File(dir,randomUUID()+'.bin')
    new File(image.uri!).copy(file)
    return {...image,uri:file.uri}
}
