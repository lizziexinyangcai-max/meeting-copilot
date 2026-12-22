import type {DictionaryEntry,Segment} from './types.ts'

export const packs:Record<string,string[]>={
  '融资与基金':['投前估值','投后估值','可转债','清算优先权','反稀释','回购条款','优先认购权','股权激励','LP','GP','DPI','TVPI','IRR','MOIC','ESOP','SPA','SHA','TS','交割条件','跟投权'],
  '财务与软件':['经常性收入','合同负债','经营现金流','应收账款','毛利率','回款周期','净收入留存率','续约率','获客成本','客户流失率','ARR','MRR','NRR','GRR','CAC','LTV','ACV','ARPU','EBITDA','SaaS','PaaS','IaaS'],
  '半导体':['晶圆代工','流片','良率','先进封装','光刻胶','刻蚀机','硅光','互连带宽','算力密度','芯粒','制程节点','掩膜版','EDA','IP 核','SoC','FPGA','ASIC','HBM','DDR','Chiplet','CoWoS','SerDes','PCIe','CXL','GAA','FinFET'],
  '人工智能':['大语言模型','推理成本','上下文窗口','多模态','混合专家','强化学习','具身智能','检索增强生成','蒸馏','量化精度','向量数据库','大模型微调','LLM','RAG','MoE','RLHF','LoRA','KV Cache','Transformer','Token','ASR','TTS','OCR','CUDA','GPU','NPU'],
  '智能制造':['工业软件','伺服电机','运动控制','生产节拍','柔性制造','机器视觉','精密减速器','产能利用率','协作机器人','人形机器人','PLC','MES','ERP','SCADA','CAD','CAE','BOM','OEE'],
  '游戏研发与发行':['游戏引擎','关卡设计','数值策划','战斗系统','核心玩法','游戏买量','版号','联运','自研自发','流水分成','次日留存','七日留存','长线运营','付费渗透率','活跃用户','DAU','MAU','ARPPU','IAP','IAA','RPG','SLG','MMORPG','UGC','Unity','Unreal'],
  '短剧与视频制作':['微短剧','短剧出海','付费解锁','分账剧','漫剧','动态漫','真人短剧','剧本拆解','分镜脚本','关键帧','首尾帧','运镜','角色一致性','口型同步','文生视频','图生视频','视频生成','动作捕捉','渲染管线','完播率','追剧率','单集成本','后期合成'],
  '广告投放与营销':['广告主','广告联盟','效果广告','程序化广告','竞价策略','素材消耗','广告变现','归因窗口','再营销','投放回收期','点击率','转化率','广告填充率','千次展示成本','ROAS','eCPM','CPM','CPC','CPA','CPI','CTR','CVR','DSP','SSP','RTB'],
  '跨境电商与消费':['独立站','全托管','半托管','海外仓','头程物流','尾程配送','履约成本','客单价','复购率','退货率','动销率','库存周转','白牌','自有品牌','达人分销','直播带货','GMV','SKU','DTC','FBA','AOV'],
  '芯片设计与定制':['NRE','授权费','一次性工程费','量产分成','IP授权','前端设计','后端设计','逻辑综合','功耗优化','布局布线','时序收敛','物理验证','掩模费用','工程样片','量产爬坡','晶圆成本','裸片','RTL','DFT','PPA','MPW','IP核','Tape-out','Design-in','Design-win','ASIC','SoC'],
  '半导体设备与材料':['光刻机','浸没式光刻','极紫外光刻','电子束曝光','光刻胶','显影液','薄膜沉积','原子层沉积','离子注入','干法刻蚀','清洗设备','化学机械抛光','抛光液','抛光垫','量测设备','缺陷检测','外延片','靶材','EUV','DUV','ALD','CVD','PVD','CMP'],
  '先进封装与存储':['晶圆级封装','倒装芯片','混合键合','硅通孔','重布线层','硅中介层','封装基板','玻璃基板','键合良率','堆叠层数','存算一体','存储带宽','内存墙','HBM3E','HBM4','DRAM','SRAM','NAND','Flash','LPDDR5X','TSV','RDL','FOWLP','CoWoS'],
  '算力集群与数据中心':['算力集群','训练集群','推理集群','智算中心','加速卡','高速互连','集合通信','无损网络','超节点','网络拓扑','机柜功率','冷板液冷','浸没式液冷','电能使用效率','交换芯片','InfiniBand','RoCE','RDMA','NVLink','NVSwitch','Scale-up','Scale-out','FLOPS','PUE'],
  '光通信与硅光':['光模块','光引擎','光互连','光电共封装','硅光子','光芯片','激光器','光纤阵列','薄膜铌酸锂','光调制器','光探测器','耦合效率','插入损耗','误码率','单模光纤','多模光纤','CPO','LPO','EML','DFB','VCSEL','PIC','TOSA','ROSA','PAM4','800G','1.6T'],
  '精密光学与成像':['光学镜头','非球面','自由曲面','衍射光学','超表面','超透镜','晶圆级光学','微纳光学','光学镀膜','光学设计','光学模组','镜片组','视场角','焦距','景深','畸变','像差','分辨率','调制传递函数','CMOS','CCD','MTF','FOV','ToF'],
  '端侧智能与可穿戴':['端侧模型','端云协同','端侧推理','智能眼镜','智能耳机','可穿戴设备','光波导','光机','微显示','近眼显示','空间计算','眼动追踪','手势识别','低功耗','待机时长','语音唤醒','AR','VR','XR','MicroLED','MicroOLED','ISP','DSP','NPU','TOPS'],
  '大模型训练与推理':['预训练','后训练','指令微调','偏好优化','奖励模型','思维链','长上下文','稀疏激活','注意力机制','推测解码','首字延迟','吞吐量','推理加速','模型压缩','并行训练','张量并行','流水线并行','上下文并行','SFT','DPO','GRPO','RLVR','FP8','BF16','INT4','TTFT','vLLM'],
  '智能体与开发工具':['智能体','多智能体','任务规划','工具调用','上下文工程','记忆管理','长期记忆','代码生成','代码补全','代码审查','沙箱环境','浏览器自动化','评测集','幻觉率','任务成功率','工作流编排','知识库','向量检索','重排序','Agent','MCP','A2A','IDE','SDK','API','CLI','Function Calling','Embedding','Rerank'],
  '语音与多模态':['语音识别','语音合成','声纹识别','说话人分离','端点检测','回声消除','流式识别','降噪','音色克隆','语音交互','字错率','词错率','实时率','视觉语言模型','多模态对齐','图文理解','扩散模型','潜空间','VAD','AEC','WER','CER','RTF','VLM','DiT'],
  '具身智能与机器人':['具身大模型','视觉语言动作模型','世界模型','端到端策略','模仿学习','行为克隆','遥操作','真机采集','数据闭环','轨迹数据','运动规划','全身控制','双臂协同','灵巧操作','仿真训练','仿真迁移','真机部署','泛化能力','任务完成率','末端执行器','VLA','WBC','Sim2Real','Diffusion Policy'],
  '机器人硬件与传感器':['灵巧手','腱绳驱动','连杆传动','丝杠','行星滚柱丝杠','谐波减速器','空心杯电机','无框力矩电机','一体化关节','编码器','六维力传感器','触觉传感器','视触觉','力控','扭矩密度','自由度','重复定位精度','负载自重比','末端夹爪','IMU','MEMS'],
  '自动驾驶与激光雷达':['智能驾驶','辅助驾驶','城市领航','高速领航','无人驾驶','激光雷达','毫米波雷达','固态雷达','多传感器融合','纯视觉','占用网络','点云','高精地图','定位建图','规控','接管率','车规级','定点量产','ADAS','NOA','BEV','SLAM','LiDAR','FMCW','Robotaxi'],
  '工业软件与增材制造':['数字孪生','工艺仿真','产品生命周期管理','有限元分析','拓扑优化','逆向工程','三维建模','增材制造','金属打印','激光选区熔化','粉末床熔融','熔融沉积','光固化','粉末粒径','致密度','表面粗糙度','后处理','数控机床','五轴联动','PLM','CAM','CNC','CFD','SLM','SLS','FDM'],
  '生命科学与蛋白质':['单细胞测序','空间转录组','多组学','蛋白质组学','蛋白质结构预测','蛋白质设计','抗体筛选','亲和力','突变体','高通量筛选','定向进化','酶工程','合成生物学','基因编辑','细胞系','培养基','质谱','流式细胞术','PCR','qPCR','NGS','CRISPR','RNA','DNA'],
  '创新药与医疗诊断':['靶点验证','候选药物','临床前研究','药代动力学','药效学','单克隆抗体','双特异性抗体','抗体偶联药物','小分子药物','临床终点','客观缓解率','无进展生存期','体外诊断','分子诊断','免疫诊断','灵敏度','特异性','注册证','入院准入','ADC','IND','NDA','IVD','PFS','ORR'],
  '商业航天与卫星':['运载火箭','可重复使用火箭','液体火箭','液氧甲烷','液氧煤油','推力室','涡轮泵','发动机试车','箭体回收','有效载荷','发射成本','低轨卫星','卫星星座','星间链路','卫星互联网','相控阵','遥感测绘','合成孔径雷达','在轨验证','LEO','SAR'],
  '能源与固态电池':['固态电池','半固态电池','全固态电池','固态电解质','硫化物电解质','锂金属负极','硅碳负极','磷酸铁锂','三元正极','电芯','电池管理系统','能量密度','循环寿命','库仑效率','热失控','储能系统','工商业储能','峰谷套利','BMS','PCS','SOC','SOH'],
  '前沿物理与核聚变':['可控核聚变','磁约束','惯性约束','托卡马克','仿星器','等离子体','高温超导','超导磁体','偏滤器','氘氚反应','能量增益','量子计算','量子比特','超导量子','离子阱','中性原子','量子纠错','量子门','保真度','相干时间','量子精密测量'],
}
const key=(s:string)=>s.trim().normalize('NFKC').toLowerCase()
export const termsFor=(list:DictionaryEntry[],project:string)=>list.filter(x=>!x.project||x.project===project)
  .flatMap(x=>[x.term,...x.aliases.split(/[,，、]/)]).map(s=>s.trim()).filter(Boolean)
export function entriesFor(words:string[],existing:DictionaryEntry[],project:string,category:string){
  const seen=new Set(termsFor(existing,project).map(key))
  return words.flatMap(term=>{
    if(!key(term)||seen.has(key(term)))return []
    seen.add(key(term))
    return [{id:'',term:term.trim(),category,project,aliases:'',replacement:''}]
  })
}

const known=new Map(Object.values(packs).flat().map(word=>[key(word),word]))
const longest=[...known.keys()].sort((a,b)=>b.length-a.length)
const escapeTerm=(s:string)=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
const latin=longest.filter(w=>/^[a-z0-9]/.test(w)).map(escapeTerm)
const other=longest.filter(w=>!/^[a-z0-9]/.test(w)).map(escapeTerm)
const pattern=new RegExp('(?<![a-z0-9])(?:'+latin.join('|')+')(?![a-z0-9])|'+other.join('|'),'gi')

export function matchingPacks(query:string){
  const q=key(query)
  return Object.keys(packs).filter(name=>key(name).includes(q)||packs[name].some(word=>key(word).includes(q)))
}
export function candidates(segments:Segment[],existing:string[]){
  const seen=new Set(existing.map(key))
  const counts=new Map<string,{term:string;count:number;first:number;last:number;builtin:boolean}>()
  for(const part of segments.slice(-600)){
    if(part.corrected===null&&part.confidence!==null&&part.confidence<0.75)continue
    const line=(part.corrected??part.raw).slice(0,1200).normalize('NFKC')
      .replace(/https?:\/\/\S+|[^\s]+@[^\s]+|\b(?:sk|ghp)[-_]\S+/gi,' ')
    const named=[...line.matchAll(/[「“《]([\p{Script=Han}]{2,10})[」”》]/gu)].map(match=>match[1])
    const words=[...named,...(line.match(pattern)??[]),...(line.match(/(?<![\w-])[A-Z]{3,10}(?![\w-])/g)??[])]
    for(const word of new Set(words)){
      const k=key(word)
      if(seen.has(k)||['the','and','but','for','yes','not','you','are','our','that','with','this'].includes(k))continue
      const prev=counts.get(k)
      if(prev){
        if(part.startMs-prev.last>=3000){prev.count++;prev.last=part.startMs}
      }else counts.set(k,{term:known.get(k)??word,count:1,first:part.startMs,last:part.startMs,builtin:known.has(k)})
    }
  }
  return [...counts.values()].filter(x=>x.count>=2).sort((a,b)=>b.count-a.count).slice(0,32)
}

// Only pack vocabulary can leave this matcher. Never forward a snippet or an inferred proper name.
const cues:Record<string,string[]>={
  '芯片设计与定制':['芯片设计','芯片定制','定制芯片','芯片','集成电路'],
  '具身智能与机器人':['具身智能','人形机器人','机器人'],
  '游戏研发与发行':['游戏','手游','端游'],
  '短剧与视频制作':['短剧','视频制作','视频生成'],
  '广告投放与营销':['广告','营销投放'],
  '跨境电商与消费':['跨境电商','电商'],
  '大模型训练与推理':['大模型','模型推理'],
  '智能体与开发工具':['智能体','代码助手'],
  '精密光学与成像':['光学','成像系统'],
  '光通信与硅光':['光通信','硅光','光模块'],
  '算力集群与数据中心':['算力','数据中心'],
  '半导体设备与材料':['半导体设备','半导体材料'],
  '先进封装与存储':['先进封装','存储芯片'],
  '端侧智能与可穿戴':['端侧智能','可穿戴'],
  '生命科学与蛋白质':['生命科学','蛋白质'],
  '创新药与医疗诊断':['创新药','医疗诊断','生物医药'],
  '能源与固态电池':['储能','固态电池'],
  '工业软件与增材制造':['工业软件','增材制造'],
  '前沿物理与核聚变':['核聚变','量子计算'],
  '商业航天与卫星':['商业航天','卫星','火箭'],
}
const industries=Object.entries(packs).map(([name,words])=>({
  name,words,keys:words.map(key),labels:[name,...(cues[name]??[])].map(key)
}))
export function contextualWords(topic:string,material:string,recent:Segment[],manual:string[],blocked:string[]){
  const title=key(topic), body=key(material)
  const hits=(text:string)=>new Set(text.match(pattern)??[])
  const titles=hits(title), mentions=hits(body)
  const live=new Set(candidates(recent,blocked).filter(x=>x.builtin).map(x=>key(x.term)))
  const ranked=industries.map(({name,words,keys,labels})=>{
    const explicit=labels.some(label=>title.includes(label))
    const score=(explicit?8:0)+(labels.some(label=>body.includes(label))?4:0)+
      keys.reduce((n,k)=>n+(live.has(k)?6:0)+(titles.has(k)?4:0)+(mentions.has(k)?2:0),0)
    return {name,words,score}
  }).filter(row=>row.score>=4).sort((a,b)=>b.score-a.score).slice(0,3)
  const seen=new Set([...manual,...blocked].map(key))
  const extra:string[]=[]
  const add=(term:string)=>{
    const k=key(term)
    if(!seen.has(k)&&extra.length<Math.min(80,200-manual.length)){
      extra.push(term)
      seen.add(k)
    }
  }
  for(const keys of [live,titles,mentions])for(const k of keys)if(known.has(k))add(known.get(k)!)
  for(const row of ranked)for(const term of row.words)add(term)
  return {packs:ranked.map(row=>row.name),extra}
}
