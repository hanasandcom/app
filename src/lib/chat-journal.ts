import { Directory, File, Paths } from 'expo-file-system'
import { randomUUID } from 'expo-crypto'
import type { AiPromptImage, AiPromptAttachment } from './ai-workspace'

export type Send = {
    id:string; answer:string; scope:string; chat:string; text:string; created:number
    images:AiPromptImage[]; uploaded?:AiPromptAttachment[]; fresh:boolean
}
function folder() {
    const dir = new Directory(Paths.document,'ai-outbox-v1')
    dir.create({idempotent:true,intermediates:true})
    return dir
}
export function copyFiles(images:AiPromptImage[]) {
    return images.map(image=>{
        if (!image.uri) throw new Error('Attachment unavailable.')
        const file = new File(folder(),randomUUID()+'.bin')
        new File(image.uri).copy(file)
        if (!file.exists || !file.size) throw new Error('Attachment was not saved.')
        return {...image,uri:file.uri,dataUrl:'',size:file.size}
    })
}
export function restoreFiles(images:AiPromptImage[]) {
    return images.map(image=>({...image,dataUrl:image.mimeType.startsWith('image/') ?
        'data:'+image.mimeType+';base64,'+new File(image.uri!).base64Sync() : ''}))
}
export function record(send:Send) {
    const dir=folder()
    const temp=new File(dir,randomUUID()+'.tmp')
    const body=JSON.stringify(send)
    temp.write(body)
    if(temp.textSync()!==body) throw new Error('Message could not be saved.')
    temp.move(new File(dir,send.id+(send.uploaded?'.ready':'.json')))
    return send
}
export function pending(scope:string):Send[] {
    const dir=folder()
    return dir.list().filter(f=>f.name.endsWith('.json')).map(f=>{
        const ready=new File(dir,f.name.replace(/\.json$/,'.ready'))
        return JSON.parse((ready.exists?ready:new File(f.uri)).textSync()) as Send
    }).filter(s=>s.scope===scope).sort((a,b)=>a.created-b.created)
}
export function acknowledge(send:Send) {
    const dir=folder()
    for(const file of [new File(dir,send.id+'.json'),new File(dir,send.id+'.ready'),...send.images.map(i=>new File(i.uri!))])
        if(file.exists) file.delete()
}
