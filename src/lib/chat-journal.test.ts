import {test,expect,mock} from 'bun:test'
import * as fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'

const root=process.env.JOURNAL_FIXTURE || fs.mkdtempSync(join(tmpdir(),'journal-'))
class Entry {
    uri:string
    constructor(parent:string|Entry,name=''){this.uri=join(typeof parent==='string'?parent:parent.uri,name)}
    get exists(){return fs.existsSync(this.uri)}
    get size(){return fs.statSync(this.uri).size}
    get name(){return this.uri.split('/').at(-1)}
    create(){fs.mkdirSync(this.uri,{recursive:true})}
    write(data:string){fs.writeFileSync(this.uri,data)}
    textSync(){return fs.readFileSync(this.uri,'utf8')}
    base64Sync(){return fs.readFileSync(this.uri,'base64')}
    copy(to:Entry){fs.copyFileSync(this.uri,to.uri)}
    move(to:Entry){fs.renameSync(this.uri,to.uri)}
    delete(){fs.unlinkSync(this.uri)}
    list(){return fs.readdirSync(this.uri).map(name=>new Entry(this,name))}
}
mock.module('expo-file-system',()=>({Directory:Entry,File:Entry,Paths:{document:root}}))
mock.module('expo-crypto',()=>({randomUUID}))
const {record,copyFiles,acknowledge,pending,restoreFiles}=await import('./chat-journal')
test('a killed process leaves the original IDs and attachments until acknowledgement',async()=>{
    if(process.env.JOURNAL_FIXTURE){
        const source=new Entry(root,'input')
        source.write('binary attachment')
        const images=copyFiles(['image/png','application/pdf'].map(mimeType=>({uri:source.uri,name:'file',mimeType,dataUrl:''})))
        record({scope:'alice',chat:'chat',id:'one',answer:'reply',text:'hello',created:1,images,fresh:false})
        source.delete()
        process.kill(process.pid,'SIGKILL')
        return
    }
    const child=Bun.spawn([process.execPath,'test',import.meta.path],{env:{...process.env,JOURNAL_FIXTURE:root},stderr:'pipe'})
    await child.exited
    expect(child.signalCode).toBe('SIGKILL')
    expect(pending('bob')).toHaveLength(0)
    const [saved]=pending('alice')
    expect(saved.id).toBe('one')
    expect(saved.answer).toBe('reply')
    expect(restoreFiles(saved.images)[0].dataUrl).toContain('YmluYXJ5')
    expect(new Entry(saved.images[1].uri!).textSync()).toBe('binary attachment')
    record({...saved,uploaded:[]})
    expect(pending('alice')).toHaveLength(1)
    expect(pending('alice')[0].uploaded).toEqual([])
    acknowledge(saved)
    expect(pending('alice')).toHaveLength(0)
    fs.rmSync(root,{recursive:true,force:true})
})
