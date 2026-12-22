import type { Scene, Vec } from './visualization'

// Interleaved position, face normal and color for a depth-tested triangle list.
export function geometry(scene: Scene) {
    const buffer: number[] = []
    const min = [Infinity, Infinity, Infinity], max = min.map(n => -n)
    for (const object of scene.objects) {
        const normals = new Map<Vec,number[]>()
        const color = [1,3,5].map(i => parseInt(object.color.slice(i,i+2),16)/255)
        function triangle(a: Vec,b: Vec,c: Vec) {
            const [x,y,z] = b.map((n,i)=>n-a[i])
            const [u,v,w] = c.map((n,i)=>n-a[i])
            const normal = [y*w-z*v,z*u-x*w,x*v-y*u]
            const length = Math.hypot(...normal)
            if (!length) return
            for (const point of [a,b,c]) {
                point.forEach((n,i)=>{ min[i]=Math.min(min[i],n); max[i]=Math.max(max[i],n) })
                const direction = normals.get(point) ?? normal
                const magnitude = Math.hypot(...direction) || 1
                buffer.push(...point,...direction.map(n=>n/magnitude),...color)
            }
        }
        if (object.type==='mesh') {
            for (const [i,j,k] of object.faces) triangle(object.vertices[i],object.vertices[j],object.vertices[k])
            continue
        }
        const {position,size,rotation=[0,0,0],type} = object
        const transform = (x: number,y: number,z: number,normal=false): Vec => {
            const p=[x,y,z].map((n,i)=>normal?n/size[i]:n*size[i]/2)
            rotation.forEach((degrees,i)=>{
                const a=(i+1)%3,b=(i+2)%3,r=degrees*Math.PI/180
                const s=Math.sin(r),c=Math.cos(r),first=p[a]
                p[a]=first*c-p[b]*s
                p[b]=first*s+p[b]*c
            })
            if (normal) return p as Vec
            const point = p.map((n,i)=>n+position[i]) as Vec
            if (type==='sphere') normals.set(point,transform(x,y,z,true))
            return point
        }
        const sphere=type==='sphere', sides=type==='box'?4:20, layers=sphere?12:1
        function ring(i: number,j: number) {
            const angle=2*Math.PI*i/sides, latitude=Math.PI*(j/layers-.5)
            if (type==='box') return transform([1,-1,-1,1][i%4],j*2-1,[1,1,-1,-1][i%4])
            const radius=sphere?Math.cos(latitude):type==='cone'?1-j:1
            return transform(radius*Math.cos(angle),sphere?Math.sin(latitude):j*2-1,radius*Math.sin(angle))
        }
        for(let i=0;i<sides;i++) {
            for(let j=0;j<layers;j++){
                const a=ring(i,j),b=ring(i+1,j),c=ring(i+1,j+1),d=ring(i,j+1)
                triangle(a,b,c)
                triangle(c,d,a)
            }
            if(!sphere) {
                triangle(transform(0,-1,0),ring(i+1,0),ring(i,0))
                triangle(transform(0,1,0),ring(i,1),ring(i+1,1))
            }
        }
    }
    const diameter=Math.hypot(...max.map((n,i)=>n-min[i])) || 1
    for(let i=0;i<buffer.length;i+=9) for(let j=0;j<3;j++) buffer[i+j]=(2*buffer[i+j]-min[j]-max[j])/diameter
    return buffer
}
