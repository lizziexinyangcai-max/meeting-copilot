import { WebContentsView, session, type BrowserWindow } from 'electron'
import { portalUrl } from '../shared/provider-catalog.ts'
const address=portalUrl('aa','guide')
let partition:Electron.Session|undefined
function isolatedSession(){
  if(partition)return partition
  const s=session.fromPartition('aa-official-browser',{cache:false})
  s.setPermissionCheckHandler(()=>false)
  s.setPermissionRequestHandler((_contents,_permission,respond)=>respond(false))
  s.setDisplayMediaRequestHandler((_request,respond)=>respond(null))
  s.on('will-download',e=>e.preventDefault())
  s.webRequest.onBeforeRequest((details,finish)=>{
    const url=new URL(details.url)
    const site=url.protocol==='https:'&&(url.hostname==='artificialanalysis.ai'||url.hostname.endsWith('.artificialanalysis.ai')||url.hostname==='artificialanalysiscdn.com'||url.hostname.endsWith('.artificialanalysiscdn.com'))
    const top=details.resourceType==='mainFrame'
    finish({cancel:!site||(top&&url.origin+url.pathname!==address)})
  })
  return partition=s
}

// Only a top-level, unmodified public web page. No preload, content extraction or IPC bridge.
export class OfficialView {
  private view?:WebContentsView
  constructor(private owner:BrowserWindow){
    owner.on('resize',this.resize)
    owner.webContents.on('did-start-navigation',event=>{if(event.isMainFrame&&!event.isSameDocument)this.close()})
    owner.webContents.on('render-process-gone',()=>this.close())
    owner.once('closed',()=>this.close())
  }
  resize=()=>{
    if(!this.view||this.owner.isDestroyed())return
    const [w,h]=this.owner.getContentSize()
    const zoom=this.owner.webContents.getZoomFactor()
    const margin=Math.round(20*zoom),top=Math.round(102*zoom)
    this.view.setBounds({x:margin,y:top,width:Math.max(0,w-2*margin),height:Math.max(0,h-top-margin)})
  }
  close(){
    const view=this.view
    this.view=undefined
    if(!view)return
    if(!this.owner.isDestroyed())this.owner.contentView.removeChildView(view)
    if(!view.webContents.isDestroyed())view.webContents.close()
  }
  async open(){
    this.close()
    const view=new WebContentsView({webPreferences:{
      session:isolatedSession(),sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,
      devTools:false,disableDialogs:true,webviewTag:false,autoplayPolicy:'document-user-activation-required',
    }})
    this.view=view
    const web=view.webContents
    web.setWindowOpenHandler(()=>({action:'deny'}))
    web.setAudioMuted(true)
    view.setVisible(false)
    this.owner.contentView.addChildView(view)
    this.resize()
    let timer:ReturnType<typeof setTimeout>|undefined
    try{
      const ok=await Promise.race([
        new Promise<boolean>(resolve=>{
          web.once('did-navigate',(_event,url,status)=>resolve(status>=200&&status<300&&new URL(url).origin+new URL(url).pathname===address))
          web.once('destroyed',()=>resolve(false))
          web.loadURL(address).catch(()=>resolve(false))
        }),
        new Promise<boolean>(resolve=>{timer=setTimeout(()=>resolve(false),15000)}),
      ])
      if(view!==this.view)return false
      if(!ok||web.isDestroyed()){this.close();return false}
      view.setVisible(true)
      return true
    }finally{clearTimeout(timer)}
  }
}
