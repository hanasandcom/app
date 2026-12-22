import { expect, test } from 'bun:test'
import { visualization, type Scene, type Visualization } from './visualization'
import { geometry } from './sceneGeometry'

const color = '#39aade'
const arrow: import('./visualization').Drawing = {type:'drawing', width:100, height:60, elements:[
    {type:'path', commands:[['M',0,40],['Q',20,30,40,20],['C',50,0,70,0,90,30],['L',80,29],['M',90,30],['L',89,20]],stroke:color},
    {type:'text',text:'Flow',x:5,y:40},
]}
const car: Scene = {type:'scene3d', objects:[
    {type:'box',position:[0,1,0],size:[5,1,2],color},
    ...[-1,1].flatMap(x=>[-1,1].map(z=>({type:'cylinder',position:[x*1.5,.5,z],size:[1,.5,1],rotation:[90,0,0],color:'#303030'} as const as Scene['objects'][number]))),
]}
const cat: Scene = {type:'scene3d', objects:[
    {type:'sphere',position:[0,0,0],size:[2,2,2],color},
    {type:'cone',position:[-.6,.9,0],size:[.5,.7,.4],color},
    {type:'cone',position:[.6,.9,0],size:[.5,.7,.4],color},
    {type:'mesh',vertices:[[0,0,1],[.2,.2,1],[-.2,.2,1]],faces:[[0,1,2]],color:'#ffaaaa'},
]}
const render=(...sections: unknown[])=>visualization('Demo',{version:1,sections})
test('mixes repeated drawings, charts and orbitable solids in order',()=>{
    const sections: Visualization['data']['sections']=[arrow,car,{type:'metrics',items:[{label:'Total',value:45}]},arrow,cat]
    expect(render(...sections)?.data.sections).toEqual(sections)
    for(const s of [car,cat]){
        const buffer=geometry(s)
        expect(buffer.length).toBeGreaterThan(27)
        expect(buffer.length%27).toBe(0)
        expect(buffer.every(n=>Number.isFinite(n)&&Math.abs(n)<=1.00001)).toBe(true)
    }
})
test('rejects invalid faces, extra actions and over-budget shapes',()=>{
    expect(render({...cat,objects:[{...cat.objects[3],faces:[[0,1,3]]}]})).toBeUndefined()
    expect(render({...arrow,action:'run'})).toBeUndefined()
    expect(render(...Array(2).fill({...arrow,elements:Array(65).fill(arrow.elements[0])}))).toBeUndefined()
})
