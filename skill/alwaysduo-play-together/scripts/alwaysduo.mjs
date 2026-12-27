#!/usr/bin/env node
import {main} from './client.mjs'
import {finalizeWatch} from './window-watch.mjs'

try{console.log(JSON.stringify(finalizeWatch(await main(process.argv.slice(2)))))}
catch(e){console.log(JSON.stringify({status:'error',error:e.message}));process.exitCode=1}
