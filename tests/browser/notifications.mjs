// Same Chromium and esbuild setup as workflows.mjs. No external traffic.
import { build } from 'esbuild'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'

const mocks = {
  '@/lib/supabase/client': 'export const createClient=()=>window.client',
  'next/navigation': 'export const useRouter=()=>({push(){},refresh(){}}), usePathname=()=>"/trips/00000000-0000-4000-8000-000000000311"',
  'next/link': 'export default "a"',
  './Brand': 'export default ()=>null',
  '@/components/trips/TripNav': 'export default ()=>null',
}
const {outputFiles} = await build({
  stdin: { contents: "import { createRoot } from 'react-dom/client'; import AppNav from './components/ui/AppNav'; createRoot(document.body).render(<AppNav/>)", loader:'jsx', resolveDir:process.cwd() },
  jsx:'automatic', bundle:true, write:false,
  define:{'process.env.NODE_ENV':'"production"', 'process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY':'"AQID"'},
  plugins:[{name:'mocks',setup(builder){
    builder.onResolve({filter:/.*/}, args => Object.hasOwn(mocks,args.path)?{path:args.path,namespace:'mock'}:undefined)
    builder.onLoad({filter:/.*/,namespace:'mock'}, args=>({contents:mocks[args.path]}))
  }}],
})
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium'})
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(25000)
  await page.route('**/*', route => route.request().url()==='http://localhost/' ?
    route.fulfill({ contentType:'text/html', body:'<body></body>' }) : route.abort())
  await page.goto('http://localhost/')
  await page.evaluate(() => {
    const listeners = new Set()
    let user
    window.events = []
    window.identity = id => {
      user = id ? {id,is_anonymous:false} : null
      listeners.forEach(fn=>fn('change',user && {user}))
    }
    window.identity('A')
    window.client = {
      auth: {
        getUser:async()=>({data:{user}}),
        onAuthStateChange(fn){listeners.add(fn);fn('init',{user});return {data:{subscription:{unsubscribe(){listeners.delete(fn)}}}}},
        async signOut(){window.events.push('logout');window.identity(null);return {}},
      },
      channel(){return {on(_,config,fn){window.notify=fn;return this},subscribe(){return this}}},
      removeChannel(){},
      from(){return {select(){return this},eq(){return this},order(){return this},async limit(){return {data:window.rows||[]}}}},
    }
    const sub = {endpoint:'https://fcm.googleapis.com/test',toJSON(){return {endpoint:this.endpoint}},
      async unsubscribe(){window.events.push('unsubscribe');return true}}
    const reg = {pushManager:{subscribe:async()=>sub,getSubscription:async()=>sub}}
    Object.defineProperty(navigator,'serviceWorker',{value:{register:async()=>reg,ready:Promise.resolve(reg),getRegistration:async()=>reg}})
    Object.defineProperty(window,'Notification',{value:{permission:'granted'}})
    window.fetch = async (_,opts) => {
      window.events.push(user.id+opts.method)
      return {ok:window.events.length>1}
    }
  })
  await page.addScriptTag({content:outputFiles[0].text})
  await page.getByRole('button',{name:'Notifications'}).click()
  await page.getByRole('alert').getByText(/Could not enable/).waitFor()
  await page.getByRole('button',{name:'Enable',exact:true}).click()
  await page.waitForFunction(()=>window.events.length===2)
  await page.evaluate(()=>{window.rows=[{id:'one',user_id:'A',message:'A private alert',created_at:new Date().toISOString()}];window.notify()})
  await page.getByText('A private alert').waitFor()
  await page.getByRole('button',{name:'Notifications'}).press('Escape')
  await page.locator('summary').press('Enter')
  await page.getByRole('button',{name:'Sign out'}).press('Enter')
  await page.waitForFunction(()=>window.events.includes('logout'))
  await page.evaluate(()=>window.identity('B'))
  await page.waitForFunction(()=>window.events.includes('BPOST'))
  await page.getByRole('button',{name:'Notifications'}).click()
  await page.getByText('No notifications yet').waitFor()
  assert.equal(await page.getByText('A private alert').count(),0)
  assert.deepEqual(await page.evaluate(()=>window.events),['APOST','APOST','ADELETE','unsubscribe','logout','BPOST'])
  console.log('Mocked browser registration, retry, realtime, logout and account switch passed')
} finally { await browser.close() }
