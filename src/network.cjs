'use strict';
const {execFile,spawn}=require('node:child_process');const {promisify}=require('node:util');const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');const {randomUUID}=require('node:crypto');const {cleanSsid}=require('./library.cjs');
const nativeRun=promisify(execFile);
function splitEscaped(line){const out=[];let value='',escaped=false;for(const c of line){if(escaped){value+=c;escaped=false;}else if(c==='\\')escaped=true;else if(c===':'){out.push(value);value='';}else value+=c;}out.push(value);return out;}
const xml=s=>String(s).replace(/[<>&'\"]/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;',"'":'&apos;','"':'&quot;'}[c]));
// Signal as 1–4 bars, the way the system's own menus draw it: from a percent (Windows, Linux) or from dBm (macOS).
const barsFromPercent=p=>Number.isFinite(p)&&p>0?p>=75?4:p>=50?3:p>=25?2:1:0,barsFromRssi=r=>Number.isFinite(r)&&r<0?r>=-55?4:r>=-67?3:r>=-75?2:1:0;
// macOS keeps the joined network's name from apps that lack location access, but still gives its channel and signal; the name is
// then the network on that channel in the system's last scan whose signal is closest. Never throws: an empty answer means unknown.
const MAC_CURRENT=`ObjC.import('CoreWLAN'); const i=$.CWWiFiClient.sharedWiFiClient.interface; let out={rssi:0,channel:0,name:''}; if(i&&!i.isNil()){const ch=i.wlanChannel,c=ch.isNil()?0:Number(ch.channelNumber),rssi=Number(i.rssiValue);let name=ObjC.unwrap(i.ssid)||'';
if(!name&&c){const list=i.cachedScanResults;let best=null;if(list&&!list.isNil())for(const n of list.allObjects.js){const w=n.wlanChannel;if(w.isNil()||Number(w.channelNumber)!==c)continue;const s=ObjC.unwrap(n.ssid);if(!s)continue;const d=Math.abs(Number(n.rssiValue)-rssi);if(!best||d<best.d)best={s,d};}name=best?best.s:'';}
out={rssi,channel:c,name};} JSON.stringify(out);`;
// The system's networks from its last scan (CoreWLAN cachedScanResults), and a fresh scan; both as [{ssid, signal (dBm), security}].
const MAC_NETWORK=`n=>({ssid:ObjC.unwrap(n.ssid)||'',signal:Number(n.rssiValue),security:n.supportsSecurity(0)?'':'Secured'})`;
const MAC_CACHED=`ObjC.import('CoreWLAN'); const iface=$.CWWiFiClient.sharedWiFiClient.interface; const list=iface&&!iface.isNil()?iface.cachedScanResults:null; JSON.stringify(list&&!list.isNil()?list.allObjects.js.map(${MAC_NETWORK}).filter(n=>n.ssid):[]);`;
const MAC_SCAN=`ObjC.import('CoreWLAN'); const iface=$.CWWiFiClient.sharedWiFiClient.interface; if(!iface)throw Error('No Wi-Fi interface'); const error=Ref(); const result=iface.scanForNetworksWithSSIDError($(),error); if(!result)throw Error('macOS could not scan Wi-Fi. Use system Wi-Fi settings and allow location access if requested.'); JSON.stringify(result.allObjects.js.map(${MAC_NETWORK}).filter(n=>n.ssid));`;
const SCAN_SCRIPT=path.join(__dirname,'wifi-scan.ps1');
// One row per network name, keeping its strongest access point.
function strongestFirst(entries){const unique=new Map();for(const e of [...entries].sort((a,b)=>b.signal-a.signal))if(e.ssid&&!unique.has(e.ssid))unique.set(e.ssid,e);return [...unique.values()];}
function linuxNetworks(raw){return strongestFirst(raw.split('\n').filter(Boolean).map(splitEscaped).filter(r=>r[1]).map(r=>({ssid:r[1],signal:Number(r[2]),security:r[3],active:r[0]==='*'})));}
// Signal as bars from either unit: macOS gives dBm (below zero), Windows and Linux a percent.
const barsOf=signal=>Number(signal)<0?barsFromRssi(Number(signal)):barsFromPercent(Number(signal));
// Puts a new scan in the order of the list already on screen, so rows do not jump under the pointer. The new scan decides which
// networks are listed; the order is the connected network first, then by signal bars, and networks with the same bars keep the
// place they had. A small change in signal, within the same bars, never moves a row. The connected network is always listed.
// partial: a reading taken while a scan is still running, which adds and updates rows but removes none (the scan's answer does).
function mergeNetworks(previous,incoming,{connected='',partial=false}={}){
  const place=new Map((previous||[]).map((n,i)=>[n.ssid,i]));
  const list=strongestFirst((incoming||[]).filter(n=>n&&typeof n.ssid==='string'));
  if(partial)for(const n of previous||[])if(!list.some(r=>r.ssid===n.ssid))list.push(n);
  if(connected&&!list.some(n=>n.ssid===connected))list.push({ssid:connected,signal:null,security:''});
  const rows=list.map((n,i)=>({...n,active:connected?n.ssid===connected:!!n.active,bars:barsOf(n.signal),order:i}));
  const old=n=>place.has(n.ssid)?place.get(n.ssid):Infinity;
  rows.sort((a,b)=>Number(b.active)-Number(a.active)||b.bars-a.bars||old(a)-old(b)||a.order-b.order);
  return rows.map(({order,...n})=>n);
}
// Windows: one PowerShell kept running with wifi-scan.ps1 -Serve, so its wlanapi type is compiled once rather than on every scan.
// Torque writes "scan <id>" on a line; the helper starts a scan and answers "<id> <adapters that started a scan>" (-1: wlanapi failed).
// Each wait has a time limit; a helper that stops answering, exits or cannot start is ended, and after two failures it is not used again.
class WifiScanHelper {
  constructor(spawner){this.spawner=spawner;this.child=null;this.ready=false;this.failures=0;this.next=0;this.pending=null;}
  start(){
    const child=this.spawner('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',SCAN_SCRIPT,'-Serve'],{windowsHide:true,stdio:['pipe','pipe','ignore']});
    this.child=child;this.ready=false;let text='';
    const gone=()=>{if(this.child!==child)return;this.child=null;this.fail('The Wi-Fi scan helper stopped.');};
    child.on('error',gone);child.on('exit',gone);child.stdin.on('error',()=>{});
    child.stdout.setEncoding?.('utf8');
    child.stdout.on('data',chunk=>{text+=chunk;let at;while((at=text.indexOf('\n'))>=0){const line=text.slice(0,at).trim();text=text.slice(at+1);this.answer(line);}});
  }
  answer(line){
    if(line==='ready'){this.ready=true;return;}
    const [id,started]=line.split(' ').map(Number);const p=this.pending;
    if(!p||id!==p.id)return; // a late answer to a request that already timed out
    clearTimeout(p.timer);this.pending=null;this.failures=0;p.resolve(started);
  }
  fail(message){const p=this.pending;if(!p)return;clearTimeout(p.timer);this.pending=null;p.reject(Error(message));}
  scan(){
    if(this.failures>=2)return Promise.reject(Error('The Wi-Fi scan helper is off after failing twice.'));
    if(this.pending)return Promise.reject(Error('A Wi-Fi scan is already waiting.'));
    try{if(!this.child)this.start();}catch(e){this.failures++;this.child=null;return Promise.reject(e);}
    const id=++this.next,wait=this.ready?6000:20000; // the first answer waits for the type to compile
    return new Promise((resolve,reject)=>{
      this.pending={id,resolve,reject,timer:setTimeout(()=>{this.fail('The Wi-Fi scan helper did not answer.');this.stop();},wait)};
      try{this.child.stdin.write(`scan ${id}\n`);}catch(e){this.fail(e.message);this.stop();}
    }).catch(e=>{this.failures++;throw e;});
  }
  stop(){const child=this.child;this.child=null;this.fail('The Wi-Fi scan helper was stopped.');if(child){try{child.stdin.end();}catch{}try{child.kill();}catch{}}}
}
function wifiError(message,code='NETWORK_ERROR'){const e=Error(message);e.code=code;return e;}
class Network {
  constructor({platform=process.platform,runner=nativeRun,spawner=spawn,sleep=ms=>new Promise(r=>setTimeout(r,ms)),interfaces=()=>os.networkInterfaces()}={}){this.platform=platform;this.runner=runner;this.sleep=sleep;this.interfaces=interfaces;this.busy=false;this.saved$=null;this.joined=null;this.scanning=null;this.scanHelper=new WifiScanHelper(spawner);}
  async run(file,args,timeout=5000){return (await this.runner(file,args,{timeout,maxBuffer:500000,windowsHide:true,env:{...process.env,LC_ALL:'C',LANG:'C'}})).stdout.trim();}
  async status(){
    try{
      if(this.platform==='linux'){
        const rows=(await this.run('nmcli',['-t','--escape','yes','-f','DEVICE,TYPE,STATE,CONNECTION','device','status'])).split('\n').map(splitEscaped);
        const device=rows.find(r=>r[1]==='wifi'&&r[2]==='connected')||rows.find(r=>r[1]==='wifi');
        let ssid='';if(device?.[2]==='connected'){const uuid=await this.run('nmcli',['-g','GENERAL.CON-UUID','device','show',device[0]]);ssid=splitEscaped(await this.run('nmcli',['-g','802-11-wireless.ssid','connection','show','uuid',uuid])).join(':');}
        const bars=ssid?barsFromPercent(Number(splitEscaped((await this.run('nmcli',['-t','--escape','yes','-f','IN-USE,SIGNAL','device','wifi','list','--rescan','no']).catch(()=>'')).split('\n').find(l=>l.startsWith('*'))||'')[1])):0;
        return {available:!!device,connected:!!ssid,ssid,device:device?.[0]||'',native:true,...(bars?{bars}:{})};
      }
      if(this.platform==='win32'){
        const s=await this.run('netsh',['wlan','show','interfaces']);const active=s.split(/(?=^\s*Name\s*:)/m).find(block=>/^\s*SSID\s*:\s*\S/m.test(block))||'',ssid=active.match(/^\s*SSID\s*:\s*(.+)$/m)?.[1]?.trim()||'';const bars=ssid?barsFromPercent(Number(active.match(/^\s*Signal\s*:\s*(\d+)\s*%/m)?.[1])):0;return {available:!s.includes('no wireless interface'),connected:!!ssid,ssid,device:active.match(/^\s*Name\s*:\s*(.+)$/m)?.[1]?.trim()||'',native:true,...(bars?{bars}:{})};
      }
      if(this.platform==='darwin'){
        const ports=await this.run('/usr/sbin/networksetup',['-listallhardwareports']);const device=ports.match(/Hardware Port: (?:Wi-Fi|AirPort)\r?\nDevice: (\S+)/)?.[1]||'en0';
        const raw=await this.run('/usr/sbin/networksetup',['-getairportnetwork',device]);const ssid=raw.match(/Current Wi-Fi Network: (.+)/)?.[1]||'';
        // Newer macOS keeps a network's name from apps (it answers "not associated" while connected). CoreWLAN still gives the signal and
        // channel, and the name from the last scan (MAC_CURRENT). A Control Hub's network (192.168.43.x) or a Robot Controller phone's
        // (192.168.49.x) is known by the interface's address; a network this app joined keeps the name it was joined by.
        const here=await this.run('/usr/bin/osascript',['-l','JavaScript','-e',MAC_CURRENT],4000).then(JSON.parse).catch(()=>({})),bars=barsFromRssi(Number(here?.rssi)),sig=bars?{bars}:{};
        if(ssid)return {available:true,connected:true,ssid,device,native:true,...sig};
        const ip=(this.interfaces()[device]||[]).find(a=>a&&a.family==='IPv4'&&!a.internal)?.address||'',net3=ip.split('.').slice(0,3).join('.'),hub=net3==='192.168.43',phone=net3==='192.168.49',robot=hub||phone?{robotHost:hub?'192.168.43.1':'192.168.49.1'}:{};
        if(!ip){this.joined=null;return {available:true,connected:false,ssid:'',device,native:true};}
        if(this.joined&&(this.joined.net3??=net3)===net3)return {available:true,connected:true,ssid:this.joined.ssid,device,native:true,nameHidden:true,...sig,...robot};
        this.joined=null;let seen='';try{seen=typeof here?.name==='string'?cleanSsid(here.name):'';}catch{}
        if(seen||hub||phone)return {available:true,connected:true,ssid:seen||(hub?'FTC-robot':'DIRECT-robot'),device,native:true,nameHidden:true,...sig,...robot};
        // Connected, but nothing says to which network.
        if(bars)return {available:true,connected:true,ssid:'',device,native:true,nameHidden:true,...sig};
        return {available:true,connected:!!ssid,ssid,device,native:true};
      }
    }catch{}
    return {available:false,connected:false,ssid:'',native:false,message:'Wi-Fi details are unavailable. Open system Wi-Fi settings, or use Ethernet.'};
  }
  // The networks this computer already knows, by name only: Torque never reads a password. The system keeps those, and its own join
  // command uses them. Answers a Map of network name to the system's name for it (a Windows profile, a NetworkManager connection),
  // kept for 30 s. Never throws: a system that cannot say gives an empty map.
  savedMap(){
    if(this.saved$&&Date.now()-this.saved$.at<30000)return this.saved$.map;
    const map=this.readSaved().catch(()=>new Map());const entry={at:Date.now(),map};this.saved$=entry;
    return map.then(m=>{if(!m.size&&this.saved$===entry)this.saved$=null;return m;});
  }
  async saved(){return [...(await this.savedMap()).keys()];}
  async readSaved(){
    const out=new Map();
    if(this.platform==='darwin'){
      const ports=await this.run('/usr/sbin/networksetup',['-listallhardwareports']);const device=ports.match(/Hardware Port: (?:Wi-Fi|AirPort)\r?\nDevice: (\S+)/)?.[1]||'en0';
      const raw=await this.run('/usr/sbin/networksetup',['-listpreferredwirelessnetworks',device]);
      for(const line of raw.split('\n').slice(1)){if(!/^\s/.test(line))continue;const name=line.trim();if(name)out.set(name,name);}
    }else if(this.platform==='win32'){
      const raw=await this.run('netsh',['wlan','show','profiles']);
      const names=raw.split('\n').map(l=>l.match(/Profile\s*:\s*(.+?)\s*$/)?.[1]).filter(Boolean);
      // A profile is usually named for its network, but not always: its own page says which network it is.
      const ssids=await Promise.all(names.map(n=>this.run('netsh',['wlan','show','profile',`name=${n}`]).then(t=>t.match(/^\s*SSID name\s*:\s*"(.*)"\s*$/m)?.[1]||n).catch(()=>n)));
      names.forEach((n,i)=>{if(ssids[i]&&!out.has(ssids[i]))out.set(ssids[i],n);});
    }else if(this.platform==='linux'){
      const rows=(await this.run('nmcli',['-t','--escape','yes','-f','UUID,TYPE,NAME','connection','show'])).split('\n').map(splitEscaped).filter(r=>['wifi','802-11-wireless'].includes(r[1]));
      const ssids=await Promise.all(rows.map(r=>this.run('nmcli',['-g','802-11-wireless.ssid','connection','show','uuid',r[0]]).then(t=>splitEscaped(t).join(':')).catch(()=>r[2])));
      rows.forEach((r,i)=>{if(ssids[i]&&!out.has(ssids[i]))out.set(ssids[i],r[2]);});
    }
    return out;
  }
  // Nearby networks, strongest first, one row per name. {cached:true} returns what the system saw last, without scanning (well under
  // a second on every platform); otherwise the system scans now, and onProgress gets each list that comes in before the last one.
  // Only one fresh scan runs at a time: a second caller shares the first one's answer.
  scan({cached=false,onProgress}={}){
    if(cached)return this.cachedScan();
    if(!this.scanning)this.scanning=this.freshScan(onProgress).finally(()=>{this.scanning=null;});
    return this.scanning;
  }
  async cachedScan(){
    if(this.platform==='linux')return linuxNetworks(await this.run('nmcli',['-t','--escape','yes','-f','IN-USE,SSID,SIGNAL,SECURITY','device','wifi','list','--rescan','no'],3000));
    if(this.platform==='win32')return this.windowsNetworks();
    if(this.platform==='darwin')return strongestFirst(JSON.parse(await this.run('/usr/bin/osascript',['-l','JavaScript','-e',MAC_CACHED],3000)));
    return [];
  }
  async freshScan(onProgress){
    if(this.platform==='linux')return linuxNetworks(await this.run('nmcli',['-t','--escape','yes','-f','IN-USE,SSID,SIGNAL,SECURITY','device','wifi','list','--rescan','yes'],18000));
    if(this.platform==='win32'){
      // netsh only reports Windows' cached scan, which often holds just the connected network; ask for a fresh scan first, then
      // read netsh a few times while the scan fills in, passing on each reading.
      const fresh=await this.windowsRescan();
      let list=await this.windowsNetworks();
      for(let i=0,stable=0;fresh&&i<6&&stable<2;i++){onProgress?.(list);await this.sleep(800);const next=await this.windowsNetworks();stable=i>=2&&next.length===list.length?stable+1:0;list=next;}
      return list;
    }
    if(this.platform==='darwin'){
      // A scan of every band takes macOS about 13 s, but it fills the system's list as it goes (most networks are in by about 5 s):
      // read that list every 1.5 s meanwhile and pass it on.
      let done=false;const scan=this.run('/usr/bin/osascript',['-l','JavaScript','-e',MAC_SCAN],25000).then(out=>strongestFirst(JSON.parse(out))).finally(()=>{done=true;});
      if(onProgress)void(async()=>{while(!done){await this.sleep(1500);const list=done?null:await this.cachedScan().catch(()=>null);if(list&&!done)onProgress(list);}})();
      return scan;
    }
    return [];
  }
  // Starts a Windows Wi-Fi scan (WlanScan). The kept-alive helper answers in milliseconds; if it cannot start or stops answering,
  // wifi-scan.ps1 runs on its own as before (it compiles its wlanapi type each time, so it is slow, but it works). True if a scan started.
  async windowsRescan(){
    try{return await this.scanHelper.scan()>0;}catch{}
    return this.run('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',SCAN_SCRIPT],15000).then(out=>Number(out)>0).catch(()=>false);
  }
  // Ends the Windows scan helper (when the app quits).
  stop(){this.scanHelper.stop();}
  async context(){
    const wifi=await this.status();if(!wifi.connected||!wifi.device)return {...wifi,internet:'unknown'};
    try{
      if(this.platform==='win32')return {...wifi,...JSON.parse(await this.run('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(__dirname,'wifi-context.ps1'),'-Device',wifi.device]))};
      if(this.platform==='linux'){
        const [gateway,address,connectivity]=await Promise.all([this.run('nmcli',['-g','IP4.GATEWAY','device','show',wifi.device]),this.run('nmcli',['-g','IP4.ADDRESS','device','show',wifi.device]),this.run('nmcli',['-g','GENERAL.IP4-CONNECTIVITY','device','show',wifi.device]).catch(()=>'unknown')]);
        const [ip,prefix]=address.split('\n')[0].split('/');return {...wifi,address:ip,prefix:Number(prefix),gateway:gateway.split('\n')[0],internet:/full|^4\b/i.test(connectivity)?'full':/limited|^3\b/i.test(connectivity)?'limited':/portal|^2\b/i.test(connectivity)?'portal':'unknown'};
      }
      if(this.platform==='darwin'){
        const [address,gateway,mask]=await Promise.all([this.run('/usr/sbin/ipconfig',['getifaddr',wifi.device]),this.run('/usr/sbin/ipconfig',['getoption',wifi.device,'router']),this.run('/usr/sbin/ipconfig',['getoption',wifi.device,'subnet_mask'])]);
        const binary=mask.split('.').map(n=>Number(n).toString(2).padStart(8,'0')).join('');return {...wifi,address,gateway:gateway.split(/\s/)[0],prefix:/^1+0*$/.test(binary)?binary.indexOf('0')===-1?32:binary.indexOf('0'):0,internet:'unknown'};
      }
    }catch{}
    return {...wifi,internet:'unknown'};
  }
  async windowsNetworks(){
    const raw=await this.run('netsh',['wlan','show','networks','mode=bssid']);const entries=[];let item;
    for(const line of raw.split('\n')){const m=line.match(/^SSID \d+\s*:\s*(.*)/);if(m){item={ssid:m[1].trim(),signal:0,security:'',active:false};if(item.ssid)entries.push(item);}else if(item){const n=line.match(/Signal\s*:\s*(\d+)/);if(n)item.signal=Number(n[1]);const a=line.match(/Authentication\s*:\s*(.*)/);if(a)item.security=a[1].trim();}}
    if(!entries.length&&/location/i.test(raw))throw wifiError('Windows needs Location access to list Wi-Fi networks. Turn on Settings › Privacy & security › Location and “Let desktop apps access your location”.','SYSTEM_WIFI');
    return strongestFirst(entries);
  }
  async join(ssid,password=''){
    ssid=cleanSsid(ssid);if(!ssid)throw wifiError('Choose a Wi-Fi network.');if(typeof password!=='string'||/[\r\n\0]/.test(password)||password.length>128)throw wifiError('Invalid Wi-Fi password.');
    if(this.busy)throw wifiError('A Wi-Fi connection is already in progress.');this.busy=true;
    try{
      const current=await this.status();if(current.ssid===ssid)return current;
      // With no password, only a network the system has saved is tried: its own join uses the saved password, which Torque never sees.
      const known=password?undefined:(await this.savedMap()).get(ssid);
      if(this.platform==='linux')await this.joinLinux(ssid,password,current);
      else if(this.platform==='win32')await this.joinWindows(ssid,password,known);
      else if(this.platform==='darwin'){
        if(!password&&known===undefined)throw wifiError('Enter this network’s password, or connect using system Wi-Fi settings.','NEEDS_PASSWORD');
        // networksetup says what went wrong in words and still exits clean.
        const said=await this.run('/usr/sbin/networksetup',['-setairportnetwork',current.device||'en0',ssid,...(password?[password]:[])],35000);
        if(!password&&/could not find/i.test(said))throw wifiError(`Torque could not find ${ssid} nearby.`,'JOIN_FAILED');
        if(/could not find|failed to join|error/i.test(said))throw wifiError(said.split('\n')[0].slice(0,200));
        // Newer macOS will not say which network this is afterwards, so the one just joined is remembered; it counts once the interface has its address.
        this.joined={ssid};await this.sleep(1500);let result=await this.status();for(let i=0;i<16&&result.ssid!==ssid;i++){this.joined={ssid};await this.sleep(500);result=await this.status();}
        if(result.ssid!==ssid){this.joined=null;throw wifiError('The network switch has not completed. Check system Wi-Fi settings and try again.');}return result;
      }else throw wifiError('Use system Wi-Fi settings on this device.','SYSTEM_WIFI');
      const result=await this.status();if(result.ssid!==ssid)throw wifiError('The network switch has not completed. Check system Wi-Fi settings and try again.');return result;
    }catch(e){if(['NEEDS_PASSWORD','SYSTEM_WIFI','JOIN_FAILED'].includes(e.code))throw e;throw wifiError('Could not join Wi-Fi. Check the password, signal, and system network permissions.','NEEDS_PASSWORD');}finally{this.busy=false;}
  }
  async joinLinux(ssid,password,current){
    if(!current.device)throw wifiError('No Wi-Fi adapter was found.','SYSTEM_WIFI');
    const rows=(await this.run('nmcli',['-t','--escape','yes','-f','UUID,TYPE,NAME','connection','show'])).split('\n').map(splitEscaped).filter(r=>['wifi','802-11-wireless'].includes(r[1]));let uuid='';
    for(const r of rows){if(splitEscaped(await this.run('nmcli',['-g','802-11-wireless.ssid','connection','show','uuid',r[0]])).join(':')===ssid){uuid=r[0];break;}}
    if(!uuid){
      const networks=await this.scan(),ap=networks.find(n=>n.ssid===ssid);const secured=ap?!!ap.security&&ap.security!=='--':true;
      if(secured&&!password)throw wifiError('Enter the Wi-Fi password for this robot network.','NEEDS_PASSWORD');
      if(ap?.security?.includes('802.1X'))throw wifiError('Set up this enterprise network in system Wi-Fi settings.','SYSTEM_WIFI');
      uuid=randomUUID();await this.run('nmcli',['connection','add','type','wifi','ifname',current.device,'con-name',`Deck Robot ${ssid}`,'ssid',ssid,'connection.uuid',uuid,'connection.autoconnect','no','connection.permissions',`user:${os.userInfo().username}`]);
      if(secured)await this.run('nmcli',['connection','modify','uuid',uuid,'wifi-sec.key-mgmt',ap?.security==='WPA3'?'sae':'wpa-psk','wifi-sec.psk-flags','0']);
    }
    if(password){
      const dir=await fs.mkdtemp(path.join(os.tmpdir(),'deck-wifi-'));const secret=path.join(dir,'secret');
      try{await fs.chmod(dir,0o700);await fs.writeFile(secret,`802-11-wireless-security.psk:${password}\n`,{mode:0o600});await this.run('nmcli',['--wait','30','connection','up','uuid',uuid,'ifname',current.device,'passwd-file',secret],35000);}finally{await fs.unlink(secret).catch(()=>{});await fs.rmdir(dir).catch(()=>{});}
    }else{try{await this.run('nmcli',['--wait','30','connection','up','uuid',uuid,'ifname',current.device],35000);}catch(e){
      // Only a refusal for lack of a password sends the person to the password box; a network that is out of reach says so.
      if(/secrets|password|psk|authenticat|802-1x|no suitable/i.test(`${e.stderr||''} ${e.message||''}`))throw wifiError('This saved network needs its Wi-Fi password.','NEEDS_PASSWORD');
      throw wifiError(`Torque could not join ${ssid}. Move closer to it and try again.`,'JOIN_FAILED');}}
  }
  async joinWindows(ssid,password,known){
    const ap=(await this.windowsNetworks().catch(()=>[])).find(n=>n.ssid===ssid),open=ap?.security==='Open';
    if(password||open){
      if(password&&/enterprise|802\.1x/i.test(ap?.security||''))throw wifiError('Set up this enterprise network in system Wi-Fi settings.','SYSTEM_WIFI');
      const dir=await fs.mkdtemp(path.join(os.tmpdir(),'deck-wifi-')),file=path.join(dir,'network.xml');
      const authentication=open?'open':/WPA3/i.test(ap?.security||'')?'WPA3SAE':'WPA2PSK';
      const key=open?'':`<sharedKey><keyType>passPhrase</keyType><protected>false</protected><keyMaterial>${xml(password)}</keyMaterial></sharedKey>`;
      const body=`<?xml version="1.0"?><WLANProfile xmlns="http://www.microsoft.com/networking/WLAN/profile/v1"><name>${xml(ssid)}</name><SSIDConfig><SSID><name>${xml(ssid)}</name></SSID></SSIDConfig><connectionType>ESS</connectionType><connectionMode>manual</connectionMode><MSM><security><authEncryption><authentication>${authentication}</authentication><encryption>${open?'none':'AES'}</encryption><useOneX>false</useOneX></authEncryption>${key}</security></MSM></WLANProfile>`;
      try{await fs.writeFile(file,body,{mode:0o600});await this.run('netsh',['wlan','add','profile',`filename=${file}`,'user=current']);}finally{await fs.unlink(file).catch(()=>{});await fs.rmdir(dir).catch(()=>{});}
    }
    if(!password&&!open&&known===undefined)throw wifiError('Enter this network’s password, or join it in system Wi-Fi settings.','NEEDS_PASSWORD');
    const out=await this.run('netsh',['wlan','connect',`name=${known||ssid}`,`ssid=${ssid}`],10000);
    if(!password&&known!==undefined&&/not available/i.test(out))throw wifiError(`Torque could not join ${ssid}. Move closer to it and try again.`,'JOIN_FAILED');
    if(/not found|failed|error|not available/i.test(out))throw wifiError('Join this network in system Wi-Fi settings or enter its password.','NEEDS_PASSWORD');
    for(let i=0;i<12;i++){if((await this.status()).ssid===ssid)return;await new Promise(r=>setTimeout(r,500));}
  }
}
module.exports={Network,WifiScanHelper,mergeNetworks,splitEscaped,xml};
