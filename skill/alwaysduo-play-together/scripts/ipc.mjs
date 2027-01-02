// Local AD1 transport. Only the port is discovery metadata. The session
// credential is separate, private, ephemeral and never part of CLI output.
import {connect} from 'node:net'
import {randomUUID} from 'node:crypto'
import {join,basename,dirname} from 'node:path'
import {lstat,readFile,writeFile,mkdir,readdir,unlink} from 'node:fs/promises'
import {setTimeout as sleep} from 'node:timers/promises'

async function privateDirectory(dir){
  const st=await lstat(dir)
  if(!st.isDirectory() || (process.getuid && (st.uid!==process.getuid() || (st.mode&0o077))))
    throw Error('Unsafe IPC directory')
}

function exchange(port,key,command,{body,timeout=1400}={}){
  return new Promise((resolve,reject)=>{
    const socket=connect({host:'127.0.0.1',port})
    const chunks=[]
    let size=0,sent=false
    const fail=()=>{socket.destroy();reject(Object.assign(Error('Local IPC unavailable'),{sent}))}
    const max=command.startsWith('latest ')?8388608+65540:command.startsWith('image ')?8388608:1048576
    socket.setTimeout(timeout,fail)
    socket.on('error',fail)
    socket.on('connect',()=>{
      sent=true
      socket.write('AD1 '+key+' '+command+'\n')
      if(body?.length)socket.write(body)
    })
    socket.on('data',data=>{
      size+=data.length
      if(size>max+4)return fail()
      chunks.push(data)
    })
    socket.on('end',()=>{
      const data=Buffer.concat(chunks)
      if(size<4 || data.readUInt32BE()!==size-4)return fail()
      resolve(data.subarray(4))
    })
  })
}

export async function localPeer(dir,sessionKey){
  const endpoint=join(dir,'ipc-v1')
  const stat=await lstat(endpoint).catch(e=>{if(e.code!=='ENOENT')throw e})
  if(!stat)return null
  await privateDirectory(dir)
  const secret=join(dir,'access.key')
  if(!stat.isFile() || stat.size>5)throw Error('Invalid IPC endpoint')
  const port=Number(await readFile(endpoint,'ascii'))
  let key=sessionKey
  const credential=await lstat(secret).catch(e=>{if(e.code!=='ENOENT')throw e})
  if(key===undefined){
    if(!credential)return null // Dedicated MCP session
    if(!credential.isFile() || credential.size!==64)throw Error('Invalid credential')
    key=await readFile(secret,'ascii')
  }else if(credential)return null // Never attach a named client to the general CLI
  if(!Number.isInteger(port)||port<1024||port>65535||!/^[a-f0-9]{64}$/.test(key))
    throw Error('Invalid IPC endpoint')
  async function ask(command){
    for(let i=0;;i++){
      try{return await exchange(port,key,command)}
      catch(e){
        if(command.startsWith('next ') || command.startsWith('latest ') || i>=2 || !await lstat(endpoint).catch(()=>null))throw e
        await sleep(50*(i+1))
      }
    }
  }
  // No retry. An action must never run twice, so the caller decides by error.sent.
  const once=(command,options)=>exchange(port,key,command,options)
  const gallery=join(dirname(dir),'.client','images')
  async function image(suffix){
    if(!/^(?:[0-9]+|replay-[a-f0-9]{32})$/.test(String(suffix)))return null
    return saveImage(await ask('image '+suffix))
  }
  async function saveImage(bytes){
    if(bytes.length>8388608 || bytes.length<4 || bytes.readUInt16BE()!==0xffd8 || bytes.readUInt16BE(bytes.length-2)!==0xffd9)return null
    await mkdir(gallery,{recursive:true,mode:0o700})
    await privateDirectory(gallery)
    // CLI-only cache. Locks, failed housekeeping and old files are harmless.
    for(const name of await readdir(gallery).catch(()=>[])){
      const match=/^ad-(\d{13})-[a-f0-9-]{36}\.jpg$/.exec(name)
      if(match && Date.now()-Number(match[1])>15*60*1000)await unlink(join(gallery,name)).catch(()=>{})
    }
    for(let attempt=0;;attempt++){
      const path=join(gallery,'ad-'+Date.now()+'-'+randomUUID()+'.jpg')
      try{await writeFile(path,bytes,{mode:0o600,flag:'wx'});return path}
      catch(e){if(attempt)throw e;await sleep(60)}
    }
  }
  return {ask,once,image,saveImage,session:basename(dir).split('-')[1]}
}
