// From repository root: npm install --prefix tests/browser --no-save esbuild@0.28.2 playwright-core@1.66.1
// CHROMIUM_PATH=/usr/bin/chromium node tests/browser/workflows.mjs
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

const fixture = `
import {createRoot} from 'react-dom/client'
import Packing from './components/packing/PackingListClient'
import MapPicker from './components/map/LocationPicker'
import Profile from './app/profile/page'
import Chat from './components/chat/ChatClient'
import Members from './components/trips/MemberList'

const user = {id:'me', name:'Jo'}
const peer = {id:'them', name:'Alice'}
const claim = {id:'mine', item_id:'kit', user_id:user.id, quantity_claimed:1, confirmed:true, users:user}
const peerClaim = {...claim, id:'other', user_id:peer.id, users:peer}
const item = {id:'kit', category:'Kitchen', name:'Fuel', quantity:6, base_quantity:2, item_type:'scaled', scaled_multiplier:'per_night', weather_highlight:'grey'}
const message = {id:'msg', content:'Hello', users:peer, user_id:peer.id, created_at:new Date().toISOString()}
const failure = {error:{message:'Offline'}, data:null}
const events = {}
window.attempts = 0
window.emit = (table, event, row) => events[table + event]({new:row, old:row})
window.db = {
 auth:{getUser: async()=>({data:{user}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})},
 channel(){return {on(_, config, fn){events[config.table+config.event] = fn;return this},subscribe(){}}}, removeChannel(){},
 rpc:async()=>failure,
 from(table){
   let action='select'
   return {
     select(){return this}, eq(){return this}, order(){return this}, delete(){action='delete';return this},
     update(){action='update';return this}, insert(){action='insert';return this}, limit(){return this},
     then(resolve){resolve({data:table==='messages'?[message]:[{users:user}]})},
     maybeSingle:async()=>({data:table==='users'?user:peerClaim}),
     async single(){
       if(table==='messages')return {data:message}
       if(action==='insert'){
         window.attempts++
         return new Promise(resolve=>{window.finish=()=>resolve(table==='packing_items'?failure:{data:claim})})
       }
       return failure
     }
   }
 }
}
const common = {tripId:'trip', currentUserId:user.id, isCreator:true}
const pages = {
  map:<MapPicker value={{lat:0,lng:0,name:'Initial'}} onChange={v=>window.locationValue=v}/>,
  profile:<Profile/>,
  members:<Members {...common} members={[{users:peer,role:'member'}]}/>,
  chat:<Chat {...common} currentUser={user} initialMessages={[]} initialPins={[]} initialLoadFailed/>,
  group:<Packing {...common} initialItems={[item]} initialClaims={[]} members={[user,peer]} nightCount={3} initialGroup/>,
  personal:<Packing {...common} initialItems={[{...item,item_type:'personal'}]} initialClaims={[claim]} members={[user,peer]} nightCount={3}/>
}
createRoot(document.getElementById('root')).render(pages[window.testPage])
`

const mocks = {
  '@/lib/supabase/client': 'export const createClient=()=>window.db',
  'next/image': 'export default ()=>null',
  'next/navigation': 'export const useRouter=()=>({refresh(){}})',
  'next/link': 'export default "a"',
  '@/components/ui/AppNav': 'export default ()=>null',
  '@/components/ui/DarkModeToggle': 'export default ()=>null',
  'leaflet/dist/leaflet.css': '',
  leaflet: `export default {map(){return {setView(){return this}, on(_,fn){window.clickMap=(lat,lng)=>fn({latlng:{lat,lng}})},remove(){}}},
    tileLayer(){return {addTo(){}}}, divIcon(){}, marker(){return {addTo(){return this},setLatLng(){}}}}`,
}

const {outputFiles} = await build({
  stdin:{contents:fixture,loader:'jsx',resolveDir:process.cwd()}, jsx:'automatic', bundle:true, write:false,
  plugins:[{name:'mocks',setup(builder){
    builder.onResolve({filter:/^(@|next|leaflet)/}, args => Object.hasOwn(mocks,args.path)?{path:args.path,namespace:'mock'}:undefined)
    builder.onLoad({filter:/.*/,namespace:'mock'}, args=>({contents:mocks[args.path]}))
  }}],
})
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium'})
const page = await browser.newPage()
const failures = []
page.on('pageerror', err => failures.push(err.message))
page.setDefaultTimeout(12000)
await page.route('**/*', route => route.abort())
async function render(name) {
  console.log('Checking', name)
  await page.goto('about:blank')
  await page.setContent('<div id="root"></div>')
  await page.evaluate(name => {window.testPage=name}, name)
  await page.addScriptTag({content:outputFiles[0].text})
}
const button = name => page.getByRole('button',{name,exact:true})
const alert = page.getByRole('alert')
try {
  await render('map')
  await button('Show on map').click()
  await page.waitForFunction(()=>window.clickMap)
  await page.evaluate(()=>{
    window.requests=[]
    window.fetch=()=>new Promise(resolve=>window.requests.push(name=>resolve({ok:true,json:async()=>({display_name:name})})))
    window.clickMap(1,2)
    window.clickMap(3,4)
  })
  assert.equal(await page.evaluate(()=>window.locationValue.lat),3)
  await page.waitForFunction(()=>window.requests.length===1)
  await page.evaluate(()=>window.clickMap(5,6))
  await page.waitForFunction(()=>window.requests.length===2)
  await page.evaluate(()=>{window.requests[1]('Latest');window.requests[0]('Old')})
  assert.deepEqual(await page.evaluate(()=>window.locationValue),{lat:5,lng:6,name:'Latest'})

  await render('profile')
  const name = page.getByLabel('Display name')
  await name.fill('X'.repeat(81))
  await button('Save changes').click()
  assert.match(await alert.innerText(),/80/)
  await name.fill('Draft')
  await button('Save changes').click()
  assert.match(await alert.innerText(),/Could not save/)
  assert.equal(await name.inputValue(),'Draft')
  await page.getByLabel('Email',{exact:true}).waitFor()

  await render('members')
  await button('Remove Alice from this trip').waitFor()
  await render('chat')
  await alert.waitFor()
  assert.equal(await page.getByText(/No messages yet/).count(),0)
  await button('Retry loading messages').click()
  await page.getByText('Hello',{exact:true}).first().waitFor()
  await button('Pin message').focus()
  await page.keyboard.press('Enter')
  await button('Unpin message').first().waitFor()

  await render('group')
  await page.getByText(/suggested 6/).waitFor()
  await button("+ I'll bring this").click()
  await button('Confirm').click()
  await page.evaluate(()=>window.emit('item_claims','INSERT',{id:'other'}))
  await page.getByText(/1\/6 claimed/).waitFor()
  await page.evaluate(()=>window.finish())
  await page.getByText(/2\/6 claimed/).waitFor()
  await button('Unclaim').click()
  assert.match(await alert.innerText(),/Could not remove/)
  await page.getByText(/2\/6 claimed/).waitFor()
  await page.evaluate(()=>window.emit('item_claims','DELETE',{id:'other'}))
  await page.getByText(/1\/6 claimed/).waitFor()
  await page.getByText('Notes and item details').click()
  await button('Scaled').click()
  assert.match(await alert.innerText(), /Could not update item type/)
  await button('Optional').click()
  await button('Essential').click()
  assert.match(await alert.innerText(), /Could not update priority/)
  await button('Optional').waitFor()
  await page.evaluate(()=>window.emit('packing_items','UPDATE',{id:'kit',quantity:7}))
  await page.getByText(/1\/7 claimed/).waitFor()
  await page.evaluate(()=>window.emit('trip_members','DELETE',{id:'departed'}))
  await page.getByText(/suggested 6 for 1 person,/).waitFor()
  await button('Add New Custom Item').click()
  const draft = page.getByLabel('Custom item name')
  await draft.fill('My gear')
  await page.getByLabel('Item type',{exact:true}).selectOption('scaled')
  await page.getByLabel('Quantity scaling').selectOption('per_night')
  await button('Add item').evaluate(el=>{el.click();el.click()})
  assert.equal(await page.evaluate(()=>window.attempts),2)
  await page.evaluate(()=>window.finish())
  await page.getByText(/Could not add item/).waitFor()
  assert.equal(await draft.inputValue(),'My gear')

  await render('personal')
  await button('All').click()
  await page.getByText('Details & notes').click()
  await button('Add note').click()
  const note = page.getByLabel(/Add a note or suggest/)
  await note.fill('Keep me')
  await button('Save note').click()
  assert.match(await alert.innerText(),/Could not save note/)
  assert.equal(await note.inputValue(),'Keep me')
  assert.deepEqual(failures,[])
  console.log('Browser workflows passed')
} finally {
  await browser.close()
}
