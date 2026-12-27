// Registers the skill without opening the app: node skill/register.mjs
import {registration} from './registration.mjs'

const installer=registration()
try {
  const state=installer.inspect()
  if(state==='incomplete')throw Error('Some skill files are missing')
  if(state==='conflict' || state==='previous')throw Error('Another registration already exists and was not changed: '+installer.dest)
  installer.install(state)
  console.log('Registered: '+installer.dest)
} catch(e) {
  console.error(e.message)
  process.exitCode=1
}
