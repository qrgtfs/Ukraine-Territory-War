import { readFileSync, accessSync, constants } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { regions } from '../public/regions.js'
import { storage } from './storage.js'
const map=JSON.parse(readFileSync(new URL('../public/map.json',import.meta.url)))
if(regions.length!==27 || !regions.every(r=>map[r.id]?.startsWith('M'))) throw Error('Map incomplete')
const directory=fileURLToPath(new URL('../data/',import.meta.url))
storage(directory)
accessSync(directory,constants.W_OK)
console.log('Game files, map and settings are ready.')
