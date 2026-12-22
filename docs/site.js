// Standalone, illustrative dialogue. No API calls, storage or tracking.
const examples=[
  [
    ['03:16','我们今年的客户续约率高达 95%。','会前材料 · BP 第 8 页只写了「续约率 95%」，没写统计口径。','这个 95% 是按客户数算，还是按合同金额算？'],
    ['03:42','按客户数算，20 家里有 19 家续了。','口径已确认 · 还差流失客户的收入权重。','没续的那一家，占去年收入的多少？']
  ],[
    ['11:04','我们已经进了十家世界五百强。','会前材料 · 客户页列了十个标志，收入表里只有三笔回款。','这十家里，付费、试用和刚签框架协议的各有几家？'],
    ['11:29','三家付费，另外七家在试用。','已确认三家付费 · 还不清楚试用如何转成订单。','上一次从试用转到付费，谁签了采购单，花了多久？']
  ],[
    ['26:07','我们的识别准确率已经达到 99%。','会前材料 · 技术附录给出了平均值，没列各类错误。','测试集里有多少真实缺陷？漏掉了几件？'],
    ['26:45','一万件里有一百件缺陷品，漏了二十件。','已知 100 件缺陷品中漏检 20 件 · 按这个口径，缺陷漏检率为 20%。','客户能接受 20% 的缺陷漏检率吗？现在靠哪一道工序兜底？']
  ]
]
const byId=id=>document.getElementById(id)
const tabs=[...document.querySelectorAll('.tabs button')]
let topic=0,turn=0
function render(){
  const values=examples[topic][turn]
  for(const [n,key] of ['stamp','line','source','question'].entries())byId(key).textContent=values[n]
  byId('round').textContent='建议追问　0'+(turn+1)+' / 02'
  byId('next').firstChild.textContent=turn?'再来一遍 ':'听听对方怎么答 '
  byId('next').lastElementChild.textContent=turn?'↺':'→'
  tabs.forEach((tab,i)=>tab.setAttribute('aria-pressed',String(i===topic)))
}
tabs.forEach((tab,i)=>tab.addEventListener('click',()=>{topic=i;turn=0;render()}))
byId('next').addEventListener('click',()=>{turn=1-turn;render()})
const account=location.hostname.match(/^([a-z0-9-]+)\.github\.io$/i)?.[1]
const project=location.pathname.split('/')[1]
if(account&&/^[\w.-]+$/.test(project)){
  for(const link of document.querySelectorAll('[data-git]'))link.href='https://github.com/'+account+'/'+project+link.dataset.git
}

const screens=document.querySelector('.screen-buttons')
function showScreen(active){
  for(const button of screens.querySelectorAll('button')){
    button.setAttribute('aria-pressed',String(button===active))
    byId(button.getAttribute('aria-controls')).hidden=button!==active
  }
}
if(screens){
  for(const button of screens.querySelectorAll('button')){
    button.addEventListener('click',()=>showScreen(button))
  }
  showScreen(screens.querySelector('button'))
  screens.hidden=false
}

const tour=byId('features')
const controls=tour.querySelectorAll('.tour-list button')
function selectFeature(id,moveFocus=false,highlight=false){
  for(const button of controls){
    const panel=byId(button.getAttribute('aria-controls'))
    button.setAttribute('aria-pressed',String(panel.id===id))
    panel.hidden=panel.id!==id
  }
  byId('quote').classList.toggle('pointed',highlight)
  if(moveFocus){
    const target=highlight?byId('quote'):byId(id).querySelector('h3')
    target.tabIndex=-1
    target.focus({preventScroll:true})
    byId(id).scrollIntoView({block:'nearest',behavior:'instant'})
  }
}
for(const button of controls){
  button.addEventListener('click',()=>selectFeature(button.getAttribute('aria-controls')))
}
for(const button of tour.querySelectorAll('[data-panel]')){
  button.addEventListener('click',()=>selectFeature(button.dataset.panel,true))
}
for(const button of tour.querySelectorAll('[data-quote]')){
  button.addEventListener('click',()=>selectFeature('transcript',true,true))
}
const bilingual=tour.querySelector('.switch')
bilingual.addEventListener('click',()=>{
  const translation=byId('translation')
  translation.hidden=!translation.hidden
  bilingual.setAttribute('aria-pressed',String(!translation.hidden))
})
selectFeature('transcript')
tour.classList.add('interactive')

{
  const reader=document.querySelector('.comics dialog')
  const pages=[...document.querySelectorAll('.panels a')]
  const [prev,next,closeReader]=reader.querySelectorAll('button')
  const image=reader.querySelector('img')
  let index=0
  function showPage(n){
    index=(n+pages.length)%pages.length
    image.src=pages[index].href
    image.alt=pages[index].querySelector('img').alt
    reader.querySelector('output').textContent=(index+1)+' / '+pages.length
    if(!reader.open)reader.showModal()
    reader.scrollTop=0
  }
  pages.forEach((a,i)=>a.addEventListener('click',event=>{
    if(event.ctrlKey||event.metaKey||event.shiftKey||!reader.showModal)return
    event.preventDefault()
    showPage(i)
  }))
  prev.onclick=()=>showPage(index-1)
  next.onclick=()=>showPage(index+1)
  closeReader.onclick=()=>reader.close()
  reader.addEventListener('keydown',event=>{
    if(event.key==='ArrowLeft')prev.click()
    if(event.key==='ArrowRight')next.click()
  })
}
